const escapeText=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const at=s=>new Date(s+'T12:00:00Z'), iso=d=>d.toISOString().slice(0,10), dayDiff=(a,b)=>Math.round((at(a)-at(b))/86400000);
const plus=(d,n)=>iso(new Date(+at(d)+n*86400000));
const dateText=x=>x?String(Number(x.slice(5,7)))+'月'+Number(x.slice(8))+'日':'';
const icon=(paths)=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
const bell=icon('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>');
const drop=icon('<path d="M12 2.5C10 6 5.5 10.5 5.5 14.4a6.5 6.5 0 0 0 13 0C18.5 10.5 14 6 12 2.5Z"/>');
const check=icon('<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>');
export async function mount(host,ctx){
 const alive=()=>!ctx.signal.aborted, e=escapeText;
 let data=null,selected='',busy=false,previewDay=7,timer,debounce=0;
 host.innerHTML='<section class="pc-shell"><div class="pc-view"></div><div class="pc-toast" role="status" hidden></div><dialog class="pc-dialog" aria-labelledby="pc-dialog-title"><div class="pc-line"><h2 id="pc-dialog-title"></h2><button class="pc-mini" data-pc="close" aria-label="关闭">×</button></div><div class="pc-dialog-body"></div></dialog></section>';
 const q=s=>host.querySelector(s), view=q('.pc-view'), modal=q('dialog'), body=q('.pc-dialog-body');
 const inRow=day=>data.rows.find(r=>r.start_day<=day&&day<=(r.end_day||data.today));
 const button=(action,label,extra='')=>'<button type="button" data-pc="'+action+'" '+extra+'>'+label+'</button>';
 function showToast(msg){
  const el=q('.pc-toast');el.hidden=false;el.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>{el.hidden=true},3200);
 }
 function show(title,markup){q('#pc-dialog-title').textContent=title;body.innerHTML=markup;if(!modal.open)modal.showModal();}
 function render(focus=null){
  if(!data||!alive())return;
  const latest=data.rows.at(-1), f=data.forecast, row=inRow(selected), month=selected.slice(0,7);
  const [y,m]=month.split('-').map(Number), count=new Date(Date.UTC(y,m,0,12)).getUTCDate();
  const est=day=>f&&f.lo<=day&&day<=f.hi;
  let grid='<span></span>'.repeat((at(month+'-01').getUTCDay()+6)%7);
  for(let i=1;i<=count;i++){
   const d=month+'-'+String(i).padStart(2,'0'),state=inRow(d)?'actual':est(d)?'estimate':'';
   grid+=button('date',i,'data-date="'+d+'" class="pc-day '+state+'" aria-pressed="'+String(d===selected)+'" '+(d===data.today?'aria-current="date" ':'')+'aria-label="'+dateText(d)+(state==='actual'?'，实际经期':state==='estimate'?'，预计开始范围':'')+'"');
  }
  const cardText=row?(row.end_day?dateText(row.start_day)+'开始 · '+dateText(row.end_day)+'结束 · '+(dayDiff(row.end_day,row.start_day)+1)+'天':dateText(row.start_day)+'开始，尚未记录结束'):est(selected)?'预计开始范围，仅供准备参考。':!f?'近期记录不足、间隔波动较大或本次尚未结束时，不显示预估。':'当天没有经期记录。';
  const wasOpen=q('.pc-history')?.open;
  const hist=[...data.rows].reverse().map(r=>'<div class="pc-line pc-history-row"><span>'+e(r.start_day)+' 至 '+(r.end_day?e(r.end_day):'进行中')+'</span>'+button('edit','更正','class="pc-link" data-id="'+e(r.id)+'"')+'</div>').join('')||'<p>还没有记录。</p>';
  const days=f?Array.from({length:7},(_,i)=>{
   const n=7-i,d=plus(f.anchor,-n);
   return button('notice-day',n+' 天<small>'+e(d.slice(5).replace('-','/'))+'</small>','data-day="'+n+'" class="pc-notice-day" aria-pressed="'+(n===previewDay)+'" aria-label="提前 '+n+' 天，'+dateText(d)+'"');
  }).join(''):'';
  view.innerHTML='<header class="pc-hero"><span class="pc-tag">记录仅自己可见</span>'+button('notice',''+bell,'class="pc-mini pc-hero-bell" aria-label="查看双方通知样式"')+'<h2>经期日历</h2><p>记下开始和结束，也提前留一点准备时间。</p></header>'
   +'<div class="pc-box pc-line pc-status"><div><small>'+(latest&&!latest.end_day?'本次 · 进行中':'最近一次')+'</small><strong>'+(latest?dateText(latest.start_day)+(latest.end_day?'–'+dateText(latest.end_day):' 开始'):'暂无记录')+'</strong></div><div><small>预计下次开始</small><strong>'+(f?dateText(f.lo)+'–'+dateText(f.hi):'暂不显示')+'</strong></div></div>'
   +'<section class="pc-box" aria-label="经期月历"><div class="pc-line pc-month"><strong>'+y+' 年 '+m+' 月</strong><div>'+button('today','今天','class="pc-link"')+button('prev','‹','class="pc-mini" aria-label="上个月"')+button('next','›','class="pc-mini" aria-label="下个月"')+'</div></div><div class="pc-grid pc-week" aria-hidden="true">'+['一','二','三','四','五','六','日'].map(d=>'<span>'+d+'</span>').join('')+'</div><div class="pc-grid">'+grid+'</div><div class="pc-legend"><span><i></i>实际记录</span><span><i></i>预计开始范围</span></div></section>'
   +'<section class="pc-box pc-schedule"><div class="pc-line"><strong>经期前 · 每天提醒</strong><span class="pc-tag">'+(data.shared?'默认发给双方':'目前仅提醒自己')+'</span></div>'+(f?'<div class="pc-seven">'+days+'</div><p>'+dateText(plus(f.anchor,-previewDay))+' · 提前 '+previewDay+' 天 · 上午 9:00（北京时间）</p>':'<p>'+(latest&&!latest.end_day?'已记录开始，本轮剩余提醒停止。':'有可用预估后才发送倒计时。')+'</p>')+'<div class="pc-line">'+button('notice','看通知样式','class="pc-link"')+button('prefs',data.shared?'提醒与隐私':'启用双方提醒','class="pc-link"')+'</div></section>'
   +'<div class="pc-box pc-line"><div><strong>'+dateText(selected)+(selected===data.today?' · 今天':'')+'</strong><p>'+cardText+'</p></div>'+(row?button('edit','更正','class="pc-link" data-id="'+e(row.id)+'"'):selected<=data.today?button('record','记这天','class="pc-link"'):'')+'</div>'
   +'<details class="pc-box pc-history" '+(wasOpen?'open':'')+'><summary>历史记录</summary>'+hist+'</details><div class="pc-actions">'+button('history','历史记录','class="pc-secondary"')+button('record','记录','class="pc-primary" '+(selected>data.today?'disabled':''))+'</div>';
  if(focus)q(focus)?.focus({preventScroll:true});
 }
 async function load(){
  try{const next=await ctx.rpc('happiness_period_get');if(!alive())return;data=next;selected||=data.today;render();}
  catch{if(!alive())return;if(!data)view.innerHTML='<div class="pc-box"><p>无法加载经期日历，请检查网络后重试。</p>'+button('reload','重试','class="pc-primary"')+'</div>';}
 }
 function error(message){const el=q('.pc-error');if(el){el.textContent=message;return;}showToast(message);}
 async function save(action,input,then){
  if(busy)return;busy=true;
  const current=[...body.querySelectorAll('button,input')];current.forEach(b=>b.disabled=true);
  try{const updated=await ctx.rpc('happiness_period_change',{action,input});if(!alive())return;
   data=updated;modal.close();render();then?.();
  }catch(err){if(alive())error(/日期|重叠|先记录|家庭成员/.test(err?.message||'')?err.message:'没能保存，请检查网络后重试。');}
  finally{busy=false;current.forEach(b=>b.disabled=false);}
 }
 function quick(){
  if(selected>data.today)return;
  show('记录经期','<span class="pc-tag pc-selected">'+e(selected)+' · '+dateText(selected)+'</span><div class="pc-choice">'+button('start',drop+'<strong>经期开始</strong><small>点一下，直接记录这一天</small>','class="pc-tile"')+button('end',check+'<strong>经期结束</strong><small>点一下，直接记录这一天</small>','class="pc-tile pc-end"')+'</div><p class="pc-error" role="status">日期已选好，点击即记录。</p>');
 }
 function showNotice(other=false){
  const text=other?'这几天可以多关心一下对方。':'距离预估提醒基准还有 '+previewDay+' 天。';
  show('双方通知预览','<div class="pc-tabs">'+button('sample-self','本人收到','aria-pressed="'+!other+'"')+button('sample-partner','另一半收到','aria-pressed="'+other+'"')+'</div><div class="pc-box pc-message"><small>手机推送 · 我们的幸福计划</small><strong>经期提醒</strong><p>'+text+'</p></div><p>选择详细推送后，可在手机通知中显示上述标题和正文。是否在锁屏展示取决于手机通知设置。对方不会收到经期日期、备注或历史。</p>');
 }
 function preferences(){
  show('提醒与隐私','<p>有可用的预计经期后，提前 7 到 1 天每天发一次。原始记录只对你可见。你可以随时撤回共享，已送达的通知不能撤回。</p><form data-pc-form="prefs"><label><input name="share" type="checkbox" '+(data.shared?'checked':'')+'> 允许另一半收到经期关怀提醒</label><label><input name="details" type="checkbox" '+(data.details?'checked':'')+'> 允许手机推送显示经期标题和详细文案</label><p>详情中，本人会看到倒计时，另一半仅看到关怀提示。若同时开启，双方手机都可能在锁屏显示这些内容（取决于各自设备设置）。</p><p class="pc-error" role="status"></p><button class="pc-primary">确认</button></form>');
 }
 function edit(id){
  const r=data.rows.find(x=>x.id===id);if(!r)return;
  show('更正经期','<form data-pc-form="edit" data-id="'+e(id)+'"><label>开始日期<input type="date" name="start" value="'+e(r.start_day)+'" required max="'+e(data.today)+'"></label><label>结束日期（可留空）<input type="date" name="end" value="'+e(r.end_day||'')+'" max="'+e(data.today)+'"></label><p class="pc-error" role="status"></p><button class="pc-primary">保存更正</button></form>');
 }
 host.addEventListener('submit',ev=>{
  const f=ev.target;if(!f.dataset.pcForm)return;ev.preventDefault();ev.stopPropagation();if(busy)return;const v=new FormData(f);
  if(f.dataset.pcForm==='prefs')void save('prefs',{share:v.has('share'),details:v.has('details')},()=>showToast('提醒设置已保存'));
  if(f.dataset.pcForm==='edit')void save('edit',{id:f.dataset.id,day:v.get('start'),end:v.get('end')},()=>showToast('已更正经期记录'));
 },{signal:ctx.signal});
 host.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-pc]');if(!b||!host.contains(b))return;const a=b.dataset.pc;
  if(a==='reload'){void load();return;}
  if(!data||busy)return;
  if(a==='close'){modal.close();return;}
  if(a==='date'){selected=b.dataset.date;render('[data-date="'+selected+'"]');}
  if(a==='today'){selected=data.today;render('[data-pc="today"]');}
  if(a==='prev'||a==='next'){const [y,m]=selected.slice(0,7).split('-').map(Number);selected=iso(new Date(Date.UTC(y,m-1+(a==='prev'?-1:1),1,12)));render('[data-pc="'+a+'"]');}
  if(a==='notice-day'){previewDay=Number(b.dataset.day);render('[data-day="'+previewDay+'"]');}
  if(['notice','sample-self','sample-partner'].includes(a))showNotice(a==='sample-partner');
  if(a==='prefs'){if(data.shared||data.details)preferences();else show('启用双方提醒','<p>记录人收到经期倒计时；另一半收到「这几天可以多关心一下对方」，不会看到日期或历史。确认后，双方手机可能在锁屏看到「经期提醒」标题和各自的正文。之后自动发，不用每次设置。</p><p class="pc-error" role="status"></p>'+button('confirm-share','确认双方详细提醒','class="pc-primary"')+button('prefs-custom','单独调整','class="pc-link"'));}
  if(a==='prefs-custom')preferences();
  if(a==='confirm-share')void save('prefs',{share:true,details:true},()=>showToast('双方详细提醒已开启'));
  if(a==='history'){const x=q('.pc-history');x.open=true;x.querySelector('summary').focus({preventScroll:true});x.scrollIntoView({block:'center'});}
  if(a==='record')quick();
  if(a==='edit')edit(b.dataset.id);
  if(a==='start'||a==='end'){
   const day=selected;
   if(a==='start'&&inRow(day)){error('这一天已在经期记录里，请用「更正」。');return;}
   if(a==='end'&&!data.rows.some(r=>!r.end_day&&r.start_day<=day)){error('请先记录这次经期的开始日期。');return;}
   void save(a,{day},()=>showToast('已记录：'+dateText(day)+' '+(a==='start'?'经期开始':'经期结束')));
  }
 },{signal:ctx.signal});
 modal.addEventListener('cancel',ev=>{if(busy)ev.preventDefault();},{signal:ctx.signal});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!modal.open&&!busy&&Date.now()-debounce>2000){debounce=Date.now();void load();}},{signal:ctx.signal});
 view.innerHTML='<p>正在读取自己的经期记录…</p>';await load();
 return ()=>clearTimeout(timer);
}

