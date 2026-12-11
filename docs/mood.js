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
export function mount(root,ctx){
 let day=shanghai(), month=day.slice(0,7)+'-01', selected=exists(ctx.initial)?ctx.initial:null, message='';
 let historyOpen=false, historyTarget='', focus=focusFrom(ctx.initial), data={recent:[],history:[],partner:null};
 let confirmed=null, writing=false, ready=false, touched=Boolean(selected), typed=false, live=true, seq=0, historyFocus=false;
 function alive(){return live&&!ctx.signal?.aborted;}
 root.innerHTML='<section class="mood-screen" aria-label="今日心情"><div class="mood-card mood-hero"><div class="mood-head"><div><p class="mood-date" data-md-date></p><h3>此刻，你还好吗？</h3><p>说多少都可以，不必解释。</p></div><div class="mood-big" aria-hidden="true" data-md-figure></div></div><p id="mood-choice-label" class="mood-sr">选择今天的心情</p><div class="mood-choices" role="group" aria-labelledby="mood-choice-label">'
  +options.map(([id,label])=>'<button type="button" class="mood-choice" data-md-action="pick" data-value="'+id+'" aria-pressed="false">'+moodFace(id)+'<span>'+label+'</span></button>').join('')
  +'</div></div><p class="mood-status" role="status" aria-live="polite" data-md-status>正在读取心情…</p>'
  +'<section class="mood-card mood-compose" aria-labelledby="mood-note-label"><div class="mood-line"><label for="mood-note" id="mood-note-label">留一句心情</label><span class="mood-pill">选填</span></div><textarea id="mood-note" maxlength="1000" rows="3" placeholder="想写就写，不写也可以。"></textarea><div class="mood-actions">'
  +btn(icon('lock')+'只记给自己','data-md-action="save"')+btn('分享给对方','data-md-action="share"','mood-primary')
  +'</div><p class="mood-help" data-md-help></p><div data-md-received></div></section>'
  +'<section class="mood-card" aria-labelledby="mood-partner-heading"><div class="mood-line"><h3 id="mood-partner-heading">另一半主动分享</h3>'+btn(icon('refresh')+'<span class="mood-sr">刷新心情</span>','data-md-action="refresh"','mood-icon-btn')+'</div><div data-md-partner></div></section>'
  +'<section class="mood-card" aria-labelledby="mood-week-heading"><div class="mood-line"><h3 id="mood-week-heading">最近 7 天</h3>'+btn(icon('calendar')+'历史日历','data-md-action="history" aria-expanded="false" aria-controls="mood-history"')+'</div><div class="mood-week" data-md-week></div></section>'
  +'<section class="mood-card" id="mood-history" hidden data-md-history></section></section>';
 const $=s=>root.querySelector(s);
 const note=$('#mood-note'), status=$('[data-md-status]');
 function say(str,bad=false){status.textContent=str;status.dataset.error=String(bad);}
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
  const warn=selected==='hurt'||selected==='angry';
  const shared=Boolean(confirmed?.shared_at);
  $('[data-md-help]').textContent=(shared?'今天这条目前已共享。选「只记给自己」即可撤回。':'不点分享，就只有你自己能看到。')+' 分享时，对方可以看到所选心情和填写的文字。'+(warn?' 主动分享这一状态时，每天最多发一条关怀提醒。':'');
  for(const action of ['save','share']) $('[data-md-action="'+action+'"]').disabled=writing||!ready||!selected;
  note.disabled=writing;
  $('[data-md-received]').innerHTML=confirmed?.reaction?'<p class="mood-help">'+icon('heart')+' 收到回应：'+esc(warm[confirmed.reaction]||'已收到暖心回应')+'</p>':'';
 }
 function showPartner(){
  const p=data.partner, target=$('[data-md-partner]');
  if(!p){target.innerHTML='<p class="mood-help">'+(focus?'这条分享已不可查看。':'还没有可以查看的心情分享。')+'</p>';return;}
  const actor=ctx.actors?.get?.(p.author_id)||'另一半';
  target.innerHTML='<div class="mood-partner"><div class="mood-partner-face">'+moodFace(p.mood)+'</div><div><p class="mood-subline"><strong>'+esc(actor)+'</strong> · '+dateText(p.mood_day)+'</p><p class="mood-partner-title">'+esc(rowLabel(p.mood))+'</p>'+(p.description?'<p class="mood-description">'+esc(p.description)+'</p>':'')+'</div></div>'
   +'<div class="mood-links">'+(!p.reaction?btn('暖心回应','data-md-action="warm" aria-controls="mood-reactions" aria-expanded="false"'):'<span class="mood-pill">已回应：'+esc(warm[p.reaction])+'</span>')
   +btn('发起沟通','data-md-action="care"')+btn('创建陪伴计划','data-md-action="plan"')+'</div>'
   +(!p.reaction?'<div class="mood-links mood-reactions" id="mood-reactions" hidden>'+Object.entries(warm).map(([k,v])=>btn(esc(v),'data-md-action="react" data-value="'+k+'"')).join('')+'</div>':'');
 }
 function showWeek(){
  const own=new Map(data.recent.map(r=>[r.mood_day,r]));
  $('[data-md-week]').innerHTML=nextDays(day).map(d=>{
   const item=own.get(d), dayNum=Number(d.slice(8,10));
   return '<div class="mood-week-day" aria-label="'+dateText(d)+(item?'，'+rowLabel(item.mood):'，未记录')+'">'+(item?moodFace(item.mood):'<span class="mood-empty-day" aria-hidden="true"></span>')+'<span>'+dayNum+'日</span></div>';
  }).join('');
 }
 function showHistory(){
  const host=$('[data-md-history]'), toggler=$('[data-md-action="history"]');
  host.hidden=!historyOpen;toggler.setAttribute('aria-expanded',String(historyOpen));
  if(!historyOpen)return;
  const items=new Map(data.history.map(item=>[item.mood_day,item]));
  const {offset,count}=monthLayout(month);
  const focusRecord=items.get(historyTarget);
  host.innerHTML='<div class="mood-line"><h3>历史日历</h3><span class="mood-pill">仅看我的记录</span></div><div class="mood-month">'+btn(icon('back'),'data-md-action="old" aria-label="上一个月"','mood-icon-btn')
   +'<strong>'+esc(month.slice(0,4))+'年'+Number(month.slice(5,7))+'月</strong>'+btn(icon('forward'),'data-md-action="new" aria-label="下一个月"'+(month>=day.slice(0,7)+'-01'?' disabled':''),'mood-icon-btn')
   +'</div><div class="mood-month-grid">'+Array.from('一二三四五六日').map(x=>'<span class="mood-week-name">'+x+'</span>').join('')+'<span aria-hidden="true"></span>'.repeat(offset)
   +Array.from({length:count},(_,i)=>{
    const d=month.slice(0,8)+String(i+1).padStart(2,'0'), r=items.get(d);
    return r?'<button type="button" class="mood-month-day" data-md-action="date" data-value="'+d+'" aria-label="'+dateText(d)+'，'+rowLabel(r.mood)+'" aria-pressed="'+(historyTarget===d)+'">'+moodFace(r.mood)+'<span>'+(i+1)+'</span></button>':'<span class="mood-month-day blank">'+(i+1)+'</span>';
   }).join('')+'</div>'
   +(focusRecord?'<article class="mood-history-record"><div class="mood-line"><strong>'+dateText(focusRecord.mood_day)+' · '+esc(rowLabel(focusRecord.mood))+'</strong><span class="mood-pill">'+(focusRecord.shared_at?'已分享':'仅自己可见')+'</span></div>'
    +(focusRecord.description?'<p class="mood-description">'+esc(focusRecord.description)+'</p>':'')
    +(focusRecord.reaction?'<p class="mood-help">收到回应：'+esc(warm[focusRecord.reaction])+'</p>':'')
    +(focusRecord.shared_at?btn('撤回分享','data-md-action="revoke" data-value="'+esc(focusRecord.id)+'"'):'')
    +'</article>':'<p class="mood-help">'+(items.size?'点有表情的一天查看详情。':'这个月还没有记录。')+'</p>');
  if(historyFocus){historyFocus=false;host.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
 }
 function refreshDisplay(){
  showDate();showControls(!writing);showWeek();showPartner();showHistory();
 }
 async function refresh({quiet=false,force=false}={}){
  const mark=++seq,targetMonth=month,loadFocus=focus;
  try{
   const result=await ctx.rpc('happiness_mood_get',{month_start:targetMonth,focus_mood:loadFocus});
   if(!alive()||mark!==seq)return;
   if(!result||!dateRE.test(result.day)||!Array.isArray(result.history)||!Array.isArray(result.recent))throw Error('Invalid response');
   const oldPartner=JSON.stringify(data.partner),oldHistory=JSON.stringify(data.history);
   data=result;day=result.day;ready=true;
   if(focus&&dateRE.test(result.focus_day||'')){
    // A response message can link to my older mood, not just today's partner card.
    focus=null;historyOpen=true;historyTarget=result.focus_day;
    const wanted=result.focus_day.slice(0,7)+'-01';
    historyFocus=true;
    if(month!==wanted){month=wanted;await refresh({quiet,force});return;}
   }
   if(!touched||force){
    confirmed=data.recent.find(r=>r.mood_day===day)||null;
    if(force||!touched){selected=confirmed?.mood||selected;message=confirmed?.description||'';note.value=message;}
   }else if(!confirmed){
    confirmed=data.recent.find(r=>r.mood_day===day)||null;
    if(!typed&&confirmed){message=confirmed.description||'';note.value=message;}
   }
   showDate();showControls();showWeek();
   if(force||!quiet||oldPartner!==JSON.stringify(result.partner))showPartner();
   if(force||!quiet||oldHistory!==JSON.stringify(result.history))showHistory();
   if(!quiet)say('');
  }catch(err){
   if(!alive()||mark!==seq)return;
   data.partner=null;showPartner();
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
    await ctx.rpc('happiness_mood_save',{mood_code:selected,mood_text:message,share_it:shared,expected_rev:confirmed?.rev??0});
    summary=shared?'已分享给对方。':'已保存，只有自己可以看到。';touched=false;typed=false;ctx.setDirty?.(false);
   }else if(action==='revoke'){
    await ctx.rpc('happiness_mood_revoke',{mood_id:value});if(confirmed?.id===value)confirmed=null;summary='已撤回分享。';
   }else{
    await ctx.rpc('happiness_mood_reply',{mood_id:data.partner?.id,reaction_code:value});summary='已送出暖心回应。';
   }
   if(!alive())return;
   await refresh({quiet:true,force:changesToday});
   if(!alive())return;say(summary);if(changesToday||action==='revoke'||action==='react')void ctx.refresh?.();
  }catch(error){
   if(!alive())return;
   const conflict=error?.code==='40001'||error?.status===409;
   if(conflict){touched=true;confirmed=null;await refresh({quiet:true});}
   else if(action==='react'){await refresh({quiet:true});}
   if(alive())say(conflict?'另一台设备有新修改。已更新版本，你的输入仍保留，请确认后再保存。':'操作未完成，请刷新后重试。',true);
  }finally{if(alive()){writing=false;showControls();}}
 }
 function click(event){
  const b=event.target.closest?.('[data-md-action]');
  if(!b||!root.contains(b)||b.disabled||!alive())return;
  const action=b.dataset.mdAction,value=b.dataset.value;
  if(action==='pick'&&!writing){if(selected!==value){selected=value;touched=true;ctx.setDirty?.(true);showControls(true);}return;}
  if(action==='history'){historyOpen=!historyOpen;historyFocus=historyOpen;showHistory();if(historyOpen)void refresh();return;}
  if(action==='refresh'){focus=null;void refresh();return;}
  if(action==='old'||action==='new'){
   if(!historyOpen||writing)return;month=offsetMonth(month,action==='old'?-1:1);historyTarget='';
   data.history=[];showHistory();void refresh();return;
  }
  if(action==='date'){historyTarget=value;showHistory();$('[data-value="'+value+'"]')?.focus();return;}
  if(action==='warm'){
   const host=$('#mood-reactions');if(host){host.hidden=!host.hidden;b.setAttribute('aria-expanded',String(!host.hidden));if(!host.hidden)host.querySelector('button')?.focus();}
   return;
  }
  if(action==='care'||action==='plan'){if(!writing)ctx.go(action==='care'?'care':'activity',{quick:true});return;}
  if(['save','share','revoke','react'].includes(action))void run(action,value);
 }
 function input(){touched=true;typed=true;message=note.value;ctx.setDirty?.(true);}
 function interval(){if(!writing&&document.visibilityState==='visible')void refresh({quiet:true});}
 root.addEventListener('click',click);note.addEventListener('input',input);
 const timer=setInterval(interval,20000);
 document.addEventListener('visibilitychange',interval);
 function cleanup(){
  if(!live)return;live=false;clearInterval(timer);
  document.removeEventListener('visibilitychange',interval);
  root.removeEventListener('click',click);note.removeEventListener('input',input);
 }
 ctx.signal?.addEventListener('abort',cleanup,{once:true});
 refreshDisplay();void refresh();return cleanup;
}
