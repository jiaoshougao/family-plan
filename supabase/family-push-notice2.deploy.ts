import webpush from 'npm:web-push@3.6.7';
export const genericPayload = Object.freeze({
  title: '我们的幸福计划', body: '你有一条新提醒', tag: 'family-plan-reminder',
});
const providers = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com']);
export function endpointUrl(input) {
  if (typeof input !== 'string' || input.length > 4096 || !/^[\x21-\x7e]+$/.test(input)) return;
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.href !== input || u.pathname==='/') return;
    const h = u.hostname;
    if (providers.has(h) || h==='push.apple.com' || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com')) return u.href;
  } catch {}
}
function b64Bytes(value,len) {
  if(typeof value!=='string'||!(/^[A-Za-z0-9_-]+$/).test(value))return;
  try {
    const raw=atob(value.replaceAll('-','+').replaceAll('_','/'));
    return raw.length===len&&btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')===value?raw:undefined;
  }catch{}
}
export function publicPoint(v){return b64Bytes(v,65)?.charCodeAt(0)===4;}
export function privateScalar(v){return Boolean(b64Bytes(v,32));}
export function subscription(input) {
  const endpoint = endpointUrl(input?.endpoint);
  const {p256dh,auth}=input?.keys??{};
  if (!endpoint || typeof p256dh!=='string' || typeof auth!=='string' || !publicPoint(p256dh) || !b64Bytes(auth,16)) return;
  return {endpoint,keys:{p256dh,auth}};
}
export function pushOutcome(status) {
  if (status>=200&&status<=299) return 'sent';
  if (status===404||status===410) return 'expire';
  if (status===408||status===425||status===429||status>=500||status===0) return 'retry';
  return 'failed';
}
export function sameSecret(a,b) {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||b.length<32)return false;
  let diff=0;for(let i=0;i<b.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}

