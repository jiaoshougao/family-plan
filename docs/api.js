import {config} from './config.js';
const bucket = 'happiness-family-photos';
const sessionKey = 'happiness-auth-v2';
export function validatedConfig(raw) {
  const url = String(raw.url||'').trim().replace(/\/$/,'');
  const key = String(raw.publishableKey||'').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return null;
  let allowed=/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key);
  if(!allowed)try{const jwt=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');allowed=JSON.parse(atob(jwt)).role==='anon';}catch{}
  return allowed?{url,key}:null;
}
const c=validatedConfig(config);
export const configured=Boolean(c);
let session=null;
let inFlight=null;
let sessionEpoch=0;
const listeners=new Set();
export const getUser=()=>session?.user??null;
export function watchUser(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
function setSession(next) {
  session=next;
  try {
    if(next?.refresh_token)sessionStorage.setItem(sessionKey,JSON.stringify({host:c.url,refresh_token:next.refresh_token}));
    else sessionStorage.removeItem(sessionKey);
  } catch {}
}
async function request(path,{method='GET',body,token,headers={},blob=false}={}){
  if(!c)throw new Error('站点尚未配置公开 API 参数。');
  const h={apikey:c.key,...headers};
  if(token)h.Authorization='Bearer '+token;
  const binary=body instanceof Blob;
  if(body!=null)h['Content-Type']=binary?body.type:'application/json';
  let r;
  try{r=await fetch(c.url+path,{method,headers:h,body:body==null?undefined:binary?body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});}
  catch{throw new Error('云端暂不可达。确认网络后重试。');}
  if(!r.ok){
    let msg='请求失败（'+r.status+'）。',code='';
    try{const m=await r.json();code=m.error_code||m.code||'';}catch{}
    if(code==='23505')msg='这条记录已存在。请刷新后再试。';
    if(r.status===401||r.status===403||code==='42501')msg='无法访问。请检查登录状态和家庭权限。';
    if(code==='invalid_credentials')msg='邮箱或密码不正确。';
    const e=new Error(msg);e.status=r.status;e.code=code;throw e;
  }
  if(blob)return r.blob();
  const s=await r.text();return s?JSON.parse(s):null;
}
async function refresh(refresh_token) {
  if(!inFlight) {
    const epoch=sessionEpoch;
    inFlight=request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token}})
      .then(r=> { if(epoch===sessionEpoch){setSession(r);return r;} throw new Error('会话已更换。'); })
      .catch(e=>{ if(epoch===sessionEpoch&&[400,401,403].includes(e.status)){setSession(null);listeners.forEach(fn=>fn());} throw e; })
      .finally(()=>{inFlight=null;});
  }
  return inFlight;
}
export async function restore() {
  if(!c)return null;
  let s;
  try{s=JSON.parse(sessionStorage.getItem(sessionKey)||'null');}catch{}
  return s?.host===c.url&&s.refresh_token?refresh(s.refresh_token):null;
}
export async function login(email,password){
  const epoch=++sessionEpoch;
  const s=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
  if(epoch===sessionEpoch)setSession(s);
  return s;
}
export async function logout() {
  const token=session?.access_token;
  sessionEpoch++;setSession(null);
  if(token)await request('/auth/v1/logout?scope=local',{method:'POST',token});
}
async function authReq(path,o={}) {
  if(!session)throw new Error('请先登录。');
  if(Number(session.expires_at)*1000<Date.now()+30000)await refresh(session.refresh_token);
  try{return await request(path,{...o,token:session.access_token});}
  catch(e){if(e.status!==401||!session?.refresh_token)throw e;await refresh(session.refresh_token);return request(path,{...o,token:session.access_token});}
}
const table = (name,p={})=>'/rest/v1/'+name+'?'+new URLSearchParams(p);
const ent=p=>table('happiness_entries',p);
export async function household(){
  const [m]=await authReq(table('happiness_members',{select:'family_id,user_id,slot',limit:1}));
  if(!m)return null;
  const [f]=await authReq(table('happiness_families',{select:'id,label',id:'eq.'+m.family_id}));
  return f||null;
}
export async function actorLabels(){
  const result=await authReq('/rest/v1/rpc/happiness_actor_labels',{method:'POST',body:{}});
  return Array.isArray(result)?result:[];
}
export async function list(family_id){
  const q={family_id:'eq.'+family_id,select:'*',order:'id.asc',limit:250};
  const all=[];
  let after='';
  for(;;){
    if(after)q.id='gt.'+after;
    const page=await authReq(ent(q));all.push(...page);
    if(!page.length)break;
    after=page.at(-1).id;
  }
  return all;
}
export async function add(row){
  const r=await authReq(ent({select:'*'}),{method:'POST',body:row,headers:{Prefer:'return=representation'}});
  return r[0];
}
export async function edit(row,patch){
  const p={family_id:'eq.'+row.family_id,id:'eq.'+row.id,rev:'eq.'+row.rev,select:'*'};
  const r=await authReq(ent(p),{method:'PATCH',body:patch,headers:{Prefer:'return=representation'}});
  if(!r.length){const e=new Error('这条记录已被修改、删除或设为私密。请刷新后重试。');e.conflict=true;throw e;}
  return r[0];
}
export async function remove(row){
  const p={family_id:'eq.'+row.family_id,id:'eq.'+row.id,rev:'eq.'+row.rev,select:'id'};
  const r=await authReq(ent(p),{method:'DELETE',headers:{Prefer:'return=representation'}});
  if(!r.length)throw new Error('记录未删除，可能已被对方修改或权限不足。');
}
const path = p=>p.split('/').map(encodeURIComponent).join('/');
export function uploadPhoto(p,f){return authReq('/storage/v1/object/'+bucket+'/'+path(p),{method:'POST',body:f,headers:{'x-upsert':'false'}});}
export function getPhoto(p){return authReq('/storage/v1/object/authenticated/'+bucket+'/'+path(p),{blob:true});}
export function removePhoto(p){return authReq('/storage/v1/object/'+bucket,{method:'DELETE',body:{prefixes:[p]}});}

