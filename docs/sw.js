const CACHE='happiness-public-shell-v17letter1';
const assets=['./','./index.html','./style.css?v=20261214-nav1','./app.js?v=20261216-notice2','./api.js?v=20261216-notice2','./interaction-home.js?v=20261215-period1','./interaction-home.css?v=20261211-interactions2','./mood.js?v=20261216-notice2','./mood.css?v=20261216-notice2b','./blindbox.js?v=20261211-interactions2','./blindbox.css?v=20261211-interactions2','./blindbox-catalog.js?v=20261211-interactions2','./talk.js?v=20261211-interactions2','./talk.css?v=20261211-interactions2','./talk-topics.js?v=20261211-interactions2','./period.js?v=20261215-period1','./period.css?v=20261215-period1a','./model.js','./config.js','./manifest.webmanifest','./manifest.webmanifest?v=20261216-letter1','./icon-letter.svg','./icon-letter-180.png','./icon-letter-192.png','./icon-letter-512.png','./icon.svg','./icon-192.png','./icon-512.png'];
const allowed=new Set(assets.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(assets))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('happiness-public-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!allowed.has(e.request.url))return;
  e.respondWith(fetch(e.request).catch(()=>caches.match(e.request).then(r=>r||Response.error())));
});

// Only allow fixed templates from validated event codes. Never render arbitrary payload text.
self.addEventListener('push',event=>{
  let notice=null,tag='family-plan-reminder',title='我们的幸福计划',body='你有一条新提醒';
  try{
    const p=event.data?.json(),id=p?.id;
    if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)){
      notice=id;
      tag+='-'+id;
      const moods={happy:'幸福',joy:'开心',calm:'平静',hurt:'委屈',angry:'生气'};
      const actor=['老公','老婆','对方','跟进提醒'].includes(p.actor)?p.actor:null;
      const date=typeof p.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(p.date)?p.date:null;
      const timestamp=typeof p.date==='string'&&/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(p.date)?p.date:null;
      const actions={created:'新增了关怀记录',edited:'更新了关怀记录',completed:'完成了关怀跟进',followed:'补充了关怀跟进',shared:'分享了关怀记录',due:'今天有事项待跟进'};
      if(p.kind==='mood_preview'&&actor&&Object.hasOwn(moods,p.mood)){title='共享心情';body=actor+'：'+moods[p.mood]+(p.photo===true?'（附 1 张照片）':'');}
      if(p.kind==='talk_ready_preview'&&date){title='夫妻谈心';body=date+' 这周，你们都已分享。';}
      if((p.kind==='talk_due_preview'||p.kind==='talk_action_preview')&&timestamp){title='夫妻谈心';body=timestamp+(p.kind==='talk_due_preview'?' · 到谈心时间了':' · 有一项待跟进');}
      if(p.kind==='care_preview'&&actor&&Object.hasOwn(actions,p.action)){title='沟通关怀';body=actor+'：'+actions[p.action]+(date?' · 跟进 '+date:'');}

      if(p.kind==='period_partner'){title='经期提醒';body='这几天可以多关心一下对方。';}
      if(p.kind==='period_self'&&Number.isInteger(p.days)&&p.days>=1&&p.days<=7){title='经期提醒';body='距离预估提醒基准还有 '+p.days+' 天。';}
    }
  }catch{}
  event.waitUntil(self.registration.showNotification(title,{body,tag,icon:'./icon-192.png',data:notice?{notice}:undefined}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const id=event.notification.data?.notice;
  const notice=typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)?id:null;
  const destination=new URL('./?view=reminders',self.registration.scope);
  if(notice)destination.searchParams.set('notice',notice);
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const win=windows.find(w=>w.url.startsWith(self.registration.scope));
    if(win){
      win.postMessage({type:'family-reminders',...(notice?{notice}:{})});
      return win.focus();
    }
    return self.clients.openWindow(destination.href);
  })());
});
