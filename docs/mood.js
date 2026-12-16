const options=[
 ['happy','幸福','#FFC4D8','M20 29Q28 41 36 29Z'],
 ['joy','开心','#FFD287','M20 30Q28 39 36 30'],
 ['calm','平静','#FFE4A2','M22 33H34'],
 ['hurt','委屈','#CAB6F9','M21 35Q28 29 35 35'],
 ['angry','生气','#FFAAA5','M20 35Q28 28 36 35']
];
const warm={hug:'给你一个抱抱',listen:'我在，愿意听你说',together:'我们找点时间聊聊'};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const dateRE=/^\d{4}-\d\d-\d\d$/;
const exists=x=>options.some(([id])=>id===x);
const ymd=x=>x.toISOString().slice(0,10);
const dateText=d=>dateRE.test(d)?Number(d.slice(5,7))+'月'+Number(d.slice(8,10))+'日':'';
const shanghai=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const rowLabel=code=>options.find(([id])=>id===code)?.[1]||'';
const icons={
 calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v5m8-5v5M4 11h16"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 heart:'<path d="M20.8 9c0 4.2-8.8 10.2-8.8 10.2S3.2 13.2 3.2 9a4.5 4.5 0 0 1 8.8-1.6A4.5 4.5 0 0 1 20.8 9Z"/>',
 back:'<path d="m15 18-6-6 6-6"/>',forward:'<path d="m9 18 6-6-6-6"/>',
 refresh:'<path d="M20 7v5h-5m5 0a8 8 0 1 0-2 5"/>'
};
function icon(n){return '<svg aria-hidden="true" viewBox="0 0 24 24" class="mood-icon" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icons[n]+'</svg>'}
export function moodFace(code){
 const idx=options.findIndex(([id])=>id===code), [, ,fill,mouth]=options[Math.max(0,idx===-1?2:idx)];
 const eyes=idx===4?'<path d="m17 20 6 3m16-3-6 3" fill="none" stroke-width="2.7"/>':idx===0?'<path d="M16 22q4-4 8 0m8 0q4-4 8 0" fill="none" stroke-width="2.1"/>':'<circle cx="20" cy="23" r="2.2"/><circle cx="36" cy="23" r="2.2"/>';
 const tear=idx===3?'<path fill="#6257B7" d="m38 27-3.2 5a3.2 3.2 0 0 0 6.4 0z"/>':'';
 return '<svg class="mood-face" aria-hidden="true" viewBox="0 0 56 56" focusable="false"><circle cx="28" cy="28" r="25" fill="'+fill+'"/><path d="M10 19Q13 13 20 12" stroke="white" stroke-width="2.4" fill="none" opacity=".75"/><circle cx="15" cy="31" r="3.4" fill="#D74886" opacity=".34"/><circle cx="41" cy="31" r="3.4" fill="#D74886" opacity=".34"/><g stroke="#55314A" fill="#55314A" stroke-linecap="round">'+eyes+'<path d="'+mouth+'" fill="none" stroke-width="2.5"/></g>'+tear+'</svg>';
}
export const moodChoices=options.map(([id,label])=>({id,label}));
const btn=(label,attrs='',extra='')=>'<button type="button" class="mood-btn '+extra+'" '+attrs+'>'+label+'</button>';
function offsetMonth(month,delta){
 const d=new Date(month+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);return ymd(d);
}
function nextDays(day){
 const status=new Date(day+'T00:00:00Z');
 return Array.from({length:7},(_,i)=>ymd(new Date(+status+(i-6)*86400000)));
}
function monthLayout(month){
 const first=new Date(month+'T00:00:00Z'), end=new Date(offsetMonth(month,1)+'T00:00:00Z');
 return {offset:(first.getUTCDay()+6)%7,count:Math.round((end-first)/86400000)};
}
function focusFrom(initial){
 if(typeof initial!=='string')return null;
 const raw=initial.replace(/^mood:/,'');
 return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(raw)?raw:null;
}
const photoPath=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/;
const picture=p=>photoPath.test(p||'')?'<div class="mood-picture" data-md-photo="'+esc(p)+'"><small>正在读取图片…</small></div>':'';
export async function cleanMoodPhoto(file){
 if(!file||!file.size||file.size>12*1024*1024)throw Error('请选择 12 MB 以内的图片。');
 if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type))throw Error('请选择 JPEG、PNG 或 WebP 图片；HEIC 支持取决于设备。');
 let source=null, temp=null;
 try{
  if(typeof createImageBitmap==='function')try{source=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{}
  if(!source){
   temp=URL.createObjectURL(file);const img=new Image();img.src=temp;await img.decode();source=img;
  }
  const w=source.naturalWidth||source.width,h=source.naturalHeight||source.height;
  if(!w||!h||w*h>45000000)throw Error('图片尺寸过大，请先缩小图片。');
  const factor=Math.min(1,1440/w,1440/h),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
  const g=canvas.getContext('2d');g.fillStyle='white';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(source,0,0,canvas.width,canvas.height);
  for(const quality of [.85,.7,.5]){
   const blob=await new Promise(res=>canvas.toBlob(res,'image/jpeg',quality));
   if(blob?.size&&blob.size<=2097152)return blob;
  }
  throw Error('图片压缩后仍然过大，请换一张。');
 }finally{source?.close?.();if(temp)URL.revokeObjectURL(temp);}
}