const settings = {
  url:Deno.env.get('SUPABASE_URL'),
  anon:Deno.env.get('SUPABASE_ANON_KEY'),
  service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  origin:Deno.env.get('FAMILY_PUSH_ORIGIN'),
  subject:Deno.env.get('FAMILY_PUSH_VAPID_SUBJECT'),
  vapidPublic:Deno.env.get('FAMILY_PUSH_VAPID_PUBLIC'),
  vapidPrivate:Deno.env.get('FAMILY_PUSH_VAPID_PRIVATE'),
  cronSecret:Deno.env.get('FAMILY_PUSH_CRON_SECRET'),
};
type Job = {subscription_id:string; endpoint:string; p256dh:string; auth_secret:string; digest_day?:string; notice_id?:string; lease?:string;delivery_kind?:string;countdown?:number;preview?:object};
type Outcome = 'sent'|'expire'|'retry'|'failed';
class ResponseError extends Error{
  status:number;
  dbCode?:string;
  constructor(status:number){super('Request rejected');this.status=status;}
}
function response(code:number, body:object, origin?:string){
  return new Response(JSON.stringify(body),{status:code,headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin',
    ...(origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type',
      'Access-Control-Allow-Methods':'POST, OPTIONS'}:{}),
  }});
}
async function jsonBody(req:Request){
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ResponseError(415);
  if(!req.body||Number(req.headers.get('content-length'))>8192)throw new ResponseError(413);
  const reader=req.body.getReader(), decoder=new TextDecoder();
  let seen=0, payload='';
  try {
    while(true){
      const {value,done}=await reader.read();if(done)break;
      seen+=value.byteLength;
      if(seen>8192){await reader.cancel();throw new ResponseError(413);}
      payload+=decoder.decode(value,{stream:true});
    }
    payload+=decoder.decode();
    const x=JSON.parse(payload);
    if(!x||typeof x!=='object'||Array.isArray(x))throw new ResponseError(400);
    return x;
  } catch (e) { if(e instanceof ResponseError)throw e;throw new ResponseError(400); }
  finally {reader.releaseLock();}
}
async function rpc(name:string, args:object={}){
  const r=await fetch(settings.url+'/rest/v1/rpc/happiness_push_'+name,{
    method:'POST',headers:{apikey:settings.service!,Authorization:'Bearer '+settings.service!,
      'content-type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(8000),
  });
  if(!r.ok){const e=new ResponseError(503);try{e.dbCode=(await r.json()).code;}catch{}throw e;}
  return r.json();
}
async function actorFor(req:Request){
  const bearer=req.headers.get('authorization');
  if(!bearer||bearer.length>3800||!/^Bearer [A-Za-z0-9_.-]+$/i.test(bearer))throw new ResponseError(401);
  const headers={apikey:settings.anon!,Authorization:bearer};
  const auth=await fetch(settings.url+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!auth.ok){await auth.body?.cancel();throw new ResponseError(auth.status>=500?503:401);}
  const user=await auth.json();
  if(typeof user?.id!=='string'||user.is_anonymous)throw new ResponseError(401);
  const membership=await fetch(settings.url+'/rest/v1/happiness_members?select=user_id&limit=1',{headers,redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!membership.ok){await membership.body?.cancel();throw new ResponseError(membership.status>=500?503:403);}
  const members=await membership.json();
  if(members?.[0]?.user_id!==user.id)throw new ResponseError(403);
  return user.id as string;
}
async function send(row:Job):Promise<Outcome>{
  // Check again even for DB rows; never follow HTTP redirects to another destination.
  const sub=subscription({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth_secret}});
  if(!sub)return 'expire';
  try{
    // A separate collapse key preserves different notifications; retries reuse one stable key.
    const topic=row.notice_id?.replaceAll('-','');
    const id=topic&&/^[a-f0-9]{32}$/.test(topic)?topic:null;
    const detail=row.delivery_kind==='period_partner'?{kind:'period_partner'}:
      row.delivery_kind==='period_self'&&Number.isInteger(row.countdown)&&row.countdown!>=1&&row.countdown!<=7?
        {kind:'period_self',days:row.countdown}:(row.preview??{});
    const details=webpush.generateRequestDetails(sub,JSON.stringify(id?{...genericPayload,id,...detail}:genericPayload),{
      vapidDetails:{subject:settings.subject!,publicKey:settings.vapidPublic!,privateKey:settings.vapidPrivate!},
      TTL:3600,urgency:'normal',topic:id||'family-plan-reminder',
    });
    if(endpointUrl(details.endpoint)!==sub.endpoint)return 'expire';
    const headers=new Headers();
    for(const [key,value] of Object.entries(details.headers)) {
      if(key.toLowerCase()!=='content-length')headers.set(key,String(value));
    }
    const body=new Uint8Array(details.body);
    const sent=await fetch(sub.endpoint,{method:'POST',headers,body,signal:AbortSignal.timeout(6000),redirect:'error'});
    const state=pushOutcome(sent.status) as Outcome;
    await sent.body?.cancel();return state;
  }catch{return 'retry';}
}
Deno.serve(async (req:Request)=>{
  const origin=req.headers.get('origin');
  const allowed=origin&&origin===settings.origin?origin:undefined;
  if(req.method==='OPTIONS')return response(allowed?200:403,{},allowed);
  if(req.method!=='POST')return response(405,{error:'unsupported'},allowed);
  if(origin&&!allowed)return response(403,{error:'forbidden'});
  if(!settings.url||!settings.anon||!settings.service||!settings.origin||!settings.subject||
     !publicPoint(settings.vapidPublic)||!privateScalar(settings.vapidPrivate)||
     !settings.cronSecret||settings.cronSecret.length<32)
    return response(503,{error:'not_configured'},allowed);
  try{
    const p=await jsonBody(req);
    if(p.action==='dispatch'){
      if(origin||!sameSecret(req.headers.get('x-family-cron-secret'),settings.cronSecret))throw new ResponseError(403);
      let jobs:Job[];
      try{jobs=await rpc('notice_claim_period');}
      catch(e){if(!(e instanceof ResponseError)||e.dbCode!=='PGRST202')throw e;
        try{jobs=await rpc('notice_claim');}catch(e){if(e instanceof ResponseError&&e.dbCode==='PGRST202')jobs=await rpc('claim');else throw e;}
      }
      const stats={accepted:0,failed:0,retry:0,expired:0};
      for(let i=0;i<jobs.length;i+=5){
        await Promise.all(jobs.slice(i,i+5).map(async job=>{
          const claim={sub_id:job.subscription_id,job_lease:job.lease};
          if(job.notice_id){
            const args={...claim,item_id:job.notice_id};
            if(!await rpc('notice_check',args))return;
            let preview;
            try{preview=await rpc('notice_preview',args);}catch(e){if(!(e instanceof ResponseError&&e.dbCode==='PGRST202'))throw e;preview={};}
            if(preview===null)return;
            const rich=job.delivery_kind?await rpc('period_detail_allowed',args):false;
            if(job.delivery_kind&&!rich&&!await rpc("notice_check",args))return;
            const outcome=await send(rich?job:{...job,delivery_kind:undefined,countdown:undefined,preview});
            await rpc('notice_finish',{...args,outcome});
            stats[outcome==='sent'?'accepted':outcome==='expire'?'expired':outcome]++;
          }else{
            const outcome=await send(job);
            await rpc('finish',{...claim,job_day:job.digest_day,outcome});
            stats[outcome==='sent'?'accepted':outcome==='expire'?'expired':outcome]++;
          }
        }));
      }
      return response(200,{ok:true,...stats});
    }
    // Website may acquire a verified token only after login; anonymous or nonmembers cannot subscribe or test.
    const actor=await actorFor(req);
    if(p.action==='config')return response(200,{vapidPublicKey:settings.vapidPublic},allowed);
    if(p.action==='subscribe'){
      const sub=subscription(p.subscription);
      if(!sub)throw new ResponseError(400);
      const saved=await rpc('subscribe',{actor,sub_endpoint:sub.endpoint,sub_key:sub.keys.p256dh,sub_auth:sub.keys.auth});
      if(!saved)throw new ResponseError(409);
      return response(200,{ok:true},allowed);
    }
    const endpoint=endpointUrl(p.endpoint);
    if(!endpoint)throw new ResponseError(400);
    if(p.action==='preview_get'||p.action==='preview_set'){
      if(p.action==='preview_set'&&typeof p.enabled!=='boolean')throw new ResponseError(400);
      const enabled=await rpc('preview',{actor,sub_endpoint:endpoint,enabled:p.action==='preview_set'?p.enabled:null});
      if(typeof enabled!=='boolean')throw new ResponseError(404);
      return response(200,{enabled},allowed);
    }
    if(p.action==='unsubscribe'){
      await rpc('unsubscribe',{actor,sub_endpoint:endpoint});
      return response(200,{ok:true},allowed);
    }
    if(p.action==='test'){
      const [row]:Job[]=await rpc('test',{actor,sub_endpoint:endpoint});
      if(!row)throw new ResponseError(429);
      const result=await send(row);
      if(result==='expire'){
        await rpc('expire',{actor,sub_id:row.subscription_id});
        throw new ResponseError(410);
      }
      if(result!=='sent')throw new ResponseError(502);
      return response(200,{ok:true},allowed);
    }
    throw new ResponseError(400);
  }catch(err){
    // Do not log bodies, tokens, destination URLs, push provider errors, or family data.
    const code=err instanceof ResponseError?err.status:503;
    return response(code,{error:code===429?'not_subscribed_or_wait':code===410?'subscription_expired':'push_unavailable'},allowed);
  }
});
