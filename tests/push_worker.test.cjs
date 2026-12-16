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

test('consented period templates show only the allowlisted fixed strings',async()=>{
 const handlers=new Map(),shown=[];
 const self={registration:{scope:'https://example.test/',showNotification:async(...a)=>shown.push(a)},addEventListener:(n,f)=>handlers.set(n,f)};
 vm.runInNewContext(js,{self,URL});
 for(const data of [
  {id:'1'.repeat(32),kind:'period_self',days:7,body:'private'},
  {id:'2'.repeat(32),kind:'period_partner',days:7,body:'private'},
  {id:'3'.repeat(32),kind:'period_self',days:0,body:'private'},
  {kind:'period_self',days:7,body:'private'},
 ]){
  let pending;handlers.get('push')({data:{json:()=>data},waitUntil:x=>pending=x});await pending;
 }
 assert.deepEqual(shown.map(([t,x])=>[t,x.body]),[
  ['经期提醒','距离预估提醒基准还有 7 天。'],
  ['经期提醒','这几天可以多关心一下对方。'],
  ['我们的幸福计划','你有一条新提醒'],
  ['我们的幸福计划','你有一条新提醒'],
 ]);
});

test('special previews use fixed fields; valid opaque ID deep-links and injected text is ignored',async()=>{
 const handlers=new Map(),shown=[],opened=[],posts=[];let pending,clients=[];
 const self={registration:{scope:'https://example.test/family/',showNotification:async(...a)=>shown.push(a)},addEventListener:(n,f)=>handlers.set(n,f),
 clients:{matchAll:async()=>clients,openWindow:async x=>opened.push(x)}};
 vm.runInNewContext(js,{self,URL});
 const id='a'.repeat(32),waitUntil=p=>pending=p;
 for(const d of [
  {id,kind:'mood_preview',actor:'老公',mood:'happy',photo:true,description:'SECRET'},
  {id,kind:'talk_due_preview',date:'2026-12-15 21:00',draft:'SECRET'},
  {id,kind:'care_preview',actor:'老婆',date:'2026-12-15',action:'followed',detail:'SECRET'},
  {id,kind:'mood_preview',actor:'SECRET',mood:'happy',photo:true}
 ]){handlers.get('push')({data:{json:()=>d},waitUntil});await pending;}
 assert.deepEqual(shown.map(([t,x])=>[t,x.body]),[
 ['共享心情','老公：幸福（附 1 张照片）'],['夫妻谈心','2026-12-15 21:00 · 到谈心时间了'],
 ['沟通关怀','老婆：补充了关怀跟进 · 跟进 2026-12-15'],['我们的幸福计划','你有一条新提醒']]);
 handlers.get('notificationclick')({waitUntil,notification:{data:shown[0][1].data,close(){}}});await pending;
 assert.deepEqual(opened,['https://example.test/family/?view=reminders&notice='+id]);
 clients=[{url:'https://example.test/family/',postMessage:x=>posts.push([x.type,x.notice]),focus:()=>{}}];
 handlers.get('notificationclick')({waitUntil,notification:{data:{notice:id},close(){}}});await pending;
 assert.deepEqual(posts,[['family-reminders',id]]);
});
