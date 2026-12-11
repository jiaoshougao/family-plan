import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import webpush from 'web-push';
const origin='https://example.test', cron='e'.repeat(64), foreign='out-of-family', key=webpush.generateVAPIDKeys();
const provider='https://fcm.googleapis.com/fcm/send/local-stub';
const cipher=webpush.generateRequestDetails({endpoint:provider,keys:{p256dh:key.publicKey,auth:Buffer.alloc(16,7).toString('base64url')}},'{"body":"generic"}',{vapidDetails:{subject:origin,publicKey:key.publicKey,privateKey:key.privateKey},TTL:3600,topic:'family-plan-reminder'});
assert.equal(cipher.endpoint,provider);
assert.equal(cipher.headers['Content-Encoding'],'aes128gcm');
assert.equal(cipher.headers['Topic'],'family-plan-reminder');
assert.ok(cipher.body.length>50);
let writes=[];
const stub=createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 const out=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
 if(req.url==='/auth/v1/user')return /^Bearer (authorized|outsider)$/.test(req.headers.authorization)?out(200,{id:req.headers.authorization==='Bearer authorized'?'member':foreign}):out(401,{});
 if(req.url.startsWith('/rest/v1/happiness_members?'))return out(200,req.headers.authorization==='Bearer authorized'?[{user_id:'member'}]:[]);
 if(req.url.startsWith('/rest/v1/rpc/')){
   if(req.headers.authorization!=='Bearer mock-test-service')return out(403,{});
   let data='';for await(const chunk of req)data+=chunk;
   writes.push([req.url,JSON.parse(data)]);
   return out(200,req.url.endsWith('claim')?[]:true);
 }
 return out(404,{});
});
await new Promise(r=>stub.listen(8701,'127.0.0.1',r));
const deno=process.env.DENO_BIN;
const child=spawn(deno,['run','--allow-net=127.0.0.1:8701,0.0.0.0:8000','--allow-env','--node-modules-dir=manual','--import-map=local-imports.json','index.ts'],{env:{...process.env,SUPABASE_URL:'http://127.0.0.1:8701',SUPABASE_ANON_KEY:'mock-test-public',SUPABASE_SERVICE_ROLE_KEY:'mock-test-service',FAMILY_PUSH_ORIGIN:origin,FAMILY_PUSH_VAPID_SUBJECT:origin,FAMILY_PUSH_VAPID_PUBLIC:key.publicKey,FAMILY_PUSH_VAPID_PRIVATE:key.privateKey,FAMILY_PUSH_CRON_SECRET:cron}});
let err='';child.stderr.on('data',c=>err+=c);
try{
 const f=(body,extra={})=>fetch('http://127.0.0.1:8000',{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
 let r;
 for(let i=0;i<40;i++){try{r=await f({action:'config'});break;}catch{await sleep(100);}}
 if(!r)throw Error('Local function failed: '+err);
 assert.equal(r.status,401);
 const h={origin,authorization:'Bearer authorized'};
 r=await f({action:'config'},h);assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);assert.deepEqual(await r.json(),{vapidPublicKey:key.publicKey});
 assert.equal((await f({action:'config'},{...h,origin:'https://elsewhere.test'})).status,403);
 assert.equal((await f({action:'config'},{...h,authorization:'Bearer outsider'})).status,403);
 assert.equal((await f({action:'dispatch'},{...h,'x-family-cron-secret':cron})).status,403);
 assert.equal((await f({action:'dispatch'},{'x-family-cron-secret':'wrong'})).status,403);
 assert.equal((await f({action:'dispatch'},{'x-family-cron-secret':cron})).status,200);
 assert.equal((await f({action:'subscribe',subscription:{endpoint:'https://127.0.0.1/evil',keys:{p256dh:key.publicKey,auth:Buffer.alloc(16,7).toString('base64url')}}},h)).status,400);
 assert.equal((await f({action:'subscribe',subscription:{endpoint:provider,keys:{p256dh:key.publicKey,auth:Buffer.alloc(16,7).toString('base64url')}}},h)).status,200);
 assert.equal((await f({action:'unsubscribe',endpoint:provider},h)).status,200);
 assert.deepEqual(writes.map(w=>w[0].split('_').at(-1)),['claim','subscribe','unsubscribe']);
 assert.equal(writes[2][1].actor,'member');
 assert.equal(writes[2][1].sub_endpoint,provider);
 console.log('Deno request smoke: accepted member, rejected anonymous/nonmember/cross-origin/internal endpoint; authenticated cron only; subscribe and unsubscribe local path OK. Pinned library produced encrypted aes128gcm payload with topic (test sends no external requests).');
}finally{child.kill();stub.close();}
