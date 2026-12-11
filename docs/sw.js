const CACHE='happiness-public-shell-v6interactions2';
const assets=['./','./index.html','./style.css?v=20261211-interactions2','./app.js?v=20261211-interactions2','./api.js?v=20261211-interactions2','./interaction-home.js?v=20261211-interactions2','./interaction-home.css?v=20261211-interactions2','./mood.js?v=20261211-interactions2','./mood.css?v=20261211-interactions2','./blindbox.js?v=20261211-interactions2','./blindbox.css?v=20261211-interactions2','./blindbox-catalog.js?v=20261211-interactions2','./talk.js?v=20261211-interactions2','./talk.css?v=20261211-interactions2','./talk-topics.js?v=20261211-interactions2','./model.js','./config.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
const allowed=new Set(assets.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(assets))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('happiness-public-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!allowed.has(e.request.url))return;
  e.respondWith(fetch(e.request).catch(()=>caches.match(e.request).then(r=>r||Response.error())));
});

// Never display sender-supplied payload or private household details.
self.addEventListener('push',event=>{
  let tag='family-plan-reminder';
  try{const id=event.data?.json()?.id;if(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))tag+='-'+id;}catch{}
  event.waitUntil(self.registration.showNotification('我们的幸福计划',{
    body:'你有一条新提醒',tag,icon:'./icon-192.png'
  }));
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
