import * as api from './api.js';
import {tasks, themes, kinds, yearId, monthId, yearDefault, monthDefault, toCents, metrics, fmt, today, pad, isDate, nextAnniversary, isLegacy, reminderItems, backupRows, photoTypeFromBytes,photoTypes} from './model.js';
const $=id=>document.getElementById(id);
const reminderLaunch=new URLSearchParams(location.search).get('view')==='reminders';
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const levels=[
 ['日常不愉快','当天','先倾听，分担家务，明确要解决的问题。对方愿意的话，准备 0–100 元小惊喜。'],
 ['明显委屈','当天沟通，7 天内跟进','主动协调，约定谁负责和何时复盘；对方愿意的话安排 100–500 元约会或周边出游。'],
 ['严重或反复矛盾','当天介入，14 天内跟进','调整带娃分工、明确家庭边界；对方愿意的话安排 500–2000 元短途度假。']
];
const types={activity:['日常小惊喜','夫妻约会','周末出游','短途旅行','节日纪念日','独立休息时间'],expense:['旅行','约会及出游','小惊喜','节日纪念日','临时关怀'],anniversary:['生日','结婚纪念日','其他纪念日']};
const conf={
 event:{title:'委屈与沟通',heading:'新增沟通记录',fields:[['record_date','发生日期','date',1],['level','情况','select',1,levels.map(x=>x[0])],['follow','跟进日期','date'],['issue','发生什么／对方的感受','textarea',1],['solution','具体解决措施','textarea',1],['care','陪伴安排（可选）','textarea'],['result','沟通结果与后续跟进','textarea']]},
 activity:{title:'约会、出游与惊喜',heading:'添加活动',fields:[['record_date','计划日期','date',1],['type','活动类型','select',1,types.activity],['amount','预计费用（元）','money',1],['plan','具体安排','textarea',1],['private','仅自己可见','checkbox']]},
 expense:{title:'幸福基金明细',heading:'登记支出',fields:[['record_date','消费日期','date',1],['type','支出类型','select',1,types.expense],['amount','实际金额（元）','money',1],['note','备注','textarea']]},
 wish:{title:'共同心愿',heading:'添加心愿',fields:[['title','心愿','text',1],['note','补充说明','textarea']]},
 anniversary:{title:'生日与纪念日',heading:'添加纪念日',fields:[['title','名称','text',1],['type','类型','select',1,types.anniversary],['date','原始日期（每年重复）','date',1],['note','备注','textarea']]},
 photo:{title:'幸福相册',heading:'添加照片',fields:[['record_date','拍摄日期','date',1],['title','照片说明','text',1],['photo','照片（最多 5 MB）','file',1]]}
};
let rows=[],family=null,actors=new Map(),quickKind='',view='home',year=new Date().getFullYear(),month=new Date().getMonth()+1,epoch=0;
let readSequence=0, setupLink=null;
const arrivingHash=location.hash;
if(arrivingHash&&/(?:^#|&)(?:access_token|refresh_token|error|error_code|type)=/.test(arrivingHash))history.replaceState(null,'',location.pathname+location.search);
let busy=false,dirty=false,lastRead=0,editSnapshot=null,rendered=new Map(),urls=new Set();
const familyRows=(y=year)=>rows.filter(r=>r.plan_year===y);
const find=id=>rows.find(r=>r.id===id);
const span=(x,name='span')=>'<'+name+'>'+e(x)+'</'+name+'>';
function status(msg,bad=false){for(const id of ['status','feature-status']){$(id).textContent=msg;$(id).dataset.error=String(bad);}}
function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
function clear(){
  epoch++;family=null;rows=[];actors.clear();quickKind='';busy=false;dirty=false;editSnapshot=null;rendered.clear();lastRead=0;revoke();
  $('app').hidden=true;$('landing').hidden=false;$('login').hidden=!api.configured;$('content').replaceChildren();$('home-overview').replaceChildren();$('feature-area').hidden=true;$('unbound-logout').hidden=!api.getUser();$('profile').hidden=true;$('profile').textContent='';$('profile-panel').hidden=true;$('push-panel').hidden=true;$('profile-name').textContent='家庭成员';
  setupLink=null;$('initial-password').hidden=true;$('initial-password').reset();$('initial-email').textContent='';
  $('account-panel').hidden=true;$('change-password').reset();
  $('login').reset();$('family').textContent='';$('sync').textContent='';view='home';
}
function showSync(){ $('sync').textContent=lastRead?'上次同步 '+new Date(lastRead).toLocaleTimeString('zh-CN'):'尚未同步';}
async function sync({force=false,quiet=false}={}){
  const stamp=epoch, f=family?.id;
  if(!f||busy)return;
  const ticket=++readSequence;
  try{
    const remote=await api.list(f);
    if(stamp!==epoch||busy||ticket!==readSequence)return;
    const changed=JSON.stringify(rows.map(r=>[r.id,r.rev]))!==JSON.stringify(remote.map(r=>[r.id,r.rev]));
    rows=remote;lastRead=Date.now();showSync();
    if(force||(changed&&!dirty&&!editSnapshot))render();
    if(force||(!quiet&&changed))status(dirty?'已检查云端变化。保存时会检查编辑冲突。':'已同步。');
  }catch(err){if(stamp===epoch&&ticket===readSequence)status(err.message,true);}
}
async function enter(){
  const stamp=epoch;
  const f=await api.household();
  if(stamp!==epoch)return;
  if(!f){$('unbound-logout').hidden=false;$('login').hidden=true;status('这个账号尚未绑定家庭。请由管理员绑定后重新登录。',true);return;}
  const names=await api.actorLabels().catch(()=>[]);
  if(stamp!==epoch)return;
  actors=new Map(names.map(r=>[r.user_id,r.nickname]));
  const nickname=actors.get(api.getUser()?.id)||'家庭成员';
  family=f;if(reminderLaunch)view='reminders';$('profile-name').textContent=nickname;$('profile').textContent=nickname;
  $('profile').setAttribute('aria-label','当前登录：'+nickname+'，打开我的');$('profile').hidden=false;
  $('family').textContent=f.label;$('landing').hidden=true;$('app').hidden=false;
  render();await sync({force:true});
  if(reminderLaunch&&view==='reminders'&&stamp===epoch)$('feature-area').scrollIntoView({block:'start'});
}
function attribution(r){
  if(!r?.id)return '';
  const author=actors.get(r.author_id)||'家庭成员';
  const editor=r.last_editor_id?(actors.get(r.last_editor_id)||'家庭成员'):'未记录';
  return '<p class="attribution"><span>创建：'+e(author)+'</span><span>最近编辑：'+e(editor)+'</span>'+(isLegacy(r)?'<span class="tag">旧版导入</span>':'')+'</p>';
}
function stats(){
  const s=metrics(rows,year,month), m=find(monthId(year,month))||monthDefault(month);
  return '<div class="metrics">'+[['年度基金',fmt(s.budget)],['年度已支出',fmt(s.spent)],['年度余额',fmt(s.left)],['本月预算／实付',fmt(m.amount_cents)+' / '+fmt(s.monthSpent)]].map(([k,v])=>'<div class="metric"><small>'+e(k)+'</small><strong>'+e(v)+'</strong></div>').join('')+'</div>';
}
const section=(title,body,cls='')=>'<section class="surface '+cls+'"><h2>'+e(title)+'</h2>'+body+'</section>';
const byDate=(a,b)=>(a.record_date||a.data?.date||'').localeCompare(b.record_date||b.data?.date||'');
const empty='<p class="muted">还没有记录。</p>';
const features=[
 ['annual','年度计划','▦','年度安排与预算'],
 ['plan','月度打卡','✓','本月计划与陪伴'],
 ['care','沟通与关怀','♡','记录和跟进'],
 ['activity','出游与惊喜','↗','约会、旅行及惊喜'],
 ['expense','幸福基金','¥','消费与支出明细'],
 ['reminders','提醒中心','◉','近期与待办'],
 ['wish','心愿清单','✧','想一起做的事'],
 ['anniversary','生日与纪念日','◇','重要日期'],
 ['photo','幸福相册','▧','照片和回忆'],
 ['report','年度幸福报告','≡','回顾与打印'],
 ['backup','备份与迁移','⇅','导入、导出与恢复'],
 ['data','账号与设置','◎','密码、退出与推送']
];
function directory(count){
  return '<section class="feature-directory" aria-labelledby="features-heading"><div class="feature-directory-heading"><h2 id="features-heading">小家的全部功能</h2><small>点任一项，直接在首页展开</small></div><nav id="home-shortcuts" class="home-shortcuts" aria-label="全部家庭功能">'+features.map(([id,label,icon,hint])=>
    '<button type="button" data-go="'+id+'" aria-controls="feature-area" aria-expanded="'+(view===id)+'"><span class="shortcut-icon" aria-hidden="true">'+icon+'</span><strong>'+label+(id==='reminders'&&count?' <span class="shortcut-badge" aria-hidden="true">'+count+'</span>':'')+'</strong><small>'+hint+'</small></button>').join('')+'</nav></section>';
}
function home(){
  const row=find(monthId(year,month)), m=row||monthDefault(month), n=tasks.filter((_,i)=>m.data.checks?.[i]).length;
  const y=find(yearId(year)), b=metrics(rows,year,month);
  const list=familyRows().filter(r=>r.kind==='activity'&&!r.data.done&&r.record_date>=today()).map(r=>({...r,when:r.record_date}));
  if(year===Number(today().slice(0,4)))for(const r of rows.filter(r=>r.kind==='anniversary')){const when=nextAnniversary(r.data.date);if(when)list.push({...r,when});}
  const next=list.sort((a,b)=>a.when.localeCompare(b.when)).slice(0,5);
  const reminders=reminderItems(rows);
  const recent=next.map(x=>'<li class="upcoming-item"><time datetime="'+e(x.when)+'">'+e(x.when.slice(5).replace('-','月'))+'日</time><div><strong>'+e(x.data.title||x.data.plan)+'</strong><small>'+e(x.private?'仅自己可见':x.data.type||'')+'</small>'+attribution(x)+'</div></li>').join('');
  return '<section class="fund-card" aria-labelledby="fund-title"><div><p class="overline">OUR HAPPINESS FUND</p><h1 id="fund-title">年度剩余预算</h1><strong class="balance">'+fmt(b.left)+'</strong></div><div class="fund-breakdown"><span>年度预算 <strong>'+fmt(b.budget)+'</strong></span><span>已支出 <strong>'+fmt(b.spent)+'</strong></span></div>'+attribution(y)+'</section>'
    +'<div class="quick-actions" aria-label="快速操作"><button type="button" data-quick="expense"><span aria-hidden="true">＋</span>记一笔支出</button><button type="button" data-quick="activity"><span aria-hidden="true">♡</span>安排约会</button></div>'
    +directory(reminders.length)
    +'<div class="home-grid">'+section(month+'月陪伴打卡','<p class="check-count"><strong>'+n+'</strong><span> / 8 项完成</span></p><progress value="'+n+'" max="8" aria-label="本月完成度"></progress><p class="notes month-theme">'+e(m.data.text||'还没安排')+'</p>'+attribution(row)+'<div class="actions"><button data-go="plan" class="quiet">查看计划与打卡</button></div>','check-card')
    +section('近期安排',recent?'<ul class="list upcoming-list">'+recent+'</ul>':'<p class="muted">还没有即将到来的安排，找一天留给彼此吧。</p><div class="actions"><button data-quick="activity" class="quiet">添加安排</button></div>','upcoming-card')+'</div>'
    +'<button type="button" class="quiet reminder-link" data-go="reminders">提醒中心 <strong>'+reminders.length+'</strong> ›</button>'
    +(b.pending?'<button type="button" class="quiet care-link" data-go="care">有 '+b.pending+' 件沟通记录待跟进 ›</button>':'');
}
function input(name,label,type,val,req=false,options=[]){
  const staticLabel=e(label);
  const v=e(val);
  if(type==='checkbox')return '<label class="check-row wide"><input name="'+name+'" type="checkbox" '+(val?'checked':'')+'>'+staticLabel+'</label>';
  if(type==='textarea')return '<label class="wide">'+staticLabel+'<textarea name="'+name+'" maxlength="3500" '+(req?'required':'')+'>'+v+'</textarea></label>';
  if(type==='select')return '<label>'+staticLabel+'<select name="'+name+'">'+[...new Set([...(val?[val]:[]),...options])].map(o=>'<option '+(o===val?'selected':'')+'>'+e(o)+'</option>').join('')+'</select></label>';
  if(type==='money')return '<label>'+staticLabel+'<input name="'+name+'" type="number" min="'+(name==='amount'&&view==='expense'?'0.01':'0')+'" step="0.01" max="999999999.99" inputmode="decimal" value="'+v+'" '+(req?'required':'')+'></label>';
  return '<label>'+staticLabel+'<input name="'+name+'" type="'+type+'" '+(type==='file'?'accept="image/jpeg,image/png,image/webp,image/gif"':'value="'+v+'"')+' '+(type==='text'?'maxlength="200"':'')+' '+(req?'required':'')+'></label>';
}
function annual(){
  const y=find(yearId(year))||yearDefault();
  const s=metrics(rows,year,month);
  const cards=themes.map((_,i)=>{
    const stored=find(monthId(year,i+1)), r=stored||monthDefault(i+1);
    return '<button type="button" data-month="'+(i+1)+'" aria-current="'+(month===i+1)+'"><strong>'+(i+1)+'月 · '+(r.data.done?'已完成':'待安排')+'</strong><small>'+e(r.data.text)+'</small><small>预算 '+fmt(r.amount_cents)+' · 实付 '+fmt(metrics(rows,year,i+1).monthSpent)+'</small>'+(stored?'<small>'+e(isLegacy(stored)?'旧版导入 · ':'')+'创建：'+e(actors.get(stored.author_id)||'家庭成员')+' · 最近编辑：'+e(stored.last_editor_id?(actors.get(stored.last_editor_id)||'家庭成员'):'未记录')+'</small>':'')+'</button>';
  }).join('');
  return stats()+section('年度幸福计划','<p>默认年度基金为 20,000 元。可以灵活调整，不用为了花完而消费。</p><p>全年月度计划预算 '+fmt(s.planned)+'；实际支出 '+fmt(s.spent)+'。</p>'+attribution(y)+'<form data-form="year"><div class="fields">'+input('amount','年度基金（元）','money',y.amount_cents/100,true)+'</div><button>保存年度预算</button></form><div class="actions year-months">'+cards+'</div>');
}
function plan(){
  const m=find(monthId(year,month))||monthDefault(month);
  return section(month+'月计划与陪伴打卡',attribution(find(monthId(year,month)))+'<form data-form="month"><div class="fields">'+input('text','主题与安排','textarea',m.data.text)+input('amount','月度预算（元）','money',m.amount_cents/100,true)+input('done','月度计划已完成','checkbox',m.data.done)+'</div><div class="checks">'+tasks.map((t,i)=>'<label><input name="check'+i+'" type="checkbox" '+(m.data.checks?.[i]?'checked':'')+'>'+e(t)+'</label>').join('')+'</div><progress value="'+tasks.filter((_,i)=>m.data.checks?.[i]).length+'" max="8" aria-label="本月完成度"></progress>'+input('reflection','本月回顾','textarea',m.data.reflection)+'<button>保存本月计划和打卡</button></form>');
}
function defaultDate(){return Number(today().slice(0,4))===year?today():year+'-'+pad(month)+'-01';}
function recordForm(kind){
  const spec=conf[kind], row=editSnapshot?.kind===kind?editSnapshot:null;
  const vals={record_date:defaultDate(),date:defaultDate(),amount:0,...(quickKind===kind&&kind==='activity'?{type:'夫妻约会'}:{}),...row?.data};
  if(row){vals.record_date=row.record_date;vals.amount=row.amount_cents/100;vals.private=row.private;}
  const fields=spec.fields.filter(([n])=>!(row&&(n==='photo'||(n==='private'&&row.author_id!==api.getUser()?.id))));
  const form='<form data-form="'+kind+'"><h3>'+e(row?'编辑记录':spec.heading)+'</h3><div class="fields">'+fields.map(([n,l,t,r,o])=>input(n,l,t,vals[n],r,o)).join('')+'</div><div class="actions"><button>'+(row?'保存修改':'保存')+'</button>'+(row?'<button type="button" class="quiet" data-cancel>取消编辑</button>':'')+'</div></form>';
  return form;
}
function details(r){
  const d=r.data;
  if(r.kind==='event')return '<strong>'+e(d.level)+'</strong> · '+(d.done?'已解决':'待跟进')+span(['感受：'+(d.issue||''),'解决措施：'+(d.solution||''),'陪伴：'+(d.care||'未安排'),'跟进日期：'+(d.follow||'未设置'),'沟通结果：'+(d.result||'未记录')].join('\n'),'p');
  if(r.kind==='activity')return '<strong>'+e(d.type)+'</strong> · '+(d.done?'已完成':'待安排')+' · '+fmt(r.amount_cents)+(r.private?' <span class="tag">仅自己可见</span>':'')+span(d.plan,'p');
  if(r.kind==='expense')return '<strong>'+e(d.type)+'</strong> · '+fmt(r.amount_cents)+span(d.note,'p');
  if(r.kind==='anniversary')return '<strong>'+e(d.title)+'</strong> · '+e(d.type)+' · 每年 '+e(String(d.date||'').slice(5))+span(d.note,'p');
  return '<strong>'+e(d.title)+'</strong>'+(r.kind==='wish'?' · '+(d.done?'已实现':'想实现'):'')+span(d.note,'p');
}
function recordSection(kind,{form=true,filter=()=>true}={}){
 const arr=(kind==='anniversary'?rows:familyRows()).filter(r=>r.kind===kind&&filter(r)).sort((a,b)=>byDate(b,a));
 const list=arr.map(r=>{
   const id=e(r.id), owner=r.author_id===api.getUser()?.id;
   const btn=(act,label,classes='quiet')=>'<button type="button" class="'+classes+'" data-action="'+act+'" data-id="'+id+'">'+label+'</button>';
   return '<article class="record notes" data-record="'+id+'" tabindex="-1"><small>'+e(r.record_date)+'</small> '+details(r)+attribution(r)
    +'<div class="actions">'+(['event','activity','wish'].includes(kind)?btn('toggle',r.data.done?'重新打开':kind==='event'?'标记已解决':'标记完成'):'')
    +(kind==='event'?btn('edit','编辑／记录跟进'):btn('edit','编辑'))+(kind==='photo'?btn('photo','查看照片'):'')
    +((kind!=='photo'||owner)?btn('delete','删除','del'):'')+'</div>'
    +(kind==='photo'?'<div class="gallery" data-image="'+id+'"></div>':'')+'</article>';
 }).join('');
 return section(conf[kind].title,(form?recordForm(kind):'')+(list||empty));
}
function care(){
 return section('三级关怀怎么做','<p class="note">先听对方真正需要什么，再解决问题。旅行和礼物不代替沟通，也不需要等到发生矛盾才安排陪伴。</p><div class="levels">'+levels.map(([a,b,c])=>'<div class="level"><h3>'+e(a)+'</h3><small>'+e(b)+'</small><p>'+e(c)+'</p></div>').join('')+'</div>')+recordSection('event');
}
function report(){
 const s=metrics(rows,year,month), r=familyRows();
 const report=['event','activity','wish','photo'].map(k=>[conf[k].title,k==='photo'?r.filter(x=>x.kind===k).length:r.filter(x=>x.kind===k&&x.data.done).length]);
 return stats()+section(year+' 年幸福回顾','<div class="report-grid">'+report.map(([k,v])=>'<div><small>'+e(k)+'</small><strong>'+v+'</strong></div>').join('')+'</div><p>全年计划预算 '+fmt(s.planned)+'，实际支出 '+fmt(s.spent)+'，待跟进 '+s.pending+' 件。已完成打卡 '+r.filter(x=>x.kind==='month').reduce((n,x)=>n+tasks.filter((_,i)=>x.data.checks?.[i]).length,0)+' 项。</p><div class="actions"><button class="quiet" data-print>打印 / 保存 PDF</button></div>');
}
function backup(){
 return section('历史备份与迁移','<p>备份包含当前账号可见的全部年份；自己的私密惊喜也会写入备份，请勿上传到公开仓库或转发。</p><p>两人请分别保管各自备份。旧版请使用「导出全部记录 JSON」。导入只补缺项，不覆盖云端原记录；旧版日常小惊喜默认仅导入账号可见。照片可选纳入备份。</p><div class="actions"><button data-export>导出数据</button><button class="quiet" data-export="full">导出数据和照片</button></div><form data-form="import"><label>选择 JSON 备份<input type="file" name="backup" required accept=".json,application/json"></label><button>预检并导入</button></form>','no-print');
}
function reminders(){
 const items=reminderItems(rows);
 const list=items.map(({row,day,label,overdue})=>{
   const d=row.data||{}, title=row.kind==='event'?'有一件沟通记录待跟进':d.title||d.plan||label;
   return '<li class="reminder-item"><div><div class="reminder-meta">'+e(day)+' · '+e(label)+(overdue?' <span class="tag overdue">已到期</span>':'')+(row.private?' <span class="tag">仅自己可见</span>':'')+'</div><strong>'+e(title)+'</strong></div><button type="button" class="quiet" data-jump="'+e(row.id)+'">查看</button></li>';
 }).join('');
 return section('提醒中心','<p class="muted">查看未来 7 天的活动和纪念日，以及到期未完成的沟通跟进。</p>'+(list?'<ul class="list reminder-list">'+list+'</ul>':'<p>接下来 7 天没有需要处理的提醒。</p>'));
}
function rootView(){
 if(['annual','plan','activity'].includes(view))return 'plan';
 if(view==='data')return 'data';
 return view==='home'?'home':'expense';
}
function render(){
 if(!family)return;
 revoke();const yrs=[...new Set([year,...Array.from({length:22},(_,i)=>2025+i),...rows.map(x=>x.plan_year)])].sort((a,b)=>a-b);
 $('year').innerHTML=yrs.map(y=>'<option value="'+y+'" '+(y===year?'selected':'')+'>'+y+' 年</option>').join('');
 $('month').innerHTML=themes.map((_,i)=>'<option value="'+(i+1)+'" '+(i+1===month?'selected':'')+'>'+(i+1)+' 月</option>').join('');
 const current=rootView();
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.view===current)));
 $('profile-panel').hidden=view!=='data';
 const startPush=view==='data'&&$('push-panel').hidden;
 $('push-panel').hidden=view!=='data';
 if(startPush)void refreshPush();
 if(view!=='data'){$('account-panel').hidden=true;$('change-password').reset();}
 rendered=new Map(rows.map(x=>[x.id,x]));
 const item=features.find(([id])=>id===view);
 $('home-overview').innerHTML=home();
 document.body.dataset.panel=view;
 $('feature-area').hidden=!item;
 if(item)$('feature-title').textContent=item[1];
 const panel=({annual,plan,care,activity:()=>recordSection('activity'),expense:()=>stats()+recordSection('expense'),wish:()=>recordSection('wish'),anniversary:()=>recordSection('anniversary'),photo:()=>recordSection('photo'),reminders,report,backup})[view];
 $('content').innerHTML=panel?panel():'';

}
function leave(){
 if((dirty||editSnapshot)&&!confirm('放弃未保存的编辑？'))return false;
 dirty=false;editSnapshot=null;return true;
}
function go(to,{quick=false}={}){
 if(busy||!leave())return;
 view=to;quickKind=quick?to:'';render();
 const target=quick?$('content').querySelector('form[data-form="'+to+'"]'):null;
 if(target){target.scrollIntoView({block:'start',behavior:'smooth'});target.querySelector(to==='expense'?'[name=amount]':'[name=plan]')?.focus({preventScroll:true});}
 else if(to==='home')window.scrollTo({top:0,behavior:'smooth'});
 else {
   $('feature-area').scrollIntoView({block:'start',behavior:'smooth'});
   $('feature-title').focus({preventScroll:true});
 }
}
async function work(task,msg,{refresh=true}={}){
 if(busy)return;busy=true;readSequence++;
 const stamp=epoch;
 document.querySelectorAll('#app button,#app select').forEach(x=>x.disabled=true);
 status('正在处理…');
 try{
  const result=await task();
  if(stamp!==epoch)return;
  if(refresh){busy=false;dirty=false;editSnapshot=null;quickKind='';render();await sync({force:true,quiet:true});}
  if(stamp===epoch)status(result||msg);
 }catch(err){if(stamp===epoch)status(err.message||'操作失败。',true);}
 finally{if(stamp===epoch){busy=false;document.querySelectorAll('#app button,#app select').forEach(x=>x.disabled=false);}}
}
const txt=(f,key)=>String(f.get(key)||'').trim();
function put(row){if(row&&family?.id===row?.family_id&&(!row.private||row.author_id===api.getUser()?.id))rows=[...rows.filter(r=>r.id!==row.id),row];}
const recordPatch=(kind,{data,amount_cents,private:secret,record_date})=>({data,amount_cents,record_date,...(kind==='activity'?{private:secret}:{})});
async function upload(r,buffer,ctx){
 if(buffer.byteLength>5242880)throw new Error('单张照片不能超过 5 MB。');
 const type=photoTypeFromBytes(buffer), path=ctx.family+'/'+ctx.user+'/'+crypto.randomUUID()+'.'+photoTypes[type];
 if(epoch!==ctx.epoch)throw new Error('当前登录已更换。');
 await api.uploadPhoto(path,new Blob([buffer],{type}));
 if(epoch!==ctx.epoch)throw new Error('当前登录已更换。');
 try{return await api.add({...r,family_id:ctx.family,data:{...r.data,path}});}
 catch(err){
   if(!err.status)throw new Error('上传结果未确认，请先刷新相册再重试。');
   try{await api.removePhoto(path);}catch{throw new Error('照片记录未保存且清理失败，请联系管理员清理未关联的照片。');}
   throw err;
 }
}
const context=()=>({family:family.id,user:api.getUser()?.id,epoch});
async function saveForm(form,f){
 const ctx=context(), k=form.dataset.form, y=year,m=month;
 if(k==='import')return importFile(f.get('backup'),ctx);
 if(k==='year'||k==='month'){
   const id=k==='year'?yearId(y):monthId(y,m), found=rendered.get(id);
   const data=k==='year'?{}:{text:txt(f,'text'),done:f.has('done'),checks:tasks.map((_,i)=>f.has('check'+i)),reflection:txt(f,'reflection')};
   const s={data,amount_cents:toCents(f.get('amount'))};
   put(found?await api.edit(found,s):await api.add({...s,family_id:ctx.family,id,kind:k,plan_year:y,plan_month:k==='month'?m:null}));return;
 }
 const before=editSnapshot?.kind===k?editSnapshot:null;
 const spec=conf[k], d={...before?.data};
 for(const [name,label,type,required] of spec.fields){
   if(['record_date','amount','private','photo'].includes(name))continue;
   const v=txt(f,name);
   if(required&&!v)throw new Error(label+'不能为空。');
   if(type==='date'&&v&&!isDate(v))throw new Error(label+'格式不正确。');
   d[name]=v;
 }
 const date=['event','activity','expense','photo'].includes(k)?txt(f,'record_date'):null;
 if(date!==null&&!isDate(date,y))throw new Error('记录日期须属于当前计划年份。请先切换年份。');
 const amount=['activity','expense'].includes(k)?toCents(f.get('amount')):0;
 if(k==='expense'&&!amount)throw new Error('支出必须大于 0。');
 const secret=k==='activity'&&(f.has('private')||(before?.author_id!==ctx.user&&Boolean(before?.private)));
 const r={id:before?.id||crypto.randomUUID(),family_id:ctx.family,kind:k,plan_year:y,record_date:date,private:secret,amount_cents:amount,data:d};
 if(before){put(await api.edit(before,recordPatch(k,r)));return;}
 if(k==='photo'){put(await upload(r,await f.get('photo').arrayBuffer(),ctx));return;}
 put(await api.add(r));
}
function blobToData(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});}
async function exportFile(withPhotos){
 const stamp=epoch, list=await api.list(family.id), out=[];
 if(stamp!==epoch)return;
 for(const {id,kind,plan_year,plan_month,record_date,private:secret,amount_cents,data,origin} of list){
   if(stamp!==epoch)return;
   const item={id,kind,plan_year,plan_month,record_date,private:secret,amount_cents,data:{...data},...(origin==='legacy_v1'?{origin}:{})};
   if(kind==='photo'){
     delete item.data.path;
     if(withPhotos)item.photo=await blobToData(await api.getPhoto(data.path));
   }
   out.push(item);
 }
 if(stamp!==epoch)return;
 const blob=new Blob([JSON.stringify({version:2,exported_at:new Date().toISOString(),entries:out},null,2)],{type:'application/json'});
 const link=document.createElement('a');link.download='backup-happiness-'+today()+'.json';link.href=URL.createObjectURL(blob);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function backupPhoto(raw){
 const m=/^data:image\/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
 if(!m||m[1].length>6990510)throw new Error('备份中的照片格式不正确或超过 5 MB。');
 return Uint8Array.from(atob(m[1]),c=>c.charCodeAt(0)).buffer;
}
async function importFile(file,ctx){
 if(!file?.size||file.size>100*1024*1024)throw new Error('请选择 100 MB 以内的 JSON 备份。');
 let obj;
 try{obj=JSON.parse(await file.text());}catch{throw new Error('无法解析 JSON 文件。');}
 const incoming=backupRows(obj);
 const existing=new Set((await api.list(ctx.family)).map(x=>x.id));
 if(ctx.epoch!==epoch)return;
 const fresh=incoming.filter(x=>!existing.has(x.id)&&(x.kind!=='photo'||x.photo));
 for(const r of fresh) if(r.kind==='photo')photoTypeFromBytes(backupPhoto(r.photo));
 if(!confirm('备份共 '+incoming.length+' 条，将尝试补入 '+fresh.length+' 条，不覆盖云端。继续吗？'))return '未导入，云端数据未改动。';
 let added=0, skipped=incoming.length-fresh.length, failed=0;
 for(const {photo,...row} of fresh){
   if(ctx.epoch!==epoch)return;
   try{put(row.kind==='photo'?await upload(row,backupPhoto(photo),ctx):await api.add({...row,family_id:ctx.family}));added++;}
   catch(err){if(err.code==='23505')skipped++;else failed++;}
 }
 return '导入完成：新增 '+added+' 条，跳过 '+skipped+' 条，失败 '+failed+' 条。'+(failed?'可保留原备份后重试。':'');
}
async function showPhoto(row){
 const stamp=epoch;
 const place=[...$('content').querySelectorAll('[data-image]')].find(n=>n.dataset.image===row.id);
 if(!place)return;
 const raw=await api.getPhoto(row.data.path);
 if(stamp!==epoch||!place.isConnected)return;
 const buffer=await raw.arrayBuffer(), type=photoTypeFromBytes(buffer);
 if(stamp!==epoch||!place.isConnected)return;
 const img=document.createElement('img'),url=URL.createObjectURL(new Blob([buffer],{type}));
 urls.add(url);img.alt=row.data.title||'家庭照片';img.src=url;place.replaceChildren(img);
}
$('content').addEventListener('input',event=>{if(event.target.closest('form')&&event.target.type!=='file')dirty=true;});
$('content').addEventListener('submit',event=>{
 event.preventDefault();
 const form=event.target.closest('form[data-form]');
 if(form){const fields=new FormData(form);void work(()=>saveForm(form,fields),'已保存到云端。');}
});
$('content').addEventListener('click',event=>{
 const b=event.target.closest('button');
 if(!b||busy)return;
 if(b.hasAttribute('data-cancel')){if(leave())render();return;}
 if(b.dataset.jump){
   const row=rendered.get(b.dataset.jump);
   if(row&&leave()){
     if(row.kind!=='anniversary')year=row.plan_year;
     view=({event:'care',activity:'activity',anniversary:'anniversary'})[row.kind];quickKind='';render();
     const card=[...$('content').querySelectorAll('[data-record]')].find(el=>el.dataset.record===row.id);
     card?.scrollIntoView({block:'center',behavior:'smooth'});card?.focus({preventScroll:true});
   }
   return;
 }
 if(b.dataset.quick){go(b.dataset.quick,{quick:true});return;}
 if(b.dataset.go){go(b.dataset.go);return;}
 if(b.dataset.month){if(leave()){month=Number(b.dataset.month);go('plan');}return;}
 if(b.hasAttribute('data-print')){window.print();return;}
 if(b.hasAttribute('data-export')){
   if(confirm('备份包含私人数据，只应保存在你信任的设备。继续导出？'))void work(()=>exportFile(b.dataset.export==='full'),'已生成备份文件。',{refresh:false});
   return;
 }
 const row=rendered.get(b.dataset.id);
 if(!row)return;
 if(b.dataset.action==='edit'){if(leave()){editSnapshot=row;render();$('content').querySelector('form[data-form="'+row.kind+'"]')?.scrollIntoView({behavior:'smooth'});}return;}
 if(b.dataset.action==='photo'){void work(()=>showPhoto(row),'照片已加载。',{refresh:false});return;}
 if(dirty||editSnapshot){status('请先保存或取消当前编辑。',true);return;}
 if(b.dataset.action==='toggle')void work(async()=>put(await api.edit(row,{data:{...row.data,done:!row.data.done}})),'已更新记录。');
 if(b.dataset.action==='delete'&&confirm('确定删除这条记录？此操作不能撤销。')){
   void work(async()=>{
     await api.remove(row);rows=rows.filter(r=>r.id!==row.id);
     if(row.kind==='photo')try{await api.removePhoto(row.data.path);}catch{return '照片已从相册移除；文件清理未确认，请联系管理员。';}
   },'已删除。');
 }
});
document.querySelector('.nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b)go(b.dataset.view);});
$('home-overview').addEventListener('click',event=>{
 const b=event.target.closest('button');
 if(b?.dataset.quick)go(b.dataset.quick,{quick:true});
 else if(b?.dataset.go)go(b.dataset.go);
});
$('close-feature').addEventListener('click',()=>{
 if(busy)return;
 const previous=view;
 if(!leave())return;
 view='home';quickKind='';render();
 const tile=$('home-overview').querySelector('[data-go="'+previous+'"]');
 tile?.scrollIntoView({block:'center',behavior:'smooth'});tile?.focus({preventScroll:true});
});
$('profile').addEventListener('click',()=>go('data'));
for(const [id,set] of [['year',v=>{year=v;}],['month',v=>{month=v;}]]){
 $(id).addEventListener('change',e=>{if(!busy&&leave()){set(Number(e.target.value));render();}else e.target.value=id==='year'?year:month;});
}
$('refresh').addEventListener('click',()=>{if(leave())void sync({force:true});});
$('login').addEventListener('submit',async event=>{
 event.preventDefault();
 const f=event.target, fields=new FormData(f), b=f.querySelector('button');
 b.disabled=true;status('正在登录…');
 try{await api.login(txt(fields,'email'),String(fields.get('password')||''));f.reset();await enter();}
 catch(err){f.elements.password.value='';status(err.message,true);}
 finally{b.disabled=false;}
});
async function endSession(){
 if(!leave())return;
 $('logout').disabled=true;$('unbound-logout').disabled=true;
 let pushDisabled=true;
 try{await deviceUnsubscribe();}catch{pushDisabled=false;}
 finally{$('logout').disabled=false;$('unbound-logout').disabled=false;}
 const revokeServer=api.logout();clear();
 try{await revokeServer;status(pushDisabled?'已退出。':'已退出，但未能确认此设备推送已关闭。可在系统通知设置中关闭。',!pushDisabled);}catch{status('已清除本机登录。服务器未确认会话撤销。',true);}
}
$('logout').addEventListener('click',endSession);
$('unbound-logout').addEventListener('click',endSession);
api.watchUser(()=>{clear();status('登录已过期，请重新登录。',true);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void sync({quiet:true});});
window.addEventListener('online',()=>void sync());
window.setInterval(()=>{if(document.visibilityState==='visible')void sync({quiet:true});},12000);
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

$('account').addEventListener('click',()=>{
  const panel=$('account-panel');
  panel.hidden=!panel.hidden;
  $('change-password').reset();
  if(!panel.hidden)panel.scrollIntoView({block:'nearest',behavior:'smooth'});
});
function getNewPassword(fields){
 const p=String(fields.get('password')||'');
 if(p!==String(fields.get('confirm')||''))throw new Error('两次输入的新密码不同。');
 return p;
}
$('change-password').addEventListener('submit',async event=>{
 event.preventDefault();
 if(!leave())return;
 const f=event.currentTarget, fields=new FormData(f), b=f.querySelector('button');
 b.disabled=true;
 try{
  await api.changePassword(String(fields.get('oldPassword')||''),getNewPassword(fields));
  try{await api.logout();}catch{}
  clear();status('已修改密码，请用新密码登录。');
 }catch(err){status(err.message,true);}finally{f.reset();b.disabled=false;}
});
$('initial-cancel').addEventListener('click',()=>{clear();status('使用夫妻账号登录。');});
$('initial-password').addEventListener('submit',async event=>{
 event.preventDefault();
 if(!setupLink)return;
 const f=event.currentTarget, fields=new FormData(f), b=f.querySelector('button');
 b.disabled=true;
 try{
  await api.setInitialPassword(setupLink.token,getNewPassword(fields));
  clear();status('密码已设置。请使用该邮箱和新密码登录。');
 }catch(err){status(err.message,true);}finally{f.reset();b.disabled=false;}
});
const panel=$('push-panel'),pushStatus=$('push-status');
let pushRegistration=null,pushKey=null,pushBusy=false;
function decodePushKey(key){
 if(typeof key!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(key))throw new Error('推送配置未就绪。');
 const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
 if(bytes.length!==65||bytes[0]!==4)throw new Error('推送配置未就绪。');
 return bytes;
}
async function refreshPush(){
 const stamp=epoch;
 pushKey=null;
 if(!('Notification' in window)||!('PushManager' in window)||!('serviceWorker' in navigator)){
   pushStatus.textContent='这台设备的当前打开方式不支持手机推送。iPhone 请先添加到主屏幕，再从桌面打开。';return;
 }
 pushStatus.textContent='正在检查此设备的推送服务…';
 try{
   const registration=await navigator.serviceWorker.getRegistration('./');
   if(!registration?.active)throw new Error('暂不可用');
   const cfg=await api.pushAction('config');
   const key=decodePushKey(cfg.vapidPublicKey);
   const sub=await registration.pushManager.getSubscription();
   if(stamp!==epoch)return;
   pushRegistration=registration;pushKey=key;
   pushStatus.textContent=sub?'此设备已订阅。推送不会显示记录详情。':'此设备尚未开启手机推送。站内提醒不受影响。';
   $('push-enable').hidden=Boolean(sub);
   $('push-disable').hidden=!sub;$('push-test').hidden=!sub;
 }catch{
   if(stamp===epoch){
     pushStatus.textContent='手机推送暂未就绪。可继续使用站内提醒。';
     for(const id of ['push-enable','push-disable','push-test'])$(id).hidden=true;
   }
 }
}
async function deviceUnsubscribe(){
 if(!('serviceWorker' in navigator))return;
 const r=await navigator.serviceWorker.getRegistration('./');
 const sub=await r?.pushManager?.getSubscription();
 if(!sub)return;
 const endpoint=sub.endpoint;
 const removed=await sub.unsubscribe();
 if(!removed&&await r.pushManager.getSubscription())throw new Error('无法关闭此设备的通知，请在系统中关闭。');
 // Local revocation stops delivery. Do not block sign-out on the server cleanup request.
 await Promise.race([api.pushAction('unsubscribe',{endpoint}).catch(()=>{}),new Promise(resolve=>setTimeout(resolve,1500))]);
}
async function pushWork(fn){
 if(pushBusy)return;
 const stamp=epoch;pushBusy=true;
 panel.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{await fn(stamp);}
 catch(err){if(stamp===epoch)pushStatus.textContent=err.status===429?'测试消息发送过于频繁，两分钟后再试。':err.message||'推送操作失败，请稍后重试。';}
 finally{pushBusy=false;panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
$('push-enable').addEventListener('click',()=>void pushWork(async stamp=>{
 if(!pushKey||!pushRegistration)throw new Error('推送服务暂未就绪。');
 const permission=await Notification.requestPermission();
 if(permission!=='granted')throw new Error('这台设备未允许通知。可在系统或浏览器设置中开启。');
 if(stamp!==epoch)return;
 const reg=pushRegistration;
 const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey});
 if(stamp!==epoch){await sub.unsubscribe();return;}
 try{await api.pushAction('subscribe',{subscription:sub.toJSON()});}
 catch(err){await sub.unsubscribe();throw err;}
 await refreshPush();
}));
$('push-disable').addEventListener('click',()=>void pushWork(async()=>{await deviceUnsubscribe();await refreshPush();}));
$('push-test').addEventListener('click',()=>void pushWork(async stamp=>{
 const sub=await pushRegistration?.pushManager.getSubscription();
 if(!sub)throw new Error('这台设备尚未开启推送。');
 await api.pushAction('test',{endpoint:sub.endpoint});
 if(stamp===epoch)pushStatus.textContent='已请求发送测试提醒。请检查设备的通知；实际送达取决于系统设置。';
}));
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
 if(event.data?.type==='family-reminders'&&family)go('reminders');
});

if(!api.configured)status('站点尚未接入 Supabase。部署配置完成后才能登录。');
else {
 try{
  const link=api.readAuthLink(arrivingHash);
  if(link){
   clear();
   $('login').hidden=true;status('正在验证账号设置链接…');
   const email=await api.inspectAuthLink(link.token);
   setupLink=link;$('initial-password').hidden=false;$('initial-email').textContent='正在为 '+email+' 设置密码。请确认这是你自己的账号。';
   status(link.type==='invite'?'设置家庭账号密码。':'重设家庭账号密码。');
  }else if(await api.restore())await enter();
  else{clear();status('使用夫妻账号登录。');}
 }catch(err){clear();status(err.message,true);}
}
