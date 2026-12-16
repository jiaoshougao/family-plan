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
const DAY=86400000, REMEMBER_FOR=30*DAY;
const rememberKey='family-plan:remember-v1:'+(c?.url||'');
const access=(name,fn,fallback=null)=>{try{return fn(window[name]);}catch{return fallback;}};
const load=(name,key)=>access(name,s=>JSON.parse(s.getItem(key)||'null'));
const validToken=value=>typeof value==='string'&&value.length>0&&value.length<=8192;
const readRemember=()=>{
 const saved=load('localStorage',rememberKey);
 return saved?.host===c?.url&&validToken(saved.refresh_token)&&typeof saved.id==='string'&&
    Number.isSafeInteger(saved.until)&&saved.until<=Date.now()+REMEMBER_FOR?saved:null;
};
const removeStored=(type,key)=>access(type,s=>s.removeItem(key));
const removeRemember=id=>{if(!id||readRemember()?.id===id)removeStored('localStorage',rememberKey);};
const locked=fn=>globalThis.navigator?.locks?.request?globalThis.navigator.locks.request(rememberKey,fn):fn();
let session=null;
let inFlight=null;
let sessionEpoch=0;
let remembered=null;
const listeners=new Set();
export const getUser=()=>session?.user??null;
export function watchUser(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
function setSession(next) {
 session=next;
 if(remembered){removeStored('sessionStorage',sessionKey);return;}
 if(!next?.refresh_token){removeStored('sessionStorage',sessionKey);return;}
 access('sessionStorage',s=>s.setItem(sessionKey,JSON.stringify({host:c.url,refresh_token:next.refresh_token})));
}
function persistRemember(token){
 return access('localStorage',s=>{s.setItem(rememberKey,JSON.stringify({host:c.url,refresh_token:token,...remembered}));return true;},false);
}
function forget({notify=false,removeDevice=false}={}){
 if(removeDevice&&remembered)removeRemember(remembered.id);
 sessionEpoch++;remembered=null;setSession(null);
 if(notify)listeners.forEach(fn=>fn());
}
function expired(){return new Error('登录已过期，请重新登录。');}
export function checkSession(){
 if(!remembered)return true;
 const current=readRemember();
 if(current?.id===remembered.id&&remembered.until>Date.now())return true;
 forget({notify:true,removeDevice:true});return false;
}
if(typeof window!=='undefined')window.addEventListener('storage',event=>{
 if(event.key===rememberKey||event.key===null)checkSession();
});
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
 const epoch=sessionEpoch;
 if(inFlight?.epoch===epoch)return inFlight.promise;
 const device=remembered;
 const perform=async()=>{
   if(epoch!==sessionEpoch||!checkSession())throw expired();
   const token=device?readRemember()?.refresh_token:refresh_token;
   if(!validToken(token))throw expired();
   try{
     const next=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:token}});
     if(epoch!==sessionEpoch||!checkSession())throw expired();
     if(device&&!persistRemember(next.refresh_token))throw new Error('无法更新此设备的登录。请检查浏览器的存储权限。');
     setSession(next);return next;
   }catch(err){
     if(epoch===sessionEpoch&&[400,401,403].includes(err.status))forget({notify:true,removeDevice:true});
     throw err;
   }
 };
 const promise=Promise.resolve().then(()=>device?locked(perform):perform()).finally(()=>{if(inFlight?.promise===promise)inFlight=null;});
 inFlight={epoch,promise};return promise;
}
export async function restore() {
 if(!c)return null;
 const tab=load('sessionStorage',sessionKey);
 if(tab?.host===c.url&&validToken(tab.refresh_token)){remembered=null;return refresh(tab.refresh_token);}
 const stored=readRemember();
 if(!stored||stored.until<=Date.now()){
   // Remove malformed or expired local state, never send an expired credential.
   if(stored)removeRemember(stored.id);
   else if(!readRemember())removeStored('localStorage',rememberKey);
   return null;
 }
 remembered={id:stored.id,until:stored.until};
 return refresh(stored.refresh_token);
}
export async function login(email,password,{remember=false}={}){
 const epoch=++sessionEpoch;
 const next=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
 return locked(()=>{
   if(epoch!==sessionEpoch)throw expired();
   // An explicit sign-in replaces the previously remembered account in this browser.
   removeRemember();
   remembered=remember?{id:crypto.randomUUID(),until:Date.now()+REMEMBER_FOR}:null;
   if(remembered&&!persistRemember(next.refresh_token))remembered=null;
   setSession(next);
   return {remembered:Boolean(remembered)};
 });
}
export async function logout() {
 const token=session?.access_token;
 // Clear immediately so a racing refresh cannot re-create a signed-out device.
 forget({removeDevice:true});
 if(token)await request('/auth/v1/logout?scope=local',{method:'POST',token});
}
async function authReq(path,o={}) {
 if(!checkSession()||!session)throw expired();
 const epoch=sessionEpoch;
 if(Number(session.expires_at)*1000<Date.now()+30000)await refresh(session.refresh_token);
 if(epoch!==sessionEpoch||!checkSession()||!session)throw expired();
 try{
   const data=await request(path,{...o,token:session.access_token});
   if(epoch!==sessionEpoch||!checkSession())throw expired();
   return data;
 }catch(err){
   if(err.status!==401||epoch!==sessionEpoch||!session?.refresh_token)throw err;
   await refresh(session.refresh_token);
   if(epoch!==sessionEpoch||!checkSession()||!session)throw expired();
   const data=await request(path,{...o,token:session.access_token});
   if(epoch!==sessionEpoch||!checkSession())throw expired();
   return data;
 }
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

const moodBucket='happiness-mood-photos';
const uuidRE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function moodPhotoPath(p){
 if(typeof p!=='string'||!p.endsWith('.jpg')||p.slice(0,-4).split('/').length!==2||!p.slice(0,-4).split('/').every(x=>uuidRE.test(x)))throw new Error('图片地址无效。');
 return path(p);
}
export const moodPhoto={
 upload(p,blob){return authReq('/storage/v1/object/'+moodBucket+'/'+moodPhotoPath(p),{method:'POST',body:blob,headers:{'x-upsert':'false','cache-control':'no-store'}});},
 get(p){return authReq('/storage/v1/object/authenticated/'+moodBucket+'/'+moodPhotoPath(p),{blob:true});},
 remove(p){moodPhotoPath(p);return authReq('/storage/v1/object/'+moodBucket,{method:'DELETE',body:{prefixes:[p]}});}
};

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
  if(!checkSession())throw expired();
  const epoch=sessionEpoch;
  const s=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:oldPassword}});
  if(epoch!==sessionEpoch||!checkSession()||s?.user?.id!==session?.user?.id)throw expired();
  const user=await request('/auth/v1/user',{method:'PUT',token:s.access_token,body:{password}});
  try{await request('/auth/v1/logout?scope=local',{method:'POST',token:s.access_token});}catch{}
  return user;
}

