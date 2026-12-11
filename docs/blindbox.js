import {catalog,categories,pickIdea} from './blindbox-catalog.js?v=20261211-interactions2';

const byId=new Map(catalog.map(c=>[c.id,c]));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayLocal=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const icon=(d)=>'<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const glyph={
 lock:icon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
 bookmark:icon('<path d="M6 4h12v16l-6-4-6 4z"/>'),
 plus:icon('<path d="M12 5v14M5 12h14"/>'),
 shuffle:icon('<path d="M3 6c7 0 11 12 17 12m-3-3 3 3-3 3M3 18c7 0 11-12 17-12m-3-3 3 3-3 3"/>'),
 clock:icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
};
export const giftArt='<svg class="box-art" viewBox="0 0 132 102" aria-hidden="true"><ellipse cx="66" cy="91" rx="43" ry="8" fill="#e7a83948"/><g class="box-body"><rect x="32" y="49" width="69" height="38" rx="8" fill="#ffbe4d" stroke="#95551e" stroke-width="1.7"/><path d="M61 50h11v37H61z" fill="#ff8c55"/></g><g class="box-lid"><rect x="27" y="36" width="78" height="15" rx="6" fill="#ffd373" stroke="#95551e" stroke-width="1.7"/><path d="M61 37h11v13H61z" fill="#ff8c55"/><path d="M67 36c-21 1-29-15-18-15 9 0 18 11 18 15Zm0 0c21 1 29-15 18-15-9 0-18 11-18 15Z" fill="#ff9169" stroke="#95551e" stroke-width="1.7"/></g><g class="box-spark" fill="none" stroke="#af6a11" stroke-width="2.4" stroke-linecap="round"><path d="M15 43v11m-5-5h10m95-27v11m-5-5h10m-3 34v11m-5-5h10"/><circle cx="23" cy="73" r="2.5" fill="#e48248" stroke="none"/><circle cx="104" cy="13" r="2.5" fill="#e48248" stroke="none"/></g></svg>';

const selects=(label,name,entries,value)=>'<label>'+label+'<select name="'+name+'">'+entries.map(([id,caption])=>'<option value="'+esc(id)+'"'+(value===id?' selected':'')+'>'+esc(caption)+'</option>').join('')+'</select></label>';
const cost=c=>c.max===0?'零成本':c.min===c.max?'参考 ¥'+c.max:'参考 ¥'+c.min+'–'+c.max;
export function durationLabel(m){
 if(m>=1440)return '约 '+Math.round(m/1440*10)/10+' 天';
 if(m>=60)return '约 '+Math.round(m/60*10)/10+' 小时';
 return '约 '+m+' 分钟';
}
function localStamp(v){
 const d=new Date(v); if(!Number.isFinite(+d))return '';
 return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(d);
}