export function mount(root,ctx){
 let day=shanghai(), month=day.slice(0,7)+'-01', selected=exists(ctx.initial)?ctx.initial:null, message='';
 let historyTarget=day, focus=focusFrom(ctx.initial), data={recent:[],history:[],partner:null};
 let peerMonth=[],todayPeer=null,openedId=null,openedDetail=null,detailSeq=0,range='both',peerFailed=false,peerLoading=true,partyOpen=ctx.initial==='peer',calendarAction=false;
 let confirmed=null, writing=false, ready=false, touched=Boolean(selected), typed=false, live=true, seq=0;
 let inEditor=false, hasDraft=!!selected, photoEdit=false, imageBlob=null, draftUrl=null, pendingPath=null, uploadReady=false, preparing=false;
 const photoUrls=new Set();
 function alive(){return live&&!ctx.signal?.aborted;}
 root.innerHTML='<section class="mood-screen mood-flows" aria-label="今日心情"><div class="mood-line mood-topline"><div><p class="mood-date" data-md-date></p><p>记录自己，也听听对方。</p></div>'+btn(icon('refresh')+'<span class="mood-sr">刷新心情</span>','data-md-action="refresh"','mood-icon-btn')+'</div>'
  +'<div class="mood-twin" data-md-twin></div><p class="mood-status" role="status" aria-live="polite" data-md-status>正在读取心情…</p>'
  +'<section class="mood-card mood-partner-box" aria-label="对方的心情详情" data-md-partner hidden></section>'
  +'<section class="mood-card" id="mood-history" data-md-history></section><details class="mood-card mood-footprint"><summary>我的最近 7 天心情足迹</summary><div class="mood-week" data-md-week></div></details>'
  +'<section class="mood-editor" aria-labelledby="mood-edit-title" hidden><button type="button" class="mood-btn mood-editor-back" data-md-action="close-editor">'+icon('back')+'返回心情</button><div class="mood-card mood-hero"><div class="mood-head"><div><h3 id="mood-edit-title" tabindex="-1">记录我的心情</h3><p>说多少都可以，不必解释。</p><p class="mood-selected-label" data-md-selected></p></div><div class="mood-big" aria-hidden="true" data-md-figure></div></div></div>'
  +'<section class="mood-card mood-compose"><div class="mood-line"><label for="mood-note" id="mood-note-label">留一句心情</label><span class="mood-pill">选填</span></div><textarea id="mood-note" maxlength="1000" rows="3" placeholder="写给此刻的自己……"></textarea></section>'
  +'<section class="mood-card mood-photo-section" aria-labelledby="mood-photo-label"><div class="mood-line"><h3 id="mood-photo-label">添加图片</h3><span class="mood-pill">选填 · 1 张</span></div><div data-md-photo-compose></div><input type="file" id="mood-photo-input" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden><p class="mood-help">图片只随这条心情显示，不会进入手机通知。</p></section>'
  +'<section class="mood-card mood-compose"><div class="mood-actions">'
  +btn(icon('lock')+'只记给自己','data-md-action="save"')+btn('分享给对方','data-md-action="share"','mood-primary')
  +'</div><p class="mood-help" data-md-help></p><p class="mood-status" role="status" aria-live="polite" data-md-sheet-status></p><div data-md-received></div></section></section></section>';
 const $=s=>root.querySelector(s);
 const note=$('#mood-note'), status=$('[data-md-status]'),editor=$('.mood-editor'),fileInput=$('#mood-photo-input');
 function say(str,bad=false){status.textContent=str;status.dataset.error=String(bad);const panel=$('[data-md-sheet-status]');panel.textContent=inEditor?str:'';panel.dataset.error=String(bad);}
 function loadPictures(host){
  for(const img of host.querySelectorAll('[data-md-photo]')){
   const path=img.dataset.mdPhoto;
   if(!photoPath.test(path)||!ctx.moodPhoto||img.dataset.loading)continue;
   else {
    img.dataset.loading='1';
    void ctx.moodPhoto.get(path).then(blob=>{
     if(!alive()||!img.isConnected||img.dataset.mdPhoto!==path)return;
     if(!(blob instanceof Blob)||!blob.type.startsWith('image/'))throw Error('image data expected');
     const url=URL.createObjectURL(blob);photoUrls.add(url);
     const pic=document.createElement('img');pic.src=url;pic.alt='心情图片';pic.dataset.mdFetched='1';img.replaceChildren(pic);
    }).catch(()=>{if(alive()&&img.isConnected)img.textContent='这张图片暂时无法查看。';});
   }
  }
 }
 function clearPictures(host){
  for(const img of host.querySelectorAll('img[data-md-fetched]')){photoUrls.delete(img.src);URL.revokeObjectURL(img.src);}
 }
 function cleanPending(){const path=pendingPath;pendingPath=null;uploadReady=false;if(path)void ctx.moodPhoto?.remove(path).catch(()=>{});}
 function setDraftBlob(blob){
  if(draftUrl){URL.revokeObjectURL(draftUrl);draftUrl=null;}
  imageBlob=blob;
  if(blob)draftUrl=URL.createObjectURL(blob);
 }
 function photoUi(){
  const host=$('[data-md-photo-compose]');clearPictures(host);
  const saved=!photoEdit&&confirmed?.photo_path;
  host.innerHTML=(draftUrl?'<div class="mood-picture"><img alt="新选图片预览" src="'+esc(draftUrl)+'"></div>':picture(saved))
   +(draftUrl||saved?'<div class="mood-links">'+btn('更换图片','data-md-action="choose-photo"')+btn('移除图片','data-md-action="remove-photo"')+'</div>'
   :btn('＋ 添加图片','data-md-action="choose-photo"','mood-photo-select'));
  for(const b of host.querySelectorAll('button'))b.disabled=writing||preparing||!ctx.moodPhoto;
  loadPictures(host);
 }
 function openEditor(code=selected||confirmed?.mood){
  if(!exists(code)||inEditor)return;
  selected=code;hasDraft=true;inEditor=true;editor.hidden=false;
  for(const child of editor.parentElement.children)if(child!==editor)child.hidden=true;
  ctx.openSubpage?.();
  ctx.setDirty?.(typed||photoEdit);
  $('[data-md-sheet-status]').textContent='';
  showControls(true);photoUi();$('#mood-edit-title').focus({preventScroll:true});
  editor.scrollIntoView({block:'start'});
 }
 function closeEditor({success=false,history=false}={}){
  if(!inEditor||(!success&&writing))return false;
  inEditor=false;editor.hidden=true;
  for(const child of editor.parentElement.children)if(child!==editor)child.hidden=false;
  showPartner();showTwin();loadPictures($('[data-md-history]'));
  ctx.setDirty?.(false);
  if(!history)ctx.closeSubpage?.();
  $('[data-md-action="edit"]')?.focus({preventScroll:true});
  return true;
 }
 function showDate(){
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  $('[data-md-date]').textContent=(hour<12?'早上好':hour<18?'下午好':'晚上好')+' · '+dateText(day);
 }
 function showControls(animate=false){
  root.querySelectorAll('.mood-choice').forEach(button=>{
   button.setAttribute('aria-pressed',String(button.dataset.value===selected));
   button.disabled=writing;
  });
  if(animate||!$('[data-md-figure]').firstChild){
   $('[data-md-figure]').innerHTML='<span '+(animate?'class="mood-bounce"':'')+'>'+moodFace(selected||'calm')+'</span>';
  }
  $('[data-md-selected]').textContent=selected?'今天，我觉得'+rowLabel(selected):'';
  const warn=selected==='hurt'||selected==='angry';
  const shared=Boolean(confirmed?.shared_at);
  $('[data-md-help]').textContent=(shared?'今天这条目前已共享。选「只记给自己」即可撤回。':'不点分享，就只有你自己能看到。')+' 分享时，对方可以看到所选心情和填写的文字。'+(warn?' 主动分享这一状态时，每天最多发一条关怀提醒。':'');
  for(const action of ['save','share']) $('[data-md-action="'+action+'"]').disabled=writing||preparing||!ready||!selected;
  note.disabled=writing;
  $('[data-md-received]').innerHTML=confirmed?.reaction?'<p class="mood-help">'+icon('heart')+' 收到回应：'+esc(warm[confirmed.reaction]||'已收到暖心回应')+'</p>':'';
 }
 const validPeer=p=>p&&p.author_id!==ctx.user.id&&p.shared_at&&dateRE.test(p.mood_day||'')&&exists(p.mood);
 const newest=()=>todayPeer||(validPeer(data.partner)?data.partner:null);
 const partnerLabel=p=>ctx.actors?.get?.(p?.author_id)||'另一半';
 function showTwin(){
  const cur=confirmed, partner=newest(), sameDay=partner?.mood_day===day;
  const first='<button type="button" class="mood-tile" data-md-action="edit"><span class="mood-tile-label">我的心情</span><span class="mood-tile-arrow" aria-hidden="true">›</span>'+(cur?moodFace(cur.mood):icon('heart'))+'<strong>'+esc(cur?rowLabel(cur.mood):'还没记录')+'</strong><small>'+(cur?(cur.shared_at?'已分享给对方':'仅自己可见'):'不打卡也没关系')+'</small><span class="mood-tile-foot">'+(cur?'更新心情':'写下今天')+'</span></button>';
  const no=peerLoading?'正在读取…':peerFailed?'暂时无法查看':'今天暂无分享';
  const second='<button type="button" class="mood-tile peer" data-md-action="open-peer" aria-expanded="'+(partyOpen&&!!openedId)+'"><span class="mood-tile-label">对方分享</span><span class="mood-tile-arrow" aria-hidden="true">›</span>'+(sameDay?moodFace(partner.mood):icon('heart'))+'<strong>'+esc(sameDay?rowLabel(partner.mood):no)+'</strong><small>'+(sameDay?'今天 · 主动分享':partner?'上次分享 · '+esc(dateText(partner.mood_day)):'只显示主动分享')+'</small><span class="mood-tile-foot">'+(sameDay?'看留言 · 回应':partner?'看上次分享':'看共享日历')+'</span></button>';
  $('[data-md-twin]').innerHTML=first+second+'<div class="mood-card mood-picker"><h3>选一项，写下此刻</h3><div class="mood-choices" role="group" aria-label="选择今天的心情">'+options.map(([id,label])=>'<button type="button" class="mood-choice" data-md-action="pick" data-value="'+id+'">'+moodFace(id)+'<span>'+label+'</span></button>').join('')+'</div></div>';
 }
 function visiblePartner(id){
  return [todayPeer,...peerMonth,data.partner,openedDetail].find(p=>validPeer(p)&&p.id===id);
 }
 function showPartner(){
  const p=visiblePartner(openedId), target=$('[data-md-partner]');
  clearPictures(target);
  target.hidden=inEditor||!partyOpen||(!openedId&&!peerFailed);
  if(target.hidden){target.replaceChildren();return;}
  const reply=currentReply(p);
  target.innerHTML='<div class="mood-line"><h3>对方分享</h3>'+btn('收起','data-md-action="close-peer"')+'</div>'
   +(!p?'<p class="mood-help">这条分享已不可查看。</p>':'<div class="mood-partner"><div class="mood-partner-face">'+moodFace(p.mood)+'</div><div><p class="mood-subline"><strong>'+esc(partnerLabel(p))+'</strong> · '+esc(dateText(p.mood_day))+'</p><p class="mood-partner-title">'+esc(rowLabel(p.mood))+'</p>'+(p.description?'<p class="mood-description">'+esc(p.description)+'</p>':'')+'</div></div>'+picture(openedDetail?.id===p.id?openedDetail.photo_path:p.photo_path)
    +'<div class="mood-links">'+(!reply?btn('暖心回应','data-md-action="warm" aria-controls="mood-reactions" aria-expanded="false"'):'<span class="mood-pill">已回应：'+esc(warm[reply])+'</span>')
    +btn('发起沟通','data-md-action="care"')+btn('创建陪伴计划','data-md-action="plan"')+'</div>'
    +(!reply?'<div class="mood-links mood-reactions" id="mood-reactions" hidden>'+Object.entries(warm).map(([k,v])=>btn(esc(v),'data-md-action="react" data-value="'+k+'"')).join('')+'</div>':''));
  loadPictures(target);
 }
 function currentReply(p){return p&&openedDetail?.id===p.id?openedDetail.reaction:p&&data.partner?.id===p.id?data.partner.reaction:null;}
 async function loadDetail(id){
  const n=++detailSeq;
  try{
   const v=await ctx.rpc('happiness_mood_get',{month_start:month,focus_mood:id});
   if(!alive()||n!==detailSeq||openedId!==id)return;
   openedDetail=validPeer(v?.partner)&&v.partner.id===id?v.partner:null;
   if(!openedDetail){peerMonth=peerMonth.filter(x=>x.id!==id);if(todayPeer?.id===id)todayPeer=null;if(data.partner?.id===id)data.partner=null;showTwin();showHistory();}
   showPartner();
  }catch{
   if(!alive()||n!==detailSeq||openedId!==id)return;
   openedDetail=null;peerMonth=peerMonth.filter(x=>x.id!==id);if(todayPeer?.id===id)todayPeer=null;if(data.partner?.id===id)data.partner=null;showTwin();showHistory();showPartner();
  }
 }
 function openPeer(p){
  partyOpen=true;openedId=p?.id||null;openedDetail=null;
  if(!p){partyOpen=false;range='peer';showTwin();showPartner();showHistory();$('[data-md-history]').scrollIntoView({block:'start'});return;}
  showTwin();showPartner();$('[data-md-partner]').scrollIntoView({block:'nearest'});
  void loadDetail(p.id);
 }
 function showHistory(){
  const host=$('[data-md-history]');clearPictures(host);
  const mine=new Map(data.history.map(x=>[x.mood_day,x])),peerMap=new Map(peerMonth.map(x=>[x.mood_day,x]));
  const {offset,count}=monthLayout(month);
  const own=range!=='peer',other=range!=='mine';
  const tabs=[['both','一起看'],['mine','我'],['peer','对方分享']].map(([v,l])=>btn(l,'data-md-action="range" data-value="'+v+'" aria-pressed="'+(range===v)+'"')).join('');
  const mark=(m,cls)=>m?'<span class="mood-mark '+cls+'">'+moodFace(m.mood)+'</span>':'';
  const a=own?mine.get(historyTarget):null,b=other?peerMap.get(historyTarget):null;
  const detail=(r,isPeer)=>'<article class="mood-history-record '+(isPeer?'is-peer':'')+'"><div class="mood-line"><strong>'+(isPeer?'对方分享':'我')+' · '+esc(rowLabel(r.mood))+'</strong>'+(!isPeer?'<span class="mood-pill">'+(r.shared_at?'已分享':'仅自己可见')+'</span>':'')+'</div>'
    +(r.description?'<p class="mood-description">'+esc(r.description)+'</p>':'')
    +(!isPeer?picture(r.photo_path):'')+(isPeer?btn('查看并回应','data-md-action="history-peer" data-value="'+esc(r.id)+'"'):(r.reaction?'<p class="mood-help">收到回应：'+esc(warm[r.reaction])+'</p>':'')+(r.shared_at?btn('撤回分享','data-md-action="revoke" data-value="'+esc(r.id)+'"'):''))+'</article>';
  host.innerHTML='<div class="mood-line"><h3>心情日历</h3><span class="mood-pill">只看可见记录</span></div><div class="mood-range" role="group" aria-label="日历范围">'+tabs+'</div><div class="mood-month">'+btn(icon('back'),'data-md-action="old" aria-label="上一个月"'+(month<='2000-01-01'?' disabled':''),'mood-icon-btn')
   +'<strong>'+esc(month.slice(0,4))+' 年 '+Number(month.slice(5,7))+' 月</strong>'+btn(icon('forward'),'data-md-action="new" aria-label="下一个月"'+(month>=day.slice(0,7)+'-01'?' disabled':''),'mood-icon-btn')
   +'</div><div class="mood-legend">'+(own?'<span><i></i>我的记录</span>':'')+(other?'<span><i class="peer"></i>对方主动分享</span>':'')+'</div><div class="mood-month-grid">'+Array.from('一二三四五六日').map(x=>'<span class="mood-week-name">'+x+'</span>').join('')+'<span aria-hidden="true"></span>'.repeat(offset)
   +Array.from({length:count},(_,i)=>{
    const d=month.slice(0,8)+String(i+1).padStart(2,'0'), x=own?mine.get(d):null,y=other?peerMap.get(d):null;
    return '<button type="button" class="mood-month-day '+(x||y?'':'blank')+'" data-md-action="date" data-value="'+d+'" aria-label="'+dateText(d)+(x?'，我 '+rowLabel(x.mood):'')+(y?'，对方分享 '+rowLabel(y.mood):'')+(!x&&!y?'，没有可见记录':'')+'" aria-pressed="'+(historyTarget===d)+'"><span>'+(i+1)+'</span><span class="mood-marks">'+mark(x,'mine')+mark(y,'peer')+'</span></button>';
   }).join('')+'</div><div class="mood-day-details"><strong>'+esc(dateText(historyTarget))+(historyTarget===day?' · 今天':'')+'</strong>'
   +(a?detail(a,false):'')+(b?detail(b,true):'')+(!a&&!b?'<p class="mood-help">'+(peerLoading&&other?'正在读取可见记录…':peerFailed&&other?'暂时无法读取对方分享。':'这一天没有可见记录。')+'</p>':'')+'</div>';
  if(!inEditor)loadPictures(host);
 }
 function refreshDisplay(){
   showDate();showControls();showTwin();showPartner();showHistory();
   const own=new Map(data.recent.map(r=>[r.mood_day,r]));
   $('[data-md-week]').innerHTML=nextDays(day).map(d=>{
     const r=own.get(d);
     return '<div class="mood-week-day" aria-label="'+dateText(d)+(r?'，'+rowLabel(r.mood):'，未记录')+'">'+(r?moodFace(r.mood):'<span class="mood-empty-day" aria-hidden="true"></span>')+'<span>'+Number(d.slice(8))+'日</span></div>';
   }).join('');
 }
 async function refresh({quiet=false,force=false}={}){
  const mark=++seq,targetMonth=month,loadFocus=focus;
  const currentMonth=shanghai().slice(0,7)+'-01';
  const old=JSON.stringify([data,todayPeer,peerMonth,peerFailed]);
  try{
   const shared=m=>ctx.sharedMoods(m).then(r=>Array.isArray(r)?r.filter(validPeer):[]).catch(()=>null);
   const list=shared(targetMonth);
   const [result,calendar,nowList,deep]=await Promise.all([
     ctx.rpc('happiness_mood_get',{month_start:targetMonth,focus_mood:null}),list,
     currentMonth===targetMonth?list:shared(currentMonth),
     loadFocus?ctx.rpc('happiness_mood_get',{month_start:targetMonth,focus_mood:loadFocus}).catch(()=>null):null
   ]);
   if(!alive()||mark!==seq)return;
   if(!result||!dateRE.test(result.day)||!Array.isArray(result.history)||!Array.isArray(result.recent))throw Error('Invalid response');
   data=result;day=result.day;ready=true;peerLoading=false;peerFailed=calendar===null||nowList===null;
   peerMonth=calendar||[];todayPeer=(nowList||[]).find(x=>x.mood_day===day)||null;
   if(openedId&&!openedDetail?.mood_day?.startsWith(targetMonth.slice(0,7))&&openedDetail?.mood_day!==day){
     // Re-check an older open sharing, even when browsing a different month.
     if(openedId!==data.partner?.id)void loadDetail(openedId);
   }else if(openedId&&!([todayPeer,...peerMonth,data.partner].some(x=>x?.id===openedId))){
     openedDetail=null;detailSeq++;
   }
   if(loadFocus){
    focus=null;
    if(dateRE.test(deep?.focus_day||'')){
      const wanted=deep.focus_day.slice(0,7)+'-01';historyTarget=deep.focus_day;
      if(month!==wanted){month=wanted;await refresh({quiet,force});return;}
    }else if(validPeer(deep?.partner)){partyOpen=true;openedId=deep.partner.id;openedDetail=deep.partner;}
    else say('这条分享已不可查看。');
   }
   if(!touched||force){
    confirmed=data.recent.find(r=>r.mood_day===day)||null;
    if(force||!touched){if(!inEditor&&!hasDraft)selected=confirmed?.mood||selected;message=confirmed?.description||'';note.value=message;}
   }else if(!confirmed){
    confirmed=data.recent.find(r=>r.mood_day===day)||null;
    if(!typed&&confirmed){message=confirmed.description||'';note.value=message;}
   }
   if(partyOpen&&!openedId&&ctx.initial==='peer'){const p=newest();if(p){openedId=p.id;openedDetail=p;}}
   const changed=old!==JSON.stringify([data,todayPeer,peerMonth,peerFailed]);
   if(force||!quiet||changed){refreshDisplay();if(inEditor)photoUi();}
   if(calendarAction){calendarAction=false;$('.mood-month strong')?.scrollIntoView({block:'nearest'});}
   if(!quiet&&!loadFocus)say(peerFailed?'部分分享暂时无法读取，请点刷新重试。':'',peerFailed);
  }catch{
   if(!alive()||mark!==seq)return;
   data.partner=null;peerMonth=[];todayPeer=null;openedDetail=null;detailSeq++;peerLoading=false;peerFailed=true;refreshDisplay();
   if(!quiet)say('暂时读不到心情记录，请点刷新后重试。',true);
  }
 }
 async function run(action,value){
  if(writing||!alive())return;
  const changesToday=action==='save'||action==='share';
  if(changesToday&&(!selected||!ready))return;
  if(action==='revoke'&&!window.confirm('撤回后，对方不能再查看这条心情。确定撤回？'))return;
  if(action==='save'&&confirmed?.shared_at&&!window.confirm('将这条心情改成仅自己可见？对方将无法继续查看。'))return;
  writing=true;seq++;showControls();say('正在保存…');
  try{
   let summary;
   if(changesToday){
    let shared=action==='share';
    let path=photoEdit?null:confirmed?.photo_path||null;
    if(imageBlob){
     if(!ctx.moodPhoto)throw Error('图片服务暂不可用。');
     if(!pendingPath)pendingPath=ctx.user.id+'/'+crypto.randomUUID()+'.jpg';
     if(!uploadReady){
      try{await ctx.moodPhoto.upload(pendingPath,imageBlob);}
      catch(error){const uploaded=await ctx.moodPhoto.get(pendingPath).catch(()=>null);if(uploaded?.type!=='image/jpeg'||uploaded.size!==imageBlob.size)throw error;}
      uploadReady=true;
     }
     if(!alive())return;
     path=pendingPath;
    }
    const result=await ctx.rpc('happiness_mood_save_photo',{mood_code:selected,mood_text:message,share_it:shared,expected_rev:confirmed?.rev??0,next_photo:path});
    pendingPath=null;uploadReady=false;setDraftBlob(null);photoEdit=false;hasDraft=false;
    if(result?.detach_path&&photoPath.test(result.detach_path))void ctx.moodPhoto?.remove(result.detach_path).catch(()=>{});
    summary=shared?'已分享给对方。':'已保存，只有自己可以看到。';touched=false;typed=false;ctx.setDirty?.(false);
   }else if(action==='revoke'){
    await ctx.rpc('happiness_mood_revoke',{mood_id:value});if(confirmed?.id===value)confirmed=null;summary='已撤回分享。';
   }else{
    const p=visiblePartner(openedId);if(!p)throw Error('not visible');
    await ctx.rpc('happiness_mood_reply',{mood_id:p.id,reaction_code:value});openedDetail={...p,reaction:value};summary='已送出暖心回应。';
   }
   if(!alive())return;
   await refresh({quiet:true,force:changesToday});
   if(!alive())return;if(action==='react')showPartner();if(changesToday)closeEditor({success:true});say(summary);if(changesToday||action==='revoke'||action==='react')void ctx.refresh?.();
  }catch(error){
   if(!alive())return;
   const conflict=error?.code==='40001'||error?.status===409;
   if(conflict){touched=true;confirmed=null;await refresh({quiet:true});}
   else if(action==='react'){await refresh({quiet:true});}
   if(alive())say(conflict?'另一台设备有新修改。已更新版本，你的输入仍保留，请确认后再保存。':'操作未完成，请刷新后重试。',true);
  }finally{if(alive()){writing=false;showControls();if(inEditor)photoUi();}}
 }
 function click(event){
  const b=event.target.closest?.('[data-md-action]');
  if(!b||!root.contains(b)||b.disabled||!alive())return;
  const action=b.dataset.mdAction,value=b.dataset.value;
  if(action==='pick'&&!writing){selected=value;touched=true;openEditor(value);return;}
  if(action==='edit'){
   if(hasDraft||confirmed)openEditor(selected||confirmed?.mood);
   else $('.mood-picker button')?.focus();
   return;
  }
  if(action==='close-editor'){closeEditor();return;}
  if(action==='choose-photo'){fileInput.click();return;}
  if(action==='remove-photo'&&!preparing&&!writing){cleanPending();setDraftBlob(null);photoEdit=true;hasDraft=true;ctx.setDirty?.(true);photoUi();return;}
  if(action==='open-peer'){const p=newest();if(p&&partyOpen&&p.id===openedId){partyOpen=false;showTwin();showPartner();}else openPeer(p);return;}
  if(action==='close-peer'){partyOpen=false;openedId=null;openedDetail=null;detailSeq++;showTwin();showPartner();$('[data-md-action="open-peer"]')?.focus({preventScroll:true});return;}
  if(action==='history-peer'){openPeer(peerMonth.find(p=>p.id===value));return;}
  if(action==='refresh'){focus=null;void refresh();return;}
  if(action==='old'||action==='new'){
   if(writing)return;month=offsetMonth(month,action==='old'?-1:1);historyTarget=month===day.slice(0,7)+'-01'?day:month;
   data.history=[];peerMonth=[];peerLoading=true;calendarAction=true;showHistory();void refresh();return;
  }
  if(action==='range'){range=value;showHistory();$('[data-md-action="range"][data-value="'+value+'"]')?.focus({preventScroll:true});return;}
  if(action==='date'){historyTarget=value;showHistory();$('[data-md-action="date"][data-value="'+value+'"]')?.focus({preventScroll:true});return;}
  if(action==='warm'){
   const host=$('#mood-reactions');if(host){host.hidden=!host.hidden;b.setAttribute('aria-expanded',String(!host.hidden));if(!host.hidden)host.querySelector('button')?.focus();}
   return;
  }
  if(action==='care'||action==='plan'){if(!writing)ctx.go(action==='care'?'care':'activity',{quick:true});return;}
  if(['save','share','revoke','react'].includes(action))void run(action,value);
 }
 function input(){touched=true;typed=true;hasDraft=true;message=note.value;ctx.setDirty?.(true);}
 async function photoInput(){
  const file=fileInput.files?.[0];fileInput.value='';
  if(!file||preparing||writing)return;
  preparing=true;showControls();photoUi();
  try{const blob=await cleanMoodPhoto(file);if(!alive())return;cleanPending();setDraftBlob(blob);photoEdit=true;hasDraft=true;ctx.setDirty?.(inEditor);say('图片已准备好，保存时上传。');}
  catch(e){if(alive())say(e?.message||'无法读取图片，请更换格式。',true);}
  finally{if(alive()){preparing=false;showControls();photoUi();}}
 }
 function interval(){if(!writing&&document.visibilityState==='visible')void refresh({quiet:true});}
 root.addEventListener('click',click);note.addEventListener('input',input);fileInput.addEventListener('change',photoInput);ctx.onBack?.(()=>inEditor?(!writing&&closeEditor({history:true})):true);
 const timer=setInterval(interval,20000);
 document.addEventListener('visibilitychange',interval);
 function cleanup(){
  if(!live)return;live=false;clearInterval(timer);
  document.removeEventListener('visibilitychange',interval);
  root.removeEventListener('click',click);note.removeEventListener('input',input);fileInput.removeEventListener('change',photoInput);setDraftBlob(null);for(const url of photoUrls)URL.revokeObjectURL(url);photoUrls.clear();
 }
 ctx.signal?.addEventListener('abort',cleanup,{once:true});
 refreshDisplay();if(selected)openEditor();void refresh();return cleanup;
}