// Dormant until the authenticated Edge Function returns its public VAPID key.
export function pushAction(action,data={}){
  return authReq('/functions/v1/family-push',{method:'POST',body:{action,...data}});
}

const noticeColumns='id,actor_id,entry_id,category,verb,milestone,items,created_at,read_at';
export async function noticeById(id){
 if(!uuidRE.test(id))return null;
 const [notice]=await authReq(table('happiness_notices',{select:noticeColumns,id:'eq.'+id,limit:1}));return notice||null;
}
export async function noticeCareEntry(id,familyId){
 if(!uuidRE.test(id)||!uuidRE.test(familyId))return null;
 const [item]=await authReq(ent({select:'*',family_id:'eq.'+familyId,kind:'eq.event',id:'eq.'+id,limit:1}));return item||null;
}
export async function noticeInbox(){
 const get=opts=>authReq(table('happiness_notices',opts));
 const [items,total]=await Promise.all([
  get({select:noticeColumns,order:'created_at.desc,id.desc',limit:50}),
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

// The authenticated caller remains subject to mood_read. Only a month's active
// partner shares are requested; no secret key, write access, or policy change.
export function sharedMoodMonth(familyId,month){
 const actor=getUser()?.id;
 if(!actor||!/^[a-f\d-]{36}$/i.test(familyId)||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month))throw new Error('无法读取该月心情。');
 const end=new Date(month+'T00:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);
 return authReq(table('happiness_moods',{
  select:'id,author_id,mood_day,mood,description,shared_at',
  family_id:'eq.'+familyId,author_id:'neq.'+actor,shared_at:'not.is.null',
  and:'(mood_day.gte.'+month+',mood_day.lt.'+end.toISOString().slice(0,10)+')',order:'mood_day.asc',limit:31,
 }));
}