export function mount(root,ctx){
 const {signal,rpc}=ctx;
 let closed=false, loaded=false, busy='', tab='draw', anim=false, timer;
 let result=null, retry=null, adoptForm=false, message='', previous=null, favorites=[], history=[], first=true;
 let filters={category:'',budget:'',duration:'',scene:''};
 const alive=()=>!closed&&!signal?.aborted;
 const updateState=async ()=>{
   const state=await rpc('happiness_box_state',{});
   if(!alive())return;
   history=Array.isArray(state?.history)?state.history:[];
   favorites=Array.isArray(state?.favorites)?state.favorites:[];
   if(first){previous=history[0]?.idea_id||null;first=false;}
   loaded=true;
 };
 function drawMarkup(){
   const c=result?.idea, keep=c&&favorites.includes(c.id);
   const split=c?.guide.split('；')||[], summary=split.length>1?split.shift():(c?.scene==='family'?'一家人一起做的小活动。':'为两个人留一段相处时间。');
   const cats=[['','全部'],...Object.entries(categories)].map(([k,v])=>'<button type="button" class="box-chip" data-category="'+k+'" aria-pressed="'+(k===filters.category)+'"'+(busy?' disabled':'')+'>'+esc(v)+'</button>').join('');
   const filtersMarkup=selects('预算上限','budget',[['','不限'],['0','零成本'],['100','¥100 以内'],['500','¥500 以内'],['2000','¥2,000 以内']],filters.budget)
     +selects('可用时间','duration',[['','不限'],['30','30 分钟内'],['60','1 小时内'],['180','3 小时内'],['720','半天／当天'],['2880','两天内']],filters.duration)
     +selects('适合场景','scene',[['','不限'],['couple','夫妻独处'],['family','亲子出行']],filters.scene);
   const drawBtn='<button type="button" class="box-main" data-op="draw"'+((!loaded||busy)?' disabled':'')+'>'+glyph.shuffle+(c?'再抽一次':'开启盲盒')+'</button>';
   let card=c?'<section class="box-surface box-result card"><div class="box-row"><small>刚刚抽到 · '+esc(categories[c.category])+'</small><button type="button" class="box-secondary" data-favorite="'+esc(c.id)+'" aria-pressed="'+Boolean(keep)+'"'+(busy?' disabled':'')+'>'+glyph.bookmark+(keep?'已收藏':'收藏')+'</button></div><h3>'+esc(c.title)+'</h3><p>'+esc(summary)+'</p><div class="box-pills"><span>'+esc(cost(c))+'</span><span>'+esc(durationLabel(c.minutes))+'</span></div><p><strong>怎么做：</strong>'+esc(split.join('；'))+'</p>'+
     (result.adopted?'<p class="box-done">已加入'+(result.exists===false?'过计划，原计划已移除。':result.secret===true?'仅自己可见的计划。':'幸福计划。')+'</p>':adoptForm?
       '<form data-box-plan class="box-plan"><label>计划日期<input name="date" type="date" required value="'+esc(dayLocal())+'"></label><label>谁可以看到<select name="visibility"><option value="shared">夫妻共享</option><option value="private"'+(c.category==='surprise'?' selected':'')+'>秘密惊喜，仅自己可见</option></select></label><div class="box-action-row"><button type="button" class="box-secondary" data-op="cancel"'+(busy?' disabled':'')+'>返回</button><button type="submit" class="box-main"'+(busy?' disabled':'')+'>'+glyph.plus+'确认加入</button></div></form>':
       '<div class="box-action-row">'+drawBtn+'<button type="button" class="box-secondary" data-op="adopt"'+(busy?' disabled':'')+'>'+glyph.plus+'加入计划</button></div>')+
       (result.adopted?'<div class="box-action-row">'+drawBtn+'</div>':'')+'</section>':
       '<section class="box-surface box-empty"><p>点开礼盒，抽一件今天可以一起做的小事。</p>'+drawBtn+'</section>';
   return '<section class="box-surface"><div class="box-row"><h3>想抽哪一类？</h3><button type="button" class="box-secondary" data-op="reset"'+(busy?' disabled':'')+'>清空筛选</button></div><div class="box-chips">'+cats+'</div><div class="box-filters">'+filtersMarkup+'</div></section>'+card;
 }
 function libraryMarkup(){
   const items=tab==='history'?history.map(h=>{
     const c=byId.get(h.idea_id);
     return '<li><div><strong>'+esc(c?.title||h.title)+'</strong><small>'+esc(localStamp(h.drawn_at))+' · '+(h.adopted_plan_id?'已采用':'尚未采用')+'</small></div>'+
       (c?'<button type="button" class="box-secondary" data-history="'+esc(h.id)+'">查看</button>':'')+'</li>';
   }):favorites.map(id=>{
     const c=byId.get(id);if(!c)return '';
     return '<li><div><strong>'+esc(c.title)+'</strong><small>'+esc(categories[c.category])+' · '+esc(cost(c))+'</small></div><button type="button" class="box-secondary" data-favorite="'+esc(id)+'"'+(busy?' disabled':'')+'>取消收藏</button><button type="button" class="box-secondary" data-fav-idea="'+esc(id)+'"'+(busy?' disabled':'')+'>使用</button></li>';
   });
   return '<section class="box-surface"><h3>'+(tab==='history'?'最近 40 次抽取':'我的收藏')+'</h3><ul class="box-ledger">'+(items.join('')||'<li>这里暂时没有记录。</li>')+'</ul></section>';
 }
 function render(focusSelector){
   if(!alive())return;
   root.innerHTML='<article class="box-page"><header class="box-hero'+(anim?' box-opening':'')+'"><div><small>A LITTLE SURPRISE</small><h2>幸福盲盒</h2><p>拆开一个小点子，把喜欢的留在计划里。</p></div>'+giftArt+'</header><div class="box-nav" aria-label="幸福盲盒分区">'+[['draw','抽取'],['history','历史'],['favorites','收藏']].map(([k,t])=>'<button type="button" data-box-tab="'+k+'" aria-pressed="'+(tab===k)+'"'+(busy?' disabled':'')+'>'+t+'</button>').join('')+'</div><div class="box-live" role="status" aria-live="polite">'+esc(message)+'</div>'+
     (tab==='draw'?drawMarkup():libraryMarkup())+'<p class="box-foot">参考预算不是实时商家价格，也不会自动记账。抽取、历史和收藏只对自己可见。</p></article>';
   if(focusSelector)root.querySelector(focusSelector)?.focus({preventScroll:true});
 }
 async function saveDraw(idea,token){
   const id=await rpc('happiness_box_draw',{draw_id:token,card_id:idea.id,card_title:idea.title,card_guide:idea.guide,estimate:idea.max*100});
   if(typeof id!=='string')throw new Error('抽取没有保存成功。');
   if(alive()){
     result={idea,id};previous=idea.id;retry=null;
     history=[{id,idea_id:idea.id,title:idea.title,drawn_at:new Date().toISOString(),adopted_plan_id:null},...history.filter(h=>h.id!==id)].slice(0,40);
   }
 }
 async function startDraw(favorite){
   if(busy||!loaded)return;
   const signature=JSON.stringify(filters);
   const selection=favorite?{idea:favorite,total:1}:retry?.signature===signature?retry:pickIdea(filters,previous);
   if(!selection.idea){message='没有符合的点子。可以提高预算、放宽时长，或切换到「全部」。';render('[data-op=draw]');return;}
   const {idea,total}=selection;
   const token=!favorite&&selection.token?selection.token:crypto.randomUUID();
   const animation=!favorite&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
   retry=favorite?null:{idea,total,token,signature};
   busy='draw';tab='draw';adoptForm=false;anim=animation;message=animation?'正在拆开礼盒…':'正在抽取…';
   const wait=new Promise(resolve=>{if(animation)timer=setTimeout(resolve,1150);else resolve();});
   render();
   try{
     await Promise.all([saveDraw(idea,token),wait]);
     if(alive())message=favorite?'已打开收藏的点子。':total===1?'当前筛选只有这一条符合。':'抽到了一个新点子。';
   }catch{if(alive())message='暂时保存不了这次抽取。再试一次会重用同一次抽取。';}
   finally{if(alive()){busy='';anim=false;render('[data-op=draw]');}}
 }
 async function click(ev){
   const b=ev.target.closest('button');if(!b||!root.contains(b)||busy)return;
   if(b.dataset.boxTab){tab=b.dataset.boxTab;message='';render('[data-box-tab="'+tab+'"]');return;}
   if(Object.hasOwn(b.dataset,'category')){const category=b.dataset.category;filters.category=category;retry=null;message='';render('[data-category="'+category+'"]');return;}
   if(b.dataset.history){
     const entry=history.find(h=>h.id===b.dataset.history),idea=entry&&byId.get(entry.idea_id);
     if(idea){tab='draw';result={idea,id:entry.id,adopted:Boolean(entry.adopted_plan_id)};adoptForm=false;message='';render('[data-op=draw]');}return;
   }
   if(b.dataset.favIdea){await startDraw(byId.get(b.dataset.favIdea));return;}
   if(b.dataset.favorite){
     const id=b.dataset.favorite, keep=!favorites.includes(id);if(!byId.has(id))return;
     busy='favorite';render();
     try{await rpc('happiness_box_favorite',{card_id:id,keep});if(alive()){favorites=keep?[id,...favorites]:favorites.filter(x=>x!==id);message=keep?'已收藏。':'已取消收藏。';}}
     catch{if(alive())message='收藏暂未更新，请再试一次。';}
     finally{if(alive()){busy='';render('[data-favorite="'+id+'"]');}}return;
   }
   switch(b.dataset.op){
     case 'draw':await startDraw();break;
     case 'retry':await load();break;
     case 'cancel':adoptForm=false;message='';render('[data-op=adopt]');break;
     case 'adopt':adoptForm=true;message='';render('input[name=date]');break;
     case 'reset':filters={category:'',budget:'',duration:'',scene:''};retry=null;message='已清空筛选。';render('[data-op=reset]');break;
   }
 }
 function change(ev){
   if(ev.target.matches('.box-filters select')){const field=ev.target.name, value=ev.target.value;if(Object.hasOwn(filters,field)){filters[field]=value;retry=null;}}
 }
 async function submit(ev){
   if(!ev.target.matches('[data-box-plan]'))return;ev.preventDefault();
   if(!result||busy||result.adopted)return;
   const f=new FormData(ev.target),date=f.get('date'),secret=f.get('visibility')==='private';
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){message='请先选择日期。';render('input[name=date]');return;}
   const button=ev.target.querySelector('[type=submit]');button.disabled=true;busy='adopt';
   try{
     const adopted=await rpc('happiness_box_adopt',{draw_id:result.id,planned_date:date,secret});
     if(typeof adopted?.id!=='string')throw new Error();
     if(!alive())return;
     result={...result,adopted:true,secret:adopted.private,exists:adopted.exists};adoptForm=false;
     history=history.map(h=>h.id===result.id?{...h,adopted_plan_id:adopted.id}:h);
     message=adopted.exists===false?'之前保存的计划已移除。没有重新创建。':'计划已保存，没有登记支出。';
     try{await ctx.refresh?.();}catch{}
   }catch{if(alive()){message='未能确认保存结果，请再试一次。重复请求不会生成第二个计划。'; button.disabled=false;root.querySelector('.box-live').textContent=message;}}
   finally{if(alive()){busy='';if(result?.adopted)render('[data-op=draw]');}}
 }
 async function load(){
   if(busy)return;
   busy='load';message='正在读取抽取记录…';render();
   try{await updateState();if(alive())message='';}
   catch{if(alive())message='暂时无法读取盲盒记录。';}
   finally{if(alive()){busy='';render();if(!loaded)root.querySelector('.box-live')?.insertAdjacentHTML('beforeend',' <button type="button" class="box-secondary" data-op="retry">重试</button>');}}
 }
 root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('submit',submit);void load();
 return ()=>{closed=true; clearTimeout(timer);root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('submit',submit);};
}