export function readAuthLink(hash){
  if(!hash||hash==='#')return null;
  const fields=new URLSearchParams(hash.slice(1));
  const keys=[...fields.keys()];
  if(!keys.some(k=>['access_token','refresh_token','error','error_code','type'].includes(k)))return null;
  if(fields.has('error')||fields.has('error_code'))throw new Error('登录链接失效，请联系管理员重新生成。');
  const type=fields.get('type'), token=fields.get('access_token');
  if(!['invite','recovery'].includes(type)||!token||token.length>8192||!/^[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+$/.test(token)
    ||keys.some(k=>fields.getAll(k).length!==1)||fields.get('token_type')?.toLowerCase()!=='bearer')
    throw new Error('无法识别这个账号设置链接。请从网站正常登录，或联系管理员处理。');
  return {type,token};
}
export async function inspectAuthLink(token){
  const user=await request('/auth/v1/user',{token});
  if(!user?.email)throw new Error('该链接未关联已验证的邮箱。');
  return user.email;
}
function verifyPassword(password){if(typeof password!=='string'||password.length<12||password.length>72||new TextEncoder().encode(password).length>72)throw new Error('密码需至少 12 个字符，且不超过 72 字节。建议使用密码管理器生成。');}
export function setInitialPassword(token,password){
  verifyPassword(password);
  return request('/auth/v1/user',{method:'PUT',token,body:{password}});
}
export async function changePassword(oldPassword,password){
  verifyPassword(password);
  if(oldPassword===password)throw new Error('新密码不能与当前密码相同。');
  const email=session?.user?.email;
  if(!email)throw new Error('无法确认当前账号，请先重新登录。');
  const s=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:oldPassword}});
  if(s?.user?.id!==session?.user?.id)throw new Error('当前登录账号已更换。');
  setSession(s);
  return authReq('/auth/v1/user',{method:'PUT',body:{password}});
}

// Dormant until the authenticated Edge Function returns its public VAPID key.
export function pushAction(action,data={}){
  return authReq('/functions/v1/family-push',{method:'POST',body:{action,...data}});
}

export async function noticeInbox(){
 const current='id,actor_id,entry_id,category,verb,milestone,items,created_at,read_at';
 const get=opts=>authReq(table('happiness_notices',opts));
 const [items,total]=await Promise.all([
  get({select:current,order:'created_at.desc,id.desc',limit:50}),
  authReq('/rest/v1/rpc/happiness_notice_unread',{method:'POST',body:{}}),
 ]);
 return {items,unread:Number(total)||0};
}
const markRead = params =>authReq(table('happiness_notices',{read_at:'is.null',...params}),{
 method:'PATCH',body:{read_at:new Date().toISOString()},headers:{Prefer:'return=minimal'}
});
export function markNotice(id){return markRead({id:'eq.'+id});}
export function markNotices(cutoff){return cutoff?markRead({created_at:'lte.'+cutoff}):null;}
export async function noticePreferences(){
 const rows=await authReq(table('happiness_notice_preferences',{select:'*',limit:1}));
 return rows[0]||{};
}
export function saveNoticePreferences(settings){
 return authReq(table('happiness_notice_preferences',{on_conflict:'user_id'}),{
  method:'POST',body:{...settings,user_id:getUser().id},headers:{Prefer:'resolution=merge-duplicates,return=minimal'}
 });
}


export function interactionRpc(name,body={}) {
  if(!/^happiness_[a-z0-9_]+$/.test(name))throw new Error('无效的操作。');
  return authReq('/rest/v1/rpc/'+name,{method:'POST',body});
}
