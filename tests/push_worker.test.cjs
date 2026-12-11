const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../docs/sw.js'),'utf8');
test('push worker shows generic copy only; click opens the in-app reminder section',async()=>{
 const handlers=new Map(),shown=[],focused=[],posts=[],opens=[];
 let clients=[];
 const self={
   registration:{scope:'https://example.test/family/',showNotification:async(...v)=>shown.push(v)},
   addEventListener:(name,fn)=>handlers.set(name,fn),
   clients:{matchAll:async()=>clients,openWindow:async url=>opens.push(url)}
 };
 vm.runInNewContext(js,{self,URL});
 let waiting;
 const waitUntil=p=>waiting=p;
 handlers.get('push')({waitUntil,data:{json:()=>({title:'NOT FOR PREVIEW',body:'SECRET DETAIL'})}});
 await waiting;
 assert.equal(shown[0][0],'我们的幸福计划');
 assert.equal(shown[0][1].body,'你有一条新提醒');
 assert.ok(!JSON.stringify(shown).includes('SECRET DETAIL'));
 const tags=['a'.repeat(32),'b'.repeat(32),'a'.repeat(32)];
 for(const id of tags){handlers.get('push')({waitUntil,data:{json:()=>({id,body:'private details'})}});await waiting;}
 assert.deepEqual(shown.slice(1).map(x=>x[1].tag),tags.map(id=>'family-plan-reminder-'+id));
 assert(shown.every(x=>x[1].body==='你有一条新提醒'));
 handlers.get('notificationclick')({waitUntil,notification:{close(){}}});await waiting;
 assert.deepEqual(opens,['https://example.test/family/?view=reminders']);
 clients=[{url:'https://example.test/unrelated/'},{url:'https://example.test/family/',postMessage:x=>posts.push(x.type),focus:()=>focused.push('in-app')}];
 handlers.get('notificationclick')({waitUntil,notification:{close(){}}});await waiting;
 assert.deepEqual(posts,['family-reminders']);assert.deepEqual(focused,['in-app']);
});
