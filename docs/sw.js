const CACHE='happiness-public-shell-v15period1a';
const assets=['./','./index.html','./style.css?v=20261214-nav1','./app.js?v=20261215-period1','./api.js?v=20261214-mood2','./interaction-home.js?v=20261215-period1','./interaction-home.css?v=20261211-interactions2','./mood.js?v=20261214-mood2','./mood.css?v=20261214-mood2','./blindbox.js?v=20261211-interactions2','./blindbox.css?v=20261211-interactions2','./blindbox-catalog.js?v=20261211-interactions2','./talk.js?v=20261211-interactions2','./talk.css?v=20261211-interactions2','./talk-topics.js?v=20261211-interactions2','./period.js?v=20261215-period1','./period.css?v=20261215-period1a','./model.js','./config.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
const allowed=new Set(assets.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(assets))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('happiness-public-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!allowed.has(e.request.url))return;
  e.respondWith(fetch(e.request).catch(()=>caches.match(e.request).then(r=>r||Response.error())));
});

// Only allow fixed templates from validated event codes. Never render arbitrary payload text.
self.addEventListener('push',event=>{
  let tag='family-plan-reminder',title='我们的幸福计划',body='你有一条新提醒';
  try{
    const p=event.data?.json(),id=p?.id;
    if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)){
      tag+='-'+id;
      if(p.kind==='period_partner'){title='经期提醒';body='这几天可以多关心一下对方。';}
      if(p.kind==='period_self'&&Number.isInteger(p.days)&&p.days>=1&&p.days<=7){title='经期提醒';body='距离预估提醒基准还有 '+p.days+' 天。';}
    }
  }catch{}
  event.waitUntil(self.registration.showNotification(title,{body,tag,icon:'./icon-192.png'}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const destination=new URL('./?view=reminders',self.registration.scope).href;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const win=windows.find(w=>w.url.startsWith(self.registration.scope));
    if(win){
      win.postMessage({type:'family-reminders'});
      return win.focus();
    }
    return self.clients.openWindow(destination);
  })());
});
