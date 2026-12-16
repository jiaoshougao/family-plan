import * as api from './api.js?v=20261216-notice2';
import {interactionTitles,interactiveHome} from './interaction-home.js?v=20261215-period1';
const interactionLoaders={
 period:()=>import('./period.js?v=20261215-period1'),
 mood:()=>import('./mood.js?v=20261216-notice2'),
 blindbox:()=>import('./blindbox.js?v=20261211-interactions2'),
 talk:()=>import('./talk.js?v=20261211-interactions2'),
};
import {tasks, themes, kinds, yearId, monthId, yearDefault, monthDefault, toCents, metrics, fmt, today, pad, isDate, isLegacy, reminderItems, backupRows, photoTypeFromBytes,photoTypes} from './model.js';
const $=id=>document.getElementById(id);
const launchParams=new URLSearchParams(location.search);
const normNoticeId=v=>{
 if(typeof v!=='string')return null;
 const hex=v.toLowerCase();
 if(/^[a-f0-9]{32}$/.test(hex))return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
 return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(hex)?hex:null;
};
let reminderLaunch=launchParams.get('view')==='reminders';
let launchNotice=reminderLaunch?normNoticeId(launchParams.get('notice')):null;
let noticeOpenSeq=0;
function cleanNoticeUrl(){
 const u=new URL(location.href);if(u.searchParams.get('view')!=='reminders')return;
 u.searchParams.delete('view');u.searchParams.delete('notice');
 history.replaceState(history.state,'',u.pathname+u.search+u.hash);
}
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const levels=[
 ['日常不愉快','当天','先倾听，分担家务，明确要解决的问题。对方愿意的话，准备 0–100 元小惊喜。'],
 ['明显委屈','当天沟通，7 天内跟进','主动协调，约定谁负责和何时复盘；对方愿意的话安排 100–500 元约会或周边出游。'],
 ['严重或反复矛盾','当天介入，14 天内跟进','调整带娃分工、明确家庭边界；对方愿意的话安排 500–2000 元短途度假。']
];
const types={activity:['日常小惊喜','夫妻约会','周末出游','短途旅行','节日纪念日','独立休息时间'],expense:['旅行','约会及出游','小惊喜','节日纪念日','临时关怀'],anniversary:['生日','结婚纪念日','其他纪念日']};
const conf={
 event:{title:'委屈与沟通',heading:'新增沟通记录',fields:[['title','简短标题（可选）','text'],['record_date','发生日期','date',1],['level','情况','select',1,levels.map(x=>x[0])],['follow','跟进日期','date'],['issue','发生什么／对方的感受','textarea',1],['solution','具体解决措施','textarea',1],['care','陪伴安排（可选）','textarea'],['result','沟通结果与后续跟进','textarea']]},
 activity:{title:'约会、出游与惊喜',heading:'添加活动',fields:[['record_date','计划日期','date',1],['time','开始时间（北京时间，可选）','time'],['type','活动类型','select',1,types.activity],['amount','预计费用（元）','money',1],['plan','具体安排','textarea',1],['private','仅自己可见','checkbox']]},
 expense:{title:'幸福基金明细',heading:'登记支出',fields:[['record_date','消费日期','date',1],['type','支出类型','select',1,types.expense],['amount','实际金额（元）','money',1],['note','备注','textarea']]},
 wish:{title:'共同心愿',heading:'添加心愿',fields:[['title','心愿','text',1],['note','补充说明','textarea']]},
 anniversary:{title:'生日与纪念日',heading:'添加纪念日',fields:[['title','名称','text',1],['type','类型','select',1,types.anniversary],['date','原始日期（每年重复）','date',1],['note','备注','textarea']]},
 photo:{title:'幸福相册',heading:'添加照片',fields:[['record_date','拍摄日期','date',1],['title','照片说明','text',1],['photo','照片（最多 5 MB）','file',1]]}
};
let rows=[],family=null,actors=new Map(),quickKind='',remindersOpened=0,view='home',year=new Date().getFullYear(),month=new Date().getMonth()+1,epoch=0;
let notices=[],noticeUnread=0,noticeOK=false,journalFilter='all',wishFilter='all',wishSheetId=null,careFilter='all',careSnapshot=null;
let openCards=new Set();
let activeInteraction=null,interactionInitial=null,interactionDirty=false,talkUpcoming=null,nextUpcomingRead=0;
let readSequence=0, setupLink=null;
const arrivingHash=location.hash;
if(arrivingHash&&/(?:^#|&)(?:access_token|refresh_token|error|error_code|type)=/.test(arrivingHash))history.replaceState(null,'',location.pathname+location.search);
let busy=false,dirty=false,lastRead=0,editSnapshot=null,rendered=new Map(),urls=new Set();
const familyRows=(y=year)=>rows.filter(r=>r.plan_year===y);
const find=id=>rows.find(r=>r.id===id);
const span=(x,name='span')=>'<'+name+'>'+e(x)+'</'+name+'>';
function status(msg,bad=false){for(const id of ['status','feature-status']){$(id).textContent=msg;$(id).dataset.error=String(bad);}for(const k of ['wish','care','entry'])if($(k+'-dialog').open){$(k+'-feedback').textContent=msg;$(k+'-feedback').dataset.error=String(bad);}}
function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
function clear(){
  disposeInteraction();interactionInitial=null;talkUpcoming=null;nextUpcomingRead=0;openCards.clear();journalFilter='all';wishFilter='all';careFilter='all';clearWishSheet();clearCareSheet();clearEntrySheet();recentFilter='all';planMode='month';planAll=false;budgetOpen=false;expenseRange='month';
  epoch++;family=null;rows=[];notices=[];noticeUnread=0;noticeOK=false;$('notification-preferences').hidden=true;$('push-preview').hidden=true;noticeOpenSeq++;actors.clear();quickKind='';remindersOpened=0;busy=false;dirty=false;editSnapshot=null;rendered.clear();lastRead=0;revoke();
  $('app').hidden=true;$('landing').hidden=false;$('login').hidden=!api.configured;$('content').replaceChildren();$('home-overview').replaceChildren();$('feature-area').hidden=true;$('unbound-logout').hidden=!api.getUser();$('profile').hidden=true;$('profile-label').textContent='';$('header-reminders').hidden=true;$('reminder-badge').hidden=true;$('profile-panel').hidden=true;$('push-panel').hidden=true;$('profile-name').textContent='家庭成员';
  setupLink=null;$('initial-password').hidden=true;$('initial-password').reset();$('initial-email').textContent='';
  $('account-panel').hidden=true;$('change-password').reset();
  $('login').reset();$('restore-retry').hidden=true;$('sync').textContent='';view='home';
}
function showSync(){ $('sync').textContent=lastRead?'上次同步 '+new Date(lastRead).toLocaleTimeString('zh-CN'):'尚未同步';}
async function sync({force=false,quiet=false}={}){
  const stamp=epoch, f=family?.id;
  if(!f||busy)return;
  if(force||Date.now()>=nextUpcomingRead){
  nextUpcomingRead=Date.now()+60000;
  void api.interactionRpc('happiness_talk_upcoming').then(next=>{
   if(stamp!==epoch||family?.id!==f)return;
   if(JSON.stringify(next)!==JSON.stringify(talkUpcoming)){
    talkUpcoming=next;
    if(!busy&&!dirty&&!editSnapshot)render();
   }
  }).catch(()=>{});
 }
 const ticket=++readSequence;
  try{
    const [entries,inbox]=await Promise.all([api.list(f),api.noticeInbox().catch(()=>null)]);
    const remote=entries.filter(r=>!r.private||r.author_id===api.getUser()?.id);
    if(stamp!==epoch||busy||ticket!==readSequence)return;
    const changed=JSON.stringify(rows.map(r=>[r.id,r.rev]))!==JSON.stringify(remote.map(r=>[r.id,r.rev]));
    const freshNotices=Boolean(inbox)&&(JSON.stringify(inbox.items)!==JSON.stringify(notices)||inbox.unread!==noticeUnread);
    if(inbox){notices=inbox.items;noticeUnread=inbox.unread;noticeOK=true;}else noticeOK=false;
    rows=remote;lastRead=Date.now();showSync();
    if(force||((changed||freshNotices)&&!dirty&&!editSnapshot&&!anySheet())){const anchor=anchorInfo();render();restoreAnchor(anchor);}
    else if(freshNotices)badge(reminderItems(rows));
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
  remindersOpened=readReminderCursor();
  family=f;if(reminderLaunch){view='reminders';markRemindersRead();}resetFrames();$('profile-name').textContent=nickname;$('profile-label').textContent=nickname;
  $('profile').setAttribute('aria-label','当前登录：'+nickname+'，打开我的');$('profile').hidden=false;
  $('header-reminders').hidden=false;$('landing').hidden=true;$('app').hidden=false;
  render();await sync({force:true});
  if(reminderLaunch&&view==='reminders'&&stamp===epoch){
   $('feature-area').scrollIntoView({block:'start'});
   reminderLaunch=false;const id=launchNotice;launchNotice=null;cleanNoticeUrl();
   if(id)await openPhoneNotice(id);
  }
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
const icons={
 drop:'<path d="M12 2.5C10 6 5.5 10.5 5.5 14.4a6.5 6.5 0 0 0 13 0C18.5 10.5 14 6 12 2.5Z"/>',
 home:'<path d="M3 11l9-7 9 7M5.5 10v10h13V10m-8.5 10v-6h4v6"/>',
 calendar:'<rect x="3.5" y="5.5" width="17" height="15" rx="3"/><path d="M7.5 3.5v4m9-4v4m-13 3h17m-11 5 2 2 4-4"/>',
 heart:'<path d="M20.8 8.6c0 4.2-8.8 10-8.8 10S3.2 12.8 3.2 8.6a4.6 4.6 0 0 1 8.8-1.7 4.6 4.6 0 0 1 8.8 1.7Z"/>',
 care:'<path d="M20.5 12a7.9 7.9 0 0 1-8 7.5 9 9 0 0 1-3.5-.7l-4.1 1 1-3.8a7.3 7.3 0 0 1-1.4-4.1 8 8 0 0 1 16-.9Z"/><path d="M12.4 15.6c-3.7-2.1-3.3-4.7-1.8-4.7.8 0 1.4.5 1.8 1 .4-.5 1-1 1.8-1 1.5 0 1.9 2.6-1.8 4.7Z"/>',
 travel:'<rect x="3.5" y="7" width="17" height="13" rx="3"/><path d="M8.5 7V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2M8 7v13m8-13v13"/>',
 gift:'<rect x="3.5" y="8" width="17" height="4.5" rx="1"/><path d="M5 12.5V20h14v-7.5m-7-4.5v12m0-12C6 8 6 3 8.7 3 11 3 12 8 12 8Zm0 0c6 0 6-5 3.3-5C13 3 12 8 12 8Z"/>',
 wallet:'<path d="M20 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M4 8h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-4a4 4 0 0 1 0-8h4"/><path d="M16 12h.1"/>',
 album:'<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m20 15-4.5-4.5L7 19.5"/>',
 wish:'<path d="M12 3.5l2.6 5.3 5.9.8-4.2 4.1.9 5.8-5.2-2.8-5.2 2.8.9-5.8-4.2-4.1 5.9-.8L12 3.5Z"/>',
 anniversary:'<path d="M4.5 19.5h15m-13-2v-6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v6m-11-3c2 0 2-1.3 3.7-1.3s2 1.3 3.7 1.3 2-1.3 3.6-1.3M12 7V3.5"/>',
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
 report:'<path d="M4.5 19.5h15M7 16v-4m5 4V7m5 9V4.5"/>',
 backup:'<path d="M12 3.5v12m-5-5 5 5 5-5m-13 4v5h16v-5"/>',
 account:'<circle cx="12" cy="8" r="3.3"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/>',
 check:'<path d="m5 12 4 4 10-10"/>',
 plus:'<path d="M12 5v14m-7-7h14"/>',
 arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
 spark:'<path d="M12 3v7m0 4v7m-9-9h7m4 0h7M5.5 5.5l4 4m5 5 4 4m0-13-4 4m-5 5-4 4"/>',
 dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>'
};
const glyph=name=>'<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';
const features=[
 ['period','经期日历','drop','rose','记录开始和结束'],
 ['care','沟通与关怀','care','rose','谈谈心，记录跟进'],
 ['activity','出游与惊喜','travel','blue','查旅行、约会与计划'],
 ['surprise','秘密惊喜','gift','gold','只对自己可见'],
 ['expense','幸福基金','wallet','mint','看看预算与支出'],
 ['plan','计划与打卡','calendar','lilac','小小陪伴，慢慢积累'],
 ['photo','幸福相册','album','peach','收藏好时光'],
 ['wish','心愿清单','wish','candy','想一起做的事'],
 ['anniversary','生日与纪念日','anniversary','aqua','记得重要的日子'],
 ['reminders','消息中心','bell','rose','查看站内消息'],
 ['report','年度幸福报告','report','mint','回顾与打印'],
 ['backup','备份与迁移','backup','blue','导入、导出与恢复'],
 ['data','账号与设置','account','candy','密码、退出与推送']
];
const moduleByKind={event:['沟通与关怀','care','rose'],activity:['安排了出游与约会','travel','blue'],expense:['登记了幸福基金支出','wallet','mint'],month:['更新了月度计划与打卡','calendar','lilac'],year:['更新了年度计划','calendar','lilac'],wish:['记录了一个心愿','wish','candy'],anniversary:['记下了一个重要日期','anniversary','aqua'],photo:['更新了幸福相册','album','peach']};
const motion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
const cursorKey=()=>api.getUser()?.id?'happiness-reminders-seen-v1:'+api.getUser().id:null;
function readReminderCursor(){
  try{const x=Number(localStorage.getItem(cursorKey())||0);return Number.isFinite(x)&&x>0?x:0;}catch{return 0;}
}
function markRemindersRead(){
  const key=cursorKey();
  if(!key)return;
  remindersOpened=Date.now();
  try{localStorage.setItem(key,String(remindersOpened));}catch{}
}
function badge(items){
  const n=noticeOK?noticeUnread:view==='reminders'?0:items.filter(({row})=>!remindersOpened||(Date.parse(row.updated_at)||0)>remindersOpened).length;
  $('reminder-badge').hidden=!n;$('reminder-badge').textContent=n>9?'9+':n||'';
  $('header-reminders').setAttribute('aria-label','打开消息中心'+(n?'，'+n+' 条未读通知':''));
  return n;
}
const shortDate=d=>{const s=String(d||'').slice(0,10).split('-');return s.length===3?Number(s[1])+'月'+Number(s[2])+'日':'';};
const featureOrder=['plan','expense','wish','care','activity','surprise','photo','anniversary','period'];
function shortcuts(ids){
 return ids.map(id=>{
   const [,label,icon,tone]=features.find(f=>f[0]===id);
   return '<button type="button" data-go="'+id+'" class="bento shortcut tone-'+tone+'" aria-label="'+label+'"><span class="tile-icon">'+glyph(icon)+'</span><strong>'+label+'</strong>'+'<span class="shortcut-arrow" aria-hidden="true">›</span></button>';
 }).join('');
}
function directory(interactions){
 return '<section class="feature-directory" aria-labelledby="features-heading"><div class="heading-row"><h2 id="features-heading">一起把日子过好</h2><small>常用入口</small></div><nav id="home-shortcuts" class="home-shortcuts" aria-label="常用家庭功能">'+shortcuts(featureOrder)+'</nav><div class="home-flow">'+interactions+'</div><div class="heading-row home-tools"><h2>家庭工具</h2></div><nav id="home-tools" class="home-shortcuts" aria-label="家庭工具">'+shortcuts(['report','backup','data'])+'</nav></section>';
}
function welcome(){
  const hours=new Date().getHours();
  const hello=hours<6?'夜深了':hours<11?'早上好':hours<14?'中午好':hours<18?'下午好':'晚上好';
  const nickname=actors.get(api.getUser()?.id)||'家庭成员';
  return '<section class="welcome-card" aria-labelledby="welcome-title"><div class="welcome-art" aria-hidden="true"><svg viewBox="0 0 150 140"><circle class="art-orbit" cx="80" cy="72" r="52"/><circle class="art-halo" cx="80" cy="72" r="41"/><path class="art-heart" d="M80 102c-28-17-35-32-24-43 8-8 19-6 24 3 5-9 16-11 24-3 11 11 4 26-24 43Z"/><path class="art-shine" d="M108 27v20m-10-10h20M43 92v16m-8-8h16"/><circle class="art-dot" cx="123" cy="87" r="4"/><circle class="art-dot small-dot" cx="45" cy="40" r="3"/></svg></div><div class="welcome-copy"><span class="welcome-kicker">'+glyph('spark')+' '+e(hello)+'，'+e(nickname)+'</span><h1 id="welcome-title">'+e(family.label)+'</h1><p>把想一起做的事，慢慢做成回忆。</p></div></section>';
}
function budgetBlock(b,y){
  const raw=b.budget?100*b.spent/b.budget:(b.spent?100:0);
  const used=Math.min(100,Math.max(0,raw));
  const percent=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(raw)+'%';
  return '<section class="fund-card" aria-labelledby="fund-title"><div class="fund-orbits" aria-hidden="true">'+glyph('heart')+'</div><div class="fund-top"><span class="fund-icon">'+glyph('wallet')+'</span><div><p class="overline">'+year+' · 幸福基金</p><h2 id="fund-title">年度剩余预算</h2></div></div><strong class="balance">'+fmt(b.left)+'</strong><div class="fund-breakdown"><span>总预算 <strong>'+fmt(b.budget)+'</strong></span><span>已消费 <strong>'+fmt(b.spent)+'</strong></span></div><div class="fund-meter"><progress aria-label="年度预算使用进度" value="'+used+'" max="100"></progress><span>已使用 '+percent+'</span></div><button type="button" class="fund-open" data-budget-manage>管理预算 <span aria-hidden="true">›</span></button>'+attribution(y)+'</section>';
}
const recentLabels={all:'全部',activity:'出游与惊喜',month:'计划与打卡',event:'沟通',wish:'心愿',expense:'支出',photo:'相册',anniversary:'纪念日',year:'年度计划'};
let recentFilter='all';
function recent(){
 const events=rows.filter(r=>rowVisible(r)&&Object.hasOwn(moduleByKind,r.kind)&&r.updated_at&&(recentFilter==='all'||recentFilter===r.kind))
   .sort((a,b)=>(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0)||a.id.localeCompare(b.id)).slice(0,50);
 const item=r=>{
   const [message,icon,tone]=r.private?['更新了自己的秘密惊喜','lock','gold']:moduleByKind[r.kind];
   const actor=actors.get(r.last_editor_id||r.author_id)||'家庭成员';
   const stamp=new Date(r.updated_at);
   const title=r.private?message:(conf[r.kind]&&r.kind!=='event'?recordTitle(r):message);
   return '<li><button type="button" data-jump="'+e(r.id)+'" class="feed-item tone-'+tone+'"><span class="tile-icon">'+glyph(icon)+'</span><span class="feed-copy"><strong>'+e(title)+'</strong><small>'+e(actor)+' · '+e(Number.isNaN(+stamp)?'':today(stamp))+'</small></span>'+(r.private?'<span class="log-tag">仅自己</span>':glyph('arrow'))+'</button></li>';
 };
 const filters=Object.entries(recentLabels).map(([k,l])=>'<button type="button" class="quiet" data-recent-filter="'+k+'" aria-pressed="'+(recentFilter===k)+'">'+l+'</button>').join('');
 return '<section class="feed-card recent-view" aria-label="最近记录"><div class="heading-row"><p class="muted">按更新时间显示，不受预算年份影响。</p><button type="button" class="ui-link" data-go="journal">按年查历史 ›</button></div><div class="log-filters" role="group" aria-label="记录分类">'+filters+'</div>'+(events.length?'<ul>'+events.map(item).join('')+'</ul>':'<p class="muted">还没有这类记录。</p>')+'</section>';
}
function interactionPreview(){
  const notice=notices.find(n=>!n.read_at&&(n.category==='mood'||n.category==='talk'));
  if(notice)return {unread:true,text:notice.category==='mood'?'有新的心情互动，可在消息中心查看':'有新的谈心提醒，可在消息中心查看'};
  const todo=talkUpcoming?.next_action_date,weekly=talkUpcoming?.next_weekly_at;
  if(todo&&/^\d{4}-\d{2}-\d{2}$/.test(todo)&&(!weekly||Date.parse(todo+'T00:00:00+08:00')<=Date.parse(weekly)))
    return {text:shortDate(todo)+' · 有一件谈心后续行动'};
  const stamp=new Date(weekly||NaN);
  if(!Number.isNaN(+stamp))return {text:new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',weekday:'short',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(stamp)+' · 谈心提醒'};
  return {};
}
function home(){
  const y=find(yearId(year)), b=metrics(rows,year,month), interaction=interactionPreview();
 badge(reminderItems(rows));
  return '<div class="dashboard-top">'+welcome()+budgetBlock(b,y)+'</div>'
    +directory(interactiveHome(interaction.text,view,interaction.unread))
    +'<div class="quick-actions" aria-label="快速操作"><button type="button" class="tone-mint" data-quick="expense"><span class="tile-icon">'+glyph('plus')+'</span><span>记一笔支出</span></button><button type="button" class="tone-rose" data-quick="activity"><span class="tile-icon">'+glyph('heart')+'</span><span>安排约会</span></button></div>';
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
let planMode='month',planAll=false,budgetOpen=false,expenseRange='month';
const getMonth=(m=month)=>find(monthId(year,m))||monthDefault(m);
const countChecks=m=>tasks.filter((_,i)=>m.data.checks?.[i]).length;
const dateControls=()=>'<label class="period-picker"><span>月份</span><select data-pick-month aria-label="选择月份">'+themes.map((_,i)=>'<option value="'+(i+1)+'" '+(i+1===month?'selected':'')+'>'+(i+1)+' 月</option>').join('')+'</select></label>';
const planTab=(k,label)=>'<button type="button" data-plan-mode="'+k+'" aria-pressed="'+(planMode===k)+'">'+label+'</button>';
const plannerButton=(mode,label,cls='plan-link')=>'<button type="button" class="'+cls+'" data-plan-edit="'+mode+'">'+label+'</button>';
function plan(){
 const p=getMonth(),count=countChecks(p),stored=find(monthId(year,month));
 const top='<div class="period-row"><span class="badge-soft">'+year+' 年</span>'+dateControls()+'</div><div class="plan-tabs" role="group" aria-label="计划视图">'+planTab('month','本月')+planTab('year','全年')+'</div>';
 if(planMode==='year')return top+section(year+' 年计划进度','<p class="muted">按月份查看主题与陪伴进度。</p><div class="plan-month-grid">'+themes.map((_,i)=>{
   const m=i+1,r=getMonth(m);
   return '<button type="button" data-month="'+m+'" '+(m===month?'aria-current="true"':'')+'><strong>'+m+' 月</strong><small>'+e(r.data.text||'还没有安排')+'</small><span>'+countChecks(r)+' / '+tasks.length+' 项'+(r.data.done?' · 已完成':'')+'</span></button>';
 }).join('')+'</div>','plan-card');
 const checks=tasks.slice(0,planAll?tasks.length:4).map((t,i)=>'<button class="plan-check" type="button" data-plan-check="'+i+'" aria-pressed="'+Boolean(p.data.checks?.[i])+'"><span aria-hidden="true">'+(p.data.checks?.[i]?glyph('check'):'')+'</span>'+e(t)+'</button>').join('');
 return top+'<section class="plan-hero"><div class="period-row"><p class="overline">'+month+' 月 · 本月主题</p>'+plannerButton('text','编辑安排','quiet')+'</div><h2>'+e(p.data.text||'这个月想一起做什么？')+'</h2>'+attribution(stored)+'</section>'
  +section('陪伴打卡','<div class="period-row"><progress aria-label="本月打卡进度" value="'+count+'" max="'+tasks.length+'"></progress><strong class="badge-soft">'+count+' / '+tasks.length+' 项</strong></div><div class="plan-checks">'+checks+'</div><button class="plan-link" type="button" data-plan-all aria-expanded="'+planAll+'">'+(planAll?'收起打卡':'查看全部 '+tasks.length+' 项 ›')+'</button>','plan-card')
  +'<button type="button" class="plan-fund-jump" data-go="expense"><span><strong>'+month+' 月预算 '+fmt(p.amount_cents)+'</strong><small>到幸福基金查看余额或调整分配</small></span><span aria-hidden="true">›</span></button>'
  +section('本月回顾','<p class="plan-copy">'+e(p.data.reflection||'留一句话，记录这个月。')+'</p><div class="actions">'+plannerButton('reflection',p.data.reflection?'编辑回顾':'写回顾')+'<button class="quiet" type="button" data-plan-done aria-pressed="'+Boolean(p.data.done)+'">'+(p.data.done?'本月已完成 · 撤销':'标记本月完成')+'</button></div>','plan-card');
}
function fundPage(){
 const s=metrics(rows,year,month), y=find(yearId(year)), m=find(monthId(year,month)), left=getMonth().amount_cents-s.monthSpent, allocation=s.budget-s.planned;
 const badge=(label,cents)=>'<div><small>'+label+'</small><strong>'+fmt(cents)+'</strong></div>';
 const fund='<section class="money-hero"><div class="period-row"><div><p class="overline">'+year+' · 幸福基金</p><h2>全年余额</h2></div><button class="quiet" type="button" data-plan-edit="budget-year">改年度预算</button></div><strong class="money-balance" id="fund-year-left">'+fmt(s.left)+'</strong><div class="period-row money-sum"><span>全年预算 <strong>'+fmt(s.budget)+'</strong></span><span>实际支出 <strong>'+fmt(s.spent)+'</strong></span></div><progress aria-label="全年预算使用进度" value="'+Math.min(100,s.budget?100*s.spent/s.budget:s.spent?100:0)+'" max="100"></progress>'+attribution(y)+'</section>';
 const allocations='<p class="muted">各月合计 '+fmt(s.planned)+' · '+(allocation<0?'比全年预算多 '+fmt(-allocation):'尚未分配 '+fmt(allocation))+'</p><div class="plan-month-grid money-month-grid">'+themes.map((_,i)=>'<button type="button" data-fund-month="'+(i+1)+'" '+(i+1===month?'aria-current="true"':'')+'><strong>'+(i+1)+' 月</strong><small>'+fmt(getMonth(i+1).amount_cents)+'</small></button>').join('')+'</div>';
 const months='<section class="surface plan-card" aria-label="月度预算"><div class="period-row"><h2>月度预算</h2>'+dateControls()+'</div><div class="money-trio">'+badge('月度分配',getMonth().amount_cents)+badge('本月实付',s.monthSpent)+badge(left<0?'本月超支':'本月可用',Math.abs(left))+'</div><div class="period-row"><button type="button" class="plan-link" data-plan-edit="budget-month">修改本月分配</button><button type="button" class="plan-link" data-budget-open aria-expanded="'+budgetOpen+'">'+(budgetOpen?'收起全年分配':'查看全年分配 ›')+'</button></div>'+attribution(m)+(allocation<0?'<p class="budget-warning">各月分配合计超出全年预算 '+fmt(-allocation)+'。仅提示，不会自动改动分配。</p>':'')+(budgetOpen?allocations:'')+'</section>';
 const arr=familyRows().filter(r=>r.kind==='expense'&&rowVisible(r)&&(expenseRange==='all'||Number(r.record_date?.slice(5,7))===month));
 const ledger='<section class="surface plan-card money-ledger"><div class="period-row"><h2>'+(expenseRange==='all'?year+' 年':month+' 月')+'支出明细</h2><button class="money-action" type="button" data-entry-new="expense">'+glyph('plus')+'记一笔</button></div><div class="actions"><button class="quiet" type="button" data-expense-range aria-pressed="'+(expenseRange==='all')+'">'+(expenseRange==='all'?'只看本月':'查看全年明细')+'</button></div>'+groupedCards(arr,true)+'</section>';
 return '<p class="muted fund-note">这里改预算、记实际支出。计划里的预计费用不扣余额。</p>'+fund+months+ledger;
}
function defaultDate(){return Number(today().slice(0,4))===year?today():year+'-'+pad(month)+'-01';}
function recordForm(kind){
  const spec=conf[kind], row=editSnapshot?.kind===kind?editSnapshot:null;
  const vals={record_date:kind==='expense'&&Number(today().slice(0,4))===year&&Number(today().slice(5,7))!==month?year+'-'+pad(month)+'-01':defaultDate(),date:defaultDate(),amount:0,...(kind==='activity'&&view==='surprise'?{type:'日常小惊喜',private:true}:quickKind===kind&&kind==='activity'?{type:'夫妻约会'}:{}),...row?.data};
  if(row){vals.record_date=row.record_date;vals.amount=row.amount_cents/100;vals.private=row.private;}
  const fields=spec.fields.filter(([n])=>!(n==='private'&&view==='surprise')).filter(([n])=>!(row&&(n==='photo'||(n==='private'&&row.author_id!==api.getUser()?.id))));
  const form='<form data-form="'+kind+'"><h3>'+e(row?'编辑记录':spec.heading)+'</h3><div class="fields">'+fields.map(([n,l,t,r,o])=>input(n,l,t,vals[n],r,o)).join('')+'</div><div class="actions"><button>'+(row?'保存修改':'保存')+'</button>'+'<button type="button" class="quiet" data-cancel>取消</button>'+'</div></form>';
  return form;
}
function details(r){
  const d=r.data;
  if(r.kind==='event')return '<strong>'+e(d.level)+'</strong> · '+(d.done?'已解决':'待跟进')+span(['感受：'+(d.issue||''),'解决措施：'+(d.solution||''),'陪伴：'+(d.care||'未安排'),'跟进日期：'+(d.follow||'未设置'),'沟通结果：'+(d.result||'未记录')].join('\n'),'p');
  if(r.kind==='activity')return '<strong>'+e(d.type)+'</strong> · '+(d.done?'已完成':'待安排')+' · '+fmt(r.amount_cents)+(d.time?' · '+e(d.time):'')+(r.private?' <span class="tag">仅自己可见</span>':'')+span(d.plan,'p');
  if(r.kind==='expense')return '<strong>'+e(d.type)+'</strong> · '+fmt(r.amount_cents)+span(d.note,'p');
  if(r.kind==='anniversary')return '<strong>'+e(d.title)+'</strong> · '+e(d.type)+' · 每年 '+e(String(d.date||'').slice(5))+span(d.note,'p');
  return '<strong>'+e(d.title)+'</strong>'+(r.kind==='wish'?' · '+(d.done?'已实现':'想实现'):'')+span(d.note,'p');
}
const journalLabels={event:'沟通',activity:'出游与约会',expense:'基金',wish:'心愿',anniversary:'纪念日',photo:'相册'};
const journalFilters={all:'全部',todo:'待完成',activity:'出游',event:'关怀',expense:'基金',private:'仅自己',wish:'心愿',anniversary:'纪念日',photo:'相册'};
const rowVisible=r=>!r.private||r.author_id===api.getUser()?.id;
const firstLine=x=>String(x||'').trim().split(/\r?\n/,1)[0].trim();
function recordTitle(r){
 const d=r.data||{};
 if(r.kind==='event')return d.level||'一次沟通';
 if(r.kind==='activity')return firstLine(d.plan)||d.type||'活动';
 if(r.kind==='expense')return firstLine(d.note)||d.type||'一笔支出';
 return d.title||journalLabels[r.kind]||'家庭记录';
}
function recordDay(r){
 const stamp=new Date(r.updated_at||NaN);
 return (r.kind==='anniversary'?r.data?.date:null)||r.record_date||(!Number.isNaN(+stamp)?today(stamp):'');
}
function cardState(r){
 if(r.private)return '仅自己可见';
 if(r.kind==='expense')return fmt(r.amount_cents);
 if(r.kind==='activity')return r.data.done?'已完成':'待安排';
 if(r.kind==='event')return r.data.done?'已解决':'待跟进';
 if(r.kind==='wish')return r.data.done?'已实现':'想实现';
 return '';
}
function card(r,editable){
 const kind=r.kind,id=e(r.id),owner=r.author_id===api.getUser()?.id,key=(editable?'module:':'journal:')+r.id;
 const btn=(act,label,classes='quiet')=>'<button type="button" class="'+classes+'" data-action="'+act+'" data-id="'+id+'">'+label+'</button>';
 const [,icon,tone]=r.private?['秘密惊喜','lock','gold']:moduleByKind[kind];
 const who=actors.get(r.last_editor_id||r.author_id)||'家庭成员', dt=recordDay(r), cs=cardState(r);
 const actions=editable?(['event','activity','wish'].includes(kind)?btn('toggle',r.data.done?'重新打开':kind==='event'?'标记已解决':'标记完成'):'')
    +(r.private&&owner?btn('share','分享给对方'):'')+(kind==='event'?btn('edit','编辑／记录跟进'):btn('edit','编辑'))+(kind==='photo'?btn('photo','查看照片'):'')
    +((kind!=='photo'||owner)?btn('delete','删除','del'):''):'<button type="button" class="quiet" data-jump="'+id+'">去原模块查看或编辑</button>';
 return '<article class="record log-card tone-'+tone+'" '+(editable?'data-record="'+id+'" tabindex="-1" ':'')+'data-visibility="'+(r.private?'private':'shared')+'"><details data-card-key="'+e(key)+'"'+(openCards.has(key)?' open':'')+'><summary><span class="tile-icon">'+glyph(r.private?'lock':icon)+'</span><span class="log-copy"><strong>'+e(recordTitle(r))+'</strong><small>'+e(r.private?'秘密惊喜':journalLabels[kind])+' · '+e(who)+(dt?' · <time datetime="'+e(dt)+'">'+e(shortDate(dt))+'</time>':'')+'</small></span><span class="log-side">'+(cs?'<span class="log-tag">'+e(cs)+'</span>':'')+glyph('arrow')+'</span></summary><div class="log-details">'+details(r)+attribution(r)
    +'<div class="actions">'+actions+'</div>'+(kind==='photo'&&editable?'<div class="gallery" data-image="'+id+'"></div>':'')+'</div></details></article>';
}
function groupedCards(arr,editable){
 const groups=new Map();
 for(const r of [...arr].sort((a,b)=>recordDay(b).localeCompare(recordDay(a))||(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0))){
   const label=recordDay(r).slice(0,7)||'undated';
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push(r);
 }
 return [...groups].map(([ym,list])=>'<div class="log-month"><h3>'+e(ym==='undated'?'未填写日期':ym.slice(0,4)+' 年 '+Number(ym.slice(5))+' 月')+'</h3>'+list.map(r=>card(r,editable)).join('')+'</div>').join('')||empty;
}
function journal(){
 const arr=rows.filter(r=>r.plan_year===year&&rowVisible(r)&&Object.hasOwn(journalLabels,r.kind)&&(
   journalFilter==='all'||(journalFilter==='todo'?['event','activity','wish'].includes(r.kind)&&!r.data?.done:journalFilter==='private'?r.private:r.kind===journalFilter&&!r.private)));
 const filters=Object.entries(journalFilters).map(([key,name])=>'<button type="button" class="quiet" data-journal-filter="'+key+'" aria-pressed="'+(journalFilter===key)+'">'+name+'</button>').join('');
 return section(year+' 年家庭记录','<p class="muted">换年份看历史。点开卡片看详情；心情与谈心的历史仍在各自模块内。</p><div class="log-filters" role="group" aria-label="按类别筛选">'+filters+'</div>'+groupedCards(arr,false),'journal-surface');
}
function recordSection(kind,{form=true,filter=()=>true}={}){
 const arr=(kind==='anniversary'?rows:familyRows()).filter(r=>r.kind===kind&&rowVisible(r)&&filter(r));
 return section(conf[kind].title,(form?'<div class="entry-actions"><button type="button" data-entry-new="'+kind+'">'+glyph('plus')+e(conf[kind].heading)+'</button></div>':'')+groupedCards(arr,true));
}
const wishArt='<svg class="wish-art" viewBox="0 0 160 154" aria-hidden="true"><ellipse cx="99" cy="125" rx="49" ry="7" class="shadow" opacity=".30"/><g transform="rotate(14 113 69)"><rect x="79" y="27" width="68" height="90" rx="5" class="shadow" opacity=".5"/><rect x="77" y="23" width="68" height="90" rx="5" fill="#ff99ba" stroke="#b5426a" stroke-width="1.5"/><path d="M99 51h25m-25 9h21m-19 11h24m-29 8h22" class="fine" opacity=".64"/></g><g transform="rotate(-13 83 74)"><rect x="49" y="28" width="73" height="96" rx="6" class="shadow"/><rect x="44" y="24" width="73" height="96" rx="6" class="st"/><rect x="53" y="34" width="55" height="59" rx="4" fill="#ffd8e6" stroke="#f3b4cb"/><path d="M81 78C49 59 69 48 81 60c12-12 32-1 0 18Z" fill="#ff83a7" stroke="#ad3962"/><path d="M60 106h45" class="fine" opacity=".35"/></g><path d="M27 33v17m-8-8h16m111 69v16m-8-8h16M118 9v14m-7-7h14" stroke="#b5406a" stroke-width="1.7"/></svg>';
const wishFilters={all:'全部',pending:'待实现',done:'已实现'};
const wishActions=(mode,id,txt,classes='')=>'<button type="button" class="'+classes+'" data-wish-'+mode+'="'+e(id)+'">'+txt+'</button>';
function wishMeta(r){
 const actor=actors.get(r.author_id)||'家庭成员';
 const dt=recordDay(r);
 return e(actor)+' 写下'+(dt?' · '+(r.rev>1&&!r.record_date?'更新于 ':'')+e(dt):'');
}
function wishPage(){
 const list=rows.filter(r=>r.kind==='wish'&&rowVisible(r)).sort((a,b)=>(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0));
 const pending=list.filter(r=>!r.data.done), done=list.filter(r=>r.data.done);
 const filters=Object.entries(wishFilters).map(([key,label])=>'<button type="button" data-wish-filter="'+key+'" aria-pressed="'+(wishFilter===key)+'">'+label+'</button>').join('');
 const band=(items,complete)=>{
   const blocks=items.map(r=>'<article class="wish-tile'+(complete?' wish-done':'')+'" data-record="'+e(r.id)+'"><span class="wish-mark">'+glyph(complete?'check':'wish')+'</span><div class="wish-copy"><h3>'+e(r.data.title||'心愿')+'</h3>'+(!complete&&r.data.note?'<p class="wish-note">'+e(r.data.note)+'</p>':'')+'<p class="wish-meta">'+wishMeta(r)+'</p></div><div class="wish-controls">'+(complete?'':'<button type="button" class="wish-fulfill" data-wish-fulfill="'+e(r.id)+'" aria-label="实现：'+e(r.data.title||'心愿')+'">'+glyph('check')+'<span>实现</span></button>')+'<button type="button" class="wish-more" data-wish-more="'+e(r.id)+'" aria-label="查看详情和操作：'+e(r.data.title||'心愿')+'">'+glyph('dots')+'</button></div></article>').join('');
   return '<section class="wish-band'+(complete?' done-band':'')+'" aria-labelledby="wish-'+(complete?'done':'pending')+'"><div class="wish-band-head"><h3 id="wish-'+(complete?'done':'pending')+'">'+(complete?'已经实现':'还想一起做')+'</h3><small>'+items.length+' 个心愿</small></div>'+(blocks||'<p class="wish-empty">'+(complete?'还没有已实现的心愿。':'没有待实现的心愿。可以写一个新的。')+'</p>')+'</section>';
 };
 return '<div class="wish-page"><section class="wish-hero" aria-labelledby="wish-hero-title"><p class="wish-kicker">我们的小小愿望</p><h2 id="wish-hero-title">心愿清单</h2><p class="wish-promise">不分年份，想一起做的事都留在这里。</p>'+wishArt+'<div class="wish-hero-actions"><div class="wish-counts"><span>'+pending.length+' 个待实现</span><span>'+done.length+' 个已实现</span></div><button type="button" data-wish-new class="wish-primary">'+glyph('plus')+'写个心愿</button></div></section><div class="wish-filters" role="group" aria-label="筛选心愿">'+filters+'</div>'+(wishFilter!=='done'?band(pending,false):'')+(wishFilter!=='pending'?band(done,true):'')+'</div>';
}
function clearWishSheet(){
 const sheet=$('wish-dialog');
 if(sheet.open)sheet.close();
 $('wish-dialog-main').replaceChildren();
 $('wish-dialog-title').textContent='';
 $('wish-feedback').textContent='';
 wishSheetId=null;
}
function closeWishSheet(){
 if(busy||(dirty&&!confirm('放弃未保存的编辑？')))return;
 const spot=sheetAnchor;dirty=false;editSnapshot=null;clearWishSheet();retireSheet();restoreAnchor(spot,true);
}
function showWishSheet(title,markup,id=null){
 const sheet=$('wish-dialog');
 wishSheetId=id;
 $('wish-dialog-title').textContent=title;
 $('wish-dialog-main').innerHTML=markup;
 $('wish-feedback').textContent='';
 if(!sheet.open){sheetAnchor=anchorInfo();pushSheet();sheet.showModal();}
}
function wishDetails(r){
 const statusText=r.data.done?'已实现':'待实现',id=r.id;
 showWishSheet(r.data.title||'心愿','<p class="wish-detail-state">'+statusText+'</p>'+(r.data.note?'<p class="wish-full-note">'+e(r.data.note)+'</p>':'')+attribution(r)+'<div class="wish-sheet-actions">'+wishActions('edit',id,'编辑心愿')+(r.data.done?wishActions('reopen',id,'恢复为待实现'):wishActions('fulfill',id,'标记为已实现'))+wishActions('delete',id,'删除心愿','wish-danger')+'</div>',id);
}
function wishForm(row=null){
 editSnapshot=row;dirty=false;
 const form='<form class="wish-form" data-form="wish"><label>想一起做什么？<input name="title" type="text" value="'+e(row?.data.title||'')+'" required maxlength="200" placeholder="写下一个想一起实现的心愿"></label><label>补充说明（选填）<textarea name="note" maxlength="3500" placeholder="比如想去的时间，或要带的东西">'+e(row?.data.note||'')+'</textarea></label><button class="wish-primary">保存心愿</button></form>';
 showWishSheet(row?'编辑心愿':'写个心愿',form,row?.id);
 // Let the user open the keyboard; don't hide the sheet behind it immediately.
 $('wish-dialog-title').focus({preventScroll:true});
}
function wishFocus(id=null){
 if(view!=='wish')return;
 const trigger=id?[...$('content').querySelectorAll('[data-wish-more]')].find(b=>b.dataset.wishMore===id):null;
 (trigger||$('content').querySelector('[data-wish-filter][aria-pressed=true]'))?.focus({preventScroll:true});
}
async function wishMutate(row,operation){
 if(busy)return;
 const stamp=epoch;let ok=false;
 const message={fulfill:'已实现，移到了回忆卡。',reopen:'已恢复为待实现。',delete:'已删除心愿。'}[operation];
 await work(async()=>{
   if(operation==='delete'){await api.remove(row);rows=rows.filter(r=>r.id!==row.id);}
   else put(await api.edit(row,{data:{...row.data,done:operation==='fulfill'}}));
   if(epoch!==stamp)return;
   ok=true;if($('wish-dialog').open){clearWishSheet();retireSheet();}
 },message);
 if(ok)wishFocus(row.id);
}
function wishClick(b){
 const d=b.dataset;
 if(d.wishFilter&&Object.hasOwn(wishFilters,d.wishFilter)){
   wishFilter=d.wishFilter;$('content').innerHTML=wishPage();wishFocus();return true;
 }
 if(b.hasAttribute('data-wish-new')){wishForm();return true;}
 for(const mode of ['more','edit','fulfill','reopen','delete','confirm','back']){
   const id=b.getAttribute('data-wish-'+mode);
   if(!id)continue;
   const r=rendered.get(id);
   if(!r||r.kind!=='wish'||!rowVisible(r))return true;
   if(mode==='more'||mode==='back')wishDetails(r);
   else if(mode==='edit')wishForm(r);
   else if(mode==='delete'){
     showWishSheet('确定删除这个心愿？','<p>删除后，家庭成员都看不到这条记录，且不能撤销。</p><div class="wish-sheet-actions">'+wishActions('back',id,'取消')+wishActions('confirm',id,'确认删除','wish-danger')+'</div>',id);
   }else if(mode==='confirm')void wishMutate(r,'delete');
   else if((mode==='fulfill'&&!r.data.done)||(mode==='reopen'&&r.data.done))void wishMutate(r,mode);
   return true;
 }
 return false;
}
const careArt='<svg class="care-art" viewBox="0 0 155 135" aria-hidden="true"><ellipse cx="93" cy="113" rx="46" ry="6" fill="#e49bb7" opacity=".25" stroke="none"/><g transform="rotate(9 101 65)"><path d="M68 54q0-12 12-12h46q12 0 12 12v23q0 12-12 12h-6l4 15-20-15H80q-12 0-12-12Z" fill="#dec7f8" stroke="#8d64a8"/><path d="M100 73c-16-8-7-18 0-12 6-7 15 2 0 12Z" fill="#f18db3" stroke="#ac527c"/></g><g transform="rotate(-9 67 49)"><path d="M28 34q0-12 12-12h52q12 0 12 12v23q0 12-12 12H62L38 85l5-16h-3q-12 0-12-12Z" fill="#ffc5d6" stroke="#ae5678"/><path d="M48 39h37m-37 10h26" stroke="#a95177" opacity=".75"/></g><path d="M116 17v15m-7-7h15M24 86v13m-6-6h12M139 104v13m-6-6h12" stroke="#a7608e"/></svg>';
const careLabels={all:'全部',todo:'待跟进',done:'已解决'};
const careTitle=r=>firstLine(r.data?.title)||firstLine(r.data?.issue)||'一条沟通记录';
const careBtn=(key,id,label,cls='')=>'<button type="button" class="'+cls+'" data-care-'+key+'="'+e(id)+'">'+label+'</button>';
const careStep=(label,value)=>'<div class="care-step"><strong>'+e(label)+'</strong><p>'+e(value||'还没记录')+'</p></div>';
function care(){
 const now=today(), records=familyRows().filter(r=>r.kind==='event'&&rowVisible(r));
 const follow=r=>isDate(r.data?.follow)?r.data.follow:'';
 const pending=records.filter(r=>!r.data?.done).sort((a,b)=>(follow(a)||'9999').localeCompare(follow(b)||'9999')||byDate(b,a));
 const done=records.filter(r=>r.data?.done).sort((a,b)=>(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0));
 const filters=Object.entries(careLabels).map(([key,label])=>'<button type="button" data-care-filter="'+key+'" aria-pressed="'+(careFilter===key)+'">'+label+'</button>').join('');
 const group=(name,caption,list,complete)=>{
   const cards=list.map(r=>{
     const who=actors.get(r.author_id)||'家庭成员', d=r.data||{},date=follow(r),same=date===now,late=date&&date<now;
     const title=e(careTitle(r));
     if(complete)return '<article class="care-card care-done" data-record="'+e(r.id)+'">'+careBtn('detail',r.id,'<span class="care-mark">'+glyph('check')+'</span><span class="care-copy"><strong>'+title+'</strong><small>'+e(who)+' 记录 · '+e(shortDate(r.record_date))+'</small></span><span class="care-tag">已解决</span>','care-done-button')+'</article>';
     const stamp=date?'<strong>'+Number(date.slice(8,10))+'</strong><small>'+Number(date.slice(5,7))+' 月</small>':'<small>待定</small>';
     const day=date?' aria-label="'+e('跟进日期：'+date)+'"':'';
     return '<article class="care-card'+(same||late?' care-urgent':'')+'" data-record="'+e(r.id)+'"><div class="care-card-head"><span class="care-date"'+day+'>'+stamp+'</span><div class="care-copy"><h3>'+title+'</h3><small>'+e(who)+' 记录 · '+e(d.level||'未填写情况')+'</small></div><span class="care-tag">'+(same?'今天跟进':late?'已过跟进日':date?'待跟进':'未约日期')+'</span></div><p class="care-next"><b>下一步</b><span>'+e(d.solution||'还没记录下一步')+'</span></p><div class="care-row-actions">'+careBtn('detail',r.id,'看原记录')+careBtn('follow',r.id,'记录跟进 '+glyph('arrow'))+'</div></article>';
   }).join('');
   return '<section class="care-group'+(complete?' care-history':'')+'" aria-labelledby="'+(complete?'care-resolved':'care-pending')+'"><div class="care-band-head"><h3 id="'+(complete?'care-resolved':'care-pending')+'">'+name+'</h3><small>'+caption+'</small></div><div class="care-deck">'+(cards||'<p class="care-empty">'+(complete?'没有已解决的记录。':'目前没有待跟进的记录。')+'</p>')+'</div></section>';
 };
 return '<div class="care-page"><section class="care-hero" aria-labelledby="care-hero-title"><p class="care-kicker">'+e(year)+' · 给彼此一点时间</p><h2 id="care-hero-title">沟通与关怀</h2><p class="care-promise">先听彼此的感受，再一起定下一步。</p>'+careArt+'<div class="care-hero-actions"><button type="button" class="care-primary" data-care-new>'+glyph('plus')+'记一次沟通</button><button type="button" class="care-guide" data-care-guide>三级关怀指南</button></div></section><div class="care-filters" role="group" aria-label="筛选沟通记录">'+filters+'</div>'+(careFilter!=='done'?group('待跟进','按跟进日期排序',pending,false):'')+(careFilter!=='todo'?group('已经解决','留着以后回看',done,true):'')+'</div>';
}
function clearCareSheet(){
 const sheet=$('care-dialog');
 if(sheet.open)sheet.close();
 $('care-dialog-main').replaceChildren();
 $('care-dialog-title').textContent='';$('care-feedback').textContent='';
 careSnapshot=null;
}
function closeCareSheet(){
 if(busy||(dirty&&!confirm('放弃未保存的编辑？')))return;
 const spot=sheetAnchor;dirty=false;editSnapshot=null;clearCareSheet();retireSheet();restoreAnchor(spot,true);
}
function showCareSheet(title,markup,row=null){
 careSnapshot=row;
 $('care-dialog-title').textContent=title;$('care-dialog-main').innerHTML=markup;$('care-feedback').textContent='';
 if(!$('care-dialog').open){sheetAnchor=anchorInfo();pushSheet();$('care-dialog').showModal();}
 $('care-dialog-title').focus({preventScroll:true});
}
function careDetails(r){
 const d=r.data;
 showCareSheet(careTitle(r),'<p class="care-sheet-note">'+e(shortDate(r.record_date))+' · '+e(d.level)+(d.done?' · 已解决':' · 待跟进')+'</p>'+careStep('当时的感受',d.issue)+careStep('约好的下一步',d.solution)+(d.care?careStep('陪伴安排',d.care):'')+careStep('沟通结果',d.result)+'<p class="care-sheet-note">跟进日期：'+e(isDate(d.follow)?d.follow:'未约日期')+'</p>'+attribution(r)+'<div class="care-sheet-actions">'+careBtn('edit',r.id,'编辑记录')+(d.done?careBtn('reopen',r.id,'恢复待跟进'):careBtn('follow',r.id,'记录跟进','care-primary'))+careBtn('delete',r.id,'删除记录','care-danger')+'</div>',r);
}
function careForm(r=null){
 editSnapshot=r;dirty=false;
 const existing={record_date:defaultDate(),...r?.data};if(r)existing.record_date=r.record_date;
 const fields=conf.event.fields.map(([n,l,t,q,o])=>input(n,l,t,existing[n],q,o));
 showCareSheet(r?'编辑沟通记录':'记一次沟通','<form class="care-form" data-care-form="entry" data-form="event">'+fields[0]+'<div class="fields">'+fields[1]+fields[2]+'</div>'+fields[3]+fields[4]+fields[5]+fields[6]+fields[7]+'<button class="care-primary">保存沟通记录</button></form>',r);
}
function careFollow(r){
 dirty=false;
 showCareSheet('记录跟进','<p class="care-sheet-note">'+e(careTitle(r))+'</p><form class="care-form" data-care-form="follow">'+input('result','这次聊得怎么样？','textarea',r.data.result)+input('follow','下次跟进（可选）','date',r.data.follow)+'<div class="care-sheet-actions"><button value="pending">保存并继续跟进</button><button class="care-primary" value="resolved">标为已解决</button></div></form>',r);
}
function careFocus(id=null){
 if(view!=='care')return;
 const el=id?[...$('content').querySelectorAll('[data-care-detail]')].find(b=>b.dataset.careDetail===id):null;
 (el||$('content').querySelector('[data-care-filter][aria-pressed=true]'))?.focus({preventScroll:true});
}
async function careMutation(row,mode){
 const stamp=epoch;let ok=false;
 await work(async()=>{
   if(mode==='delete'){await api.remove(row);if(epoch===stamp)rows=rows.filter(r=>r.id!==row.id);}
   else put(await api.edit(row,{data:{...row.data,done:false}}));
   if(epoch!==stamp)return;
   ok=true;if($('care-dialog').open){clearCareSheet();retireSheet();}
 },mode==='delete'?'已删除沟通记录。':'已恢复为待跟进。');
 if(ok)careFocus(row.id);
}
function careClick(b){
 const d=b.dataset;
 if(d.careFilter&&Object.hasOwn(careLabels,d.careFilter)){
   careFilter=d.careFilter;$('content').innerHTML=care();careFocus();return true;
 }
 if(b.hasAttribute('data-care-new')){careForm();return true;}
 if(b.hasAttribute('data-care-guide')){
   showCareSheet('三级关怀指南','<p class="care-sheet-note">先听对方真正需要什么，再解决问题。旅行和礼物不代替沟通。关怀程度是行动参考，不给任何人打分。</p>'+levels.map(([label,when,body],i)=>careStep('0'+(i+1)+' · '+label+' · '+when,body)).join(''));
   return true;
 }
 for(const mode of ['detail','edit','follow','reopen','delete','confirm']){
   const id=b.getAttribute('data-care-'+mode);if(!id)continue;
   const r=rendered.get(id);
   if(!r||r.kind!=='event'||r.plan_year!==year||!rowVisible(r))return true;
   if(mode==='detail')careDetails(r);
   else if(mode==='edit')careForm(r);
   else if(mode==='follow'&&!r.data.done)careFollow(r);
   else if(mode==='reopen'&&r.data.done)void careMutation(r,'reopen');
   else if(mode==='delete')showCareSheet('确定删除这条沟通记录？','<p class="care-sheet-note">家庭成员将无法再查看这条记录，且不能撤销。</p><div class="care-sheet-actions">'+careBtn('detail',id,'取消')+careBtn('confirm',id,'确认删除','care-danger')+'</div>',r);
   else if(mode==='confirm'&&careSnapshot?.id===id)void careMutation(careSnapshot,'delete');
   return true;
 }
 return false;
}
function report(){
 const s=metrics(rows,year,month), r=familyRows();
 const report=['event','activity','wish','photo'].map(k=>[conf[k].title,k==='photo'?r.filter(x=>x.kind===k).length:r.filter(x=>x.kind===k&&x.data.done).length]);
 return stats()+section(year+' 年幸福回顾','<div class="report-grid">'+report.map(([k,v])=>'<div><small>'+e(k)+'</small><strong>'+v+'</strong></div>').join('')+'</div><p>全年计划预算 '+fmt(s.planned)+'，实际支出 '+fmt(s.spent)+'，待跟进 '+s.pending+' 件。已完成打卡 '+r.filter(x=>x.kind==='month').reduce((n,x)=>n+tasks.filter((_,i)=>x.data.checks?.[i]).length,0)+' 项。</p><div class="actions"><button class="quiet" data-print>打印 / 保存 PDF</button></div>');
}
function backup(){
 return section('历史备份与迁移','<p>备份包含当前账号可见的全部年份；自己的私密惊喜也会写入备份，请勿上传到公开仓库或转发。</p><p>两人请分别保管各自备份。旧版请使用「导出全部记录 JSON」。导入只补缺项，不覆盖云端原记录；旧版日常小惊喜默认仅导入账号可见。照片可选纳入备份。</p><div class="actions"><button data-export>导出数据</button><button class="quiet" data-export="full">导出数据和照片</button></div><form data-form="import"><label>选择 JSON 备份<input type="file" name="backup" required accept=".json,application/json"></label><button>预检并导入</button></form>','no-print');
}
const preferenceNames={
 plan_changes:['计划、约会与出游变更',true],care:['沟通与关怀',true],date_changes:['生日与纪念日变更',true],
 fund:['幸福基金',false],checkin:['陪伴打卡',false],album:['幸福相册',false],wishes:['心愿清单',false],surprise:['我自己的私密惊喜',true],mood_care:['共享心情与关怀',true],talk:['每周谈心与后续行动',true],
 plan_3d:['计划提前 3 天',true],plan_1d:['计划提前 1 天',true],plan_today:['计划当天',true],plan_1h:['计划提前 1 小时（需填写时间）',true],
 date_7d:['纪念日提前 7 天',true],date_3d:['纪念日提前 3 天',true],date_1d:['纪念日提前 1 天',true],date_today:['纪念日当天',true]
};
const noticeCategory={mood:'今日心情',talk:'每周夫妻谈心',plans:'计划',care:'沟通与关怀',dates:'生日与纪念日',fund:'幸福基金',checkin:'陪伴打卡',album:'相册',wishes:'心愿',surprise:'你的私密惊喜'};
const noticeVerb={created:'新增了',edited:'更新了',removed:'移除了',completed:'完成了',rescheduled:'改期了：',followed:'补充了跟进：',checked:'更新了',shared:'分享了'};
function noticeTitle(n){
 if(n.category==='period')return n.verb==='period_self'&&/^[1-7]$/.test(n.milestone)?'经期提醒：距离预估提醒基准还有 '+n.milestone+' 天。':'经期提醒：这几天可以多关心一下对方。';
 if(n.verb==='due')return n.milestone==='care_today'?'今天有待跟进事项':(n.category==='surprise'?'仅自己可见 · ':'')+(preferenceNames[n.milestone]?.[0]||'事项到期');
 const who=actors.get(n.actor_id)||'另一位家庭成员';
 if(n.category==='mood')return n.verb==='mood_reply'||n.verb==='mood_response'?who+'给了你一个暖心回应':who+'分享了今天的心情';
 if(n.category==='talk')return n.verb==='talk_ready'?'你们都已分享，可以看彼此的回答了':n.verb==='talk_due'?'给彼此留一点谈心时间':n.verb==='talk_action_due'?'有一件谈心后续行动到期':'每周谈心有更新';
 if(n.category==='album'&&n.verb==='created')return who+'上传了 '+n.items+' 张照片';
 if(n.verb==='completed'&&n.category==='care')return who+'标记了一条沟通记录为已解决';
 return who+noticeVerb[n.verb]+(noticeCategory[n.category]||'记录');
}
const noticeView={mood:'mood',talk:'talk',plans:'activity',care:'care',dates:'anniversary',fund:'expense',checkin:'plan',album:'photo',wishes:'wish',surprise:'surprise'};
function messageInbox(){
 if(!noticeOK)return section('站内消息','<p class="muted">暂时无法加载消息，可以稍后同步重试。底栏「待办」仍可查看。</p>');
 const list=notices.map(n=>{
   const target=rendered.get(n.entry_id);
   const dt=new Date(n.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
   return '<li class="reminder-item"><div><div class="reminder-meta">'+e(dt)+(n.read_at?'':' <span class="tag">未读</span>')+'</div><strong>'+e(noticeTitle(n))+'</strong></div><button class="quiet" type="button" data-notice="'+e(n.id)+'">'+(target||['album','talk','mood'].includes(n.category)?'查看':n.read_at?'打开模块':'标为已读')+'</button></li>';
 }).join('');
 return section('站内消息',(noticeUnread?'<p>'+e(noticeUnread)+' 条未读 <button type="button" class="quiet" data-notice-all>全部标为已读</button></p>':'')+(list?'<ul class="list reminder-list">'+list+'</ul><p class="muted">显示最新 50 条消息。</p>':'<p class="muted">还没有新消息。</p>'));
}
function todo(){
 const ref=today(),visible=rows.filter(rowVisible);
 const items=reminderItems(visible,ref);
 for(const row of visible)if(row.kind==='activity'&&!row.data?.done&&isDate(row.record_date)&&row.record_date<ref){
   items.push({row,day:row.record_date,label:row.data?.type||'活动计划',overdue:true});
 }
 items.sort((a,b)=>a.day.localeCompare(b.day)||a.row.id.localeCompare(b.row.id));
 const card=({row,day,label})=>{
   const d=row.data||{},title=row.private?'自己的秘密惊喜':row.kind==='event'?'有一件沟通记录待跟进':d.title||d.plan||label;
   return '<li class="todo-item"><div><div class="reminder-meta">'+e(day.slice(0,4)===ref.slice(0,4)?shortDate(day):day)+' · '+e(label)+(row.private?' <span class="tag">仅自己</span>':'')+'</div><strong>'+e(title)+'</strong></div><button type="button" class="quiet" data-jump="'+e(row.id)+'">查看</button></li>';
 };
 const group=(label,key,list,blank)=>'<section class="surface todo-group" data-todo-group="'+key+'"><div class="period-row"><h2>'+label+'</h2><span class="badge-soft">'+list.length+' 项</span></div>'+(list.length?'<ul class="list">'+list.map(card).join('')+'</ul>':'<p class="muted">'+blank+'</p>')+'</section>';
 const inter=interactionPreview(), hasTalk=!inter.unread&&inter.text;
 return '<div class="todo-page"><div class="period-row todo-intro"><p class="muted">这里只放要做的事，消息在右上角铃铛里。</p><button type="button" class="quiet" data-quick="activity">安排活动</button></div>'
   +group('今天','today',items.filter(x=>x.day===ref),'今天没有到期事项。')
   +group('未来 7 天','soon',items.filter(x=>x.day>ref),'未来 7 天没有到期事项。')
   +group('逾期未完成','late',items.filter(x=>x.overdue).reverse(),'没有逾期事项。')
   +(hasTalk?'<button class="plan-fund-jump" type="button" data-go="talk"><span><strong>每周夫妻谈心</strong><small>'+e(inter.text)+'</small></span><span aria-hidden="true">›</span></button>':'')+'</div>';
}
function rootView(){
 if(['todo','plan','activity','surprise'].includes(view))return 'todo';
 if(Object.hasOwn(interactionLoaders,view))return 'home';
 if(view==='data')return 'data';
 if(view==='reminders')return 'reminders';
 return view==='home'?'home':'recent';
}
function disposeInteraction(){
 const current=activeInteraction;
 activeInteraction=null;interactionDirty=false;
 if(current){current.controller.abort();try{current.dispose?.();}catch{}}
 const host=$('interaction-panel');host.hidden=true;host.replaceChildren();
}
function drawInteraction(name){
 const host=$('interaction-panel');
 if(!Object.hasOwn(interactionLoaders,name)){disposeInteraction();return;}
 if(activeInteraction?.name===name)return;
 disposeInteraction();host.hidden=false;
 const scope={name,controller:new AbortController()};activeInteraction=scope;
 const div=document.createElement('div');host.append(div);
 div.textContent='正在打开…';
 const valid=()=>activeInteraction===scope&&!scope.controller.signal.aborted;
 const ctx={rpc:api.interactionRpc,sharedMoods:m=>valid()?api.sharedMoodMonth(family.id,m):Promise.resolve([]),user:api.getUser(),family,actors,signal:scope.controller.signal,
   initial:interactionInitial,go:(name,opts)=>{if(valid())go(name,opts);},
   refresh:()=>valid()?sync({quiet:true}):Promise.resolve(),
   status:(message,error)=>{if(valid())status(message,error);},
   setDirty:value=>{if(valid())interactionDirty=Boolean(value);},
   moodPhoto:api.moodPhoto,
   onBack:fn=>{if(valid())scope.back=typeof fn==='function'?fn:null;},
   openSubpage:()=>{if(valid()&&!scope.subpage&&history.state?.familyNav===navRun&&!history.state?.subpage){
     scope.subpage=true;history.pushState({...navState(),subpage:true},'');
   }},
   closeSubpage:()=>{
     if(valid()&&scope.subpage&&history.state?.subpage&&history.state?.familyNav===navRun)history.back();
   }
 };
 interactionInitial=null;
 void interactionLoaders[name]().then(async module=>{
   if(!valid())return;
   div.replaceChildren();const dispose=await module.mount(div,ctx);
   if(typeof dispose==='function'){if(valid())scope.dispose=dispose;else dispose();}
 }).catch(()=>{if(valid()){div.textContent='这个功能暂时无法打开。请检查网络，然后关闭并重新打开。';}});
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
 if(startPush){void refreshPush();void refreshPreferences();}
 if(view!=='data'){$('account-panel').hidden=true;$('change-password').reset();}
 rendered=new Map(rows.map(x=>[x.id,x]));
 const item=features.find(([id])=>id===view)|| (Object.hasOwn(extraViews,view)?[view,extraViews[view]]:null)|| (Object.hasOwn(interactionTitles,view)?[view,interactionTitles[view]]:null);
 $('home-overview').hidden=view!=='home';
 if(view==='home')$('home-overview').innerHTML=home(); else { $('home-overview').replaceChildren(); badge(reminderItems(rows)); }
 document.body.dataset.panel=view;
 $('feature-area').hidden=!item;
 if(item)$('feature-title').textContent=item[1];
 $('close-feature').textContent=navFrames.get(navFrames.get(navKey)?.parent)?.view==='home'||!navFrames.get(navKey)?.parent?'‹ 返回首页':'‹ 返回上一页';
 const panel=({plan,care,journal,recent,todo,activity:()=>recordSection('activity'),surprise:()=>section('只属于自己的惊喜','<p>这个入口新建的惊喜只对你可见；另一位家庭成员不会看到它的内容或提醒。</p>')+recordSection('activity',{filter:r=>r.private&&r.author_id===api.getUser()?.id}),expense:fundPage,wish:wishPage,anniversary:()=>recordSection('anniversary'),photo:()=>recordSection('photo'),reminders:messageInbox,report,backup})[view];
 $('content').innerHTML=panel?panel():'';
 if(wishSheetId&&!rendered.has(wishSheetId)&&!editSnapshot)clearWishSheet();
 if(careSnapshot&&!rendered.has(careSnapshot.id)&&!editSnapshot&&!dirty)clearCareSheet();
 drawInteraction(view);

}
const extraViews={journal:'幸福记录',todo:'待办',recent:'最近记录'};
const anchorSelectors='[data-plan-mode],[data-plan-check],[data-plan-edit],[data-fund-month],[data-budget-open],[data-plan-all],[data-plan-done],[data-expense-range],[data-record],[data-jump],[data-notice],[data-go],[data-quick],[data-entry-new]';
const anchorAttrs=['planMode','planCheck','planEdit','fundMonth','budgetOpen','planAll','planDone','expenseRange','record','jump','notice','go','quick','entryNew'];
let navRun=0,navKey=0,navSequence=0;
const navFrames=new Map();
function pageScope(){return $(view==='home'?'home-overview':'feature-area');}
function anchorInfo(){
 const active=document.activeElement?.closest(anchorSelectors);
 const scope=pageScope();
 const anchor=active&&scope.contains(active)?active:[...scope.querySelectorAll(anchorSelectors)].find(node=>{
   const r=node.getBoundingClientRect();return r.height>0&&r.top>=55&&r.top<innerHeight-55;
 });
 if(!anchor)return {y:scrollY};
 const key=anchorAttrs.find(k=>anchor.dataset[k]!==undefined);
 const jumps=key==='jump'?[...scope.querySelectorAll('[data-jump]')]:[],at=jumps.indexOf(anchor);
 const nearby=at<0?[]:[jumps[at+1]?.dataset.jump,jumps[at-1]?.dataset.jump].filter(Boolean);
 return {y:scrollY,key,value:anchor.dataset[key],nearby,top:anchor.getBoundingClientRect().top};
}
function restoreAnchor(a,focus=false){
 if(!a)return;
 const scope=pageScope();
 const nodes=a.key?[...scope.querySelectorAll(anchorSelectors)]:[];
 const node=[a.value,...(a.nearby||[])].filter(v=>v!==undefined).map(v=>nodes.find(n=>n.dataset[a.key]===v&&n.getBoundingClientRect().height)).find(Boolean);
 window.scrollTo({top:node?scrollY+node.getBoundingClientRect().top-a.top:a.y,behavior:'instant'});
 if(focus)(node?.matches('button')?node:node?.querySelector('summary,button')||scope.querySelector('[aria-pressed=true],h2[tabindex]'))?.focus({preventScroll:true});
}
function rememberFrame(){
 const frame=navFrames.get(navKey);if(!frame)return;
 Object.assign(frame,{view,year,month,journalFilter,wishFilter,careFilter,recentFilter,planMode,planAll,budgetOpen,expenseRange,anchor:anchorInfo()});
}
function navState(sheet=false){return {familyNav:navRun,key:navKey,sheet};}
function resetFrames(){
 history.scrollRestoration='manual';navRun++;navKey=++navSequence;navFrames.clear();navFrames.set(navKey,{parent:0});
 rememberFrame();history.replaceState(navState(),'');
}
function pushFrame(){
 const parent=navKey;navKey=++navSequence;navFrames.set(navKey,{parent});
 rememberFrame();history.pushState(navState(),'');
}
function pushSheet(){if(!history.state?.sheet&&history.state?.familyNav===navRun)history.pushState(navState(true),'');}
function retireSheet(){if(history.state?.sheet&&history.state?.familyNav===navRun)history.back();}
function anySheet(){return ['wish','care','entry'].some(k=>$(k+'-dialog').open);}
function captureAndLeave(){rememberFrame();return leave();}
window.addEventListener('popstate',event=>{
 if(!family)return;
 const to=event.state;
 if(to?.familyNav!==navRun||!navFrames.has(to.key))return;
 if(to.key===navKey){
   const scope=activeInteraction;
   if(scope?.subpage&&!to.subpage){
     if(scope.back?.()===false){history.forward();return;}
     scope.subpage=false;
     return;
   }
   if(to.subpage&&!scope?.subpage){history.replaceState(navState(),'');return;}
   if(!to.sheet&&anySheet()){
     if(busy||(dirty&&!confirm('放弃未保存的编辑？'))){history.forward();return;}
     const spot=sheetAnchor;dirty=false;editSnapshot=null;clearWishSheet();clearCareSheet();clearEntrySheet();restoreAnchor(spot,true);
   }else if(to.sheet&&!anySheet())history.replaceState(navState(),'');
   return;
 }
 if(!captureAndLeave()){if(to.key<navKey)history.forward();else history.back();return;}
 navKey=to.key;
 const f=navFrames.get(navKey);
 ({view,year,month,journalFilter,wishFilter,careFilter,recentFilter,planMode,planAll,budgetOpen,expenseRange}=f);
 quickKind='';render();restoreAnchor(f.anchor,true);
 if(to.sheet)history.replaceState(navState(),'');
});
let sheetAnchor=null,entryKind='',planEdit=null;
function openEntrySheet(kind,row=null){
 if(!$('entry-dialog').open){sheetAnchor=anchorInfo();pushSheet();}
 entryKind=kind;editSnapshot=row;dirty=false;
 $('entry-dialog-title').textContent=row?'编辑记录':conf[kind].heading;
 $('entry-feedback').textContent='';$('entry-dialog-main').innerHTML=recordForm(kind);
 $('entry-dialog').showModal();$('entry-dialog-title').focus({preventScroll:true});
}
const planEditLabels={text:'编辑本月安排',reflection:'写本月回顾','budget-year':'修改全年预算','budget-month':'修改月度分配'};
function openPlanEditor(mode){
 if(!Object.hasOwn(planEditLabels,mode))return;
 const isYear=mode==='budget-year', id=isYear?yearId(year):monthId(year,month);
 const original=rendered.get(id);
 const r=original||(isYear?yearDefault():monthDefault(month));
 const amount=mode.startsWith('budget-');
 sheetAnchor=anchorInfo();pushSheet();entryKind='plan-editor';dirty=false;
 planEdit={mode,year,month,original,row:r,id};
 $('entry-dialog-title').textContent=planEditLabels[mode];
 const field=amount?'<label>金额（元）<input name="amount" type="number" min="0" max="999999999.99" step="0.01" inputmode="decimal" value="'+e(r.amount_cents/100)+'" required></label>':input(mode,mode==='text'?'主题与安排':'本月回顾','textarea',r.data[mode]);
 $('entry-feedback').textContent='';
 $('entry-dialog-main').innerHTML='<form data-form="plan-editor">'+field+'<div class="actions"><button>保存</button><button type="button" class="quiet" data-cancel>取消</button></div></form>';
 $('entry-dialog').showModal();$('entry-dialog-title').focus({preventScroll:true});
}
async function savePlanFields(snapshot,patch){
 const {row,original,id,year:y,month:m}=snapshot,kind=id===yearId(y)?'year':'month';
 put(original?await api.edit(original,patch):await api.add({family_id:family.id,id,kind,plan_year:y,plan_month:kind==='month'?m:null,amount_cents:row.amount_cents,data:row.data,...patch}));
}
function changeCheck(index){
 const id=monthId(year,month),original=rendered.get(id),row=original||monthDefault(month);
 const snap={row,original,id,year,month};
 const next={...row.data};
 if(index===null)next.done=!next.done;
 else next.checks=tasks.map((_,i)=>i===index?!row.data.checks?.[i]:Boolean(row.data.checks?.[i]));
 void work(()=>savePlanFields(snap,{data:next}),'已保存本月进度。');
}
function clearEntrySheet(){
 if($('entry-dialog').open)$('entry-dialog').close();
 planEdit=null;$('entry-dialog-title').textContent='';$('entry-feedback').textContent='';$('entry-dialog-main').replaceChildren();entryKind='';
}
function closeEntrySheet(){
 if(busy||(dirty&&!confirm('放弃未保存的编辑？')))return;
 const spot=sheetAnchor;
 dirty=false;editSnapshot=null;clearEntrySheet();retireSheet();restoreAnchor(spot,true);
}
function leave(){
 if((dirty||editSnapshot||interactionDirty)&&!confirm('放弃未保存的编辑？'))return false;
 dirty=false;editSnapshot=null;interactionDirty=false;clearWishSheet();clearCareSheet();clearEntrySheet();return true;
}
function go(to,{quick=false,initial=null,newMonth=null,manage=false}={}){
 if(busy||!captureAndLeave())return;
 const previous=view;if(newMonth)month=newMonth;
 if(to==='plan'&&previous!==to){planMode='month';planAll=false;}
 if(to==='expense'){if(previous!==to)expenseRange='month';budgetOpen=manage;}
 const linked=to==='activity'&&initial?.entryId?find(initial.entryId):null;
 if(linked&&!rowVisible(linked))return;
 if(linked){
   year=linked.plan_year;
   to=linked.private?'surprise':'activity';
   initial=null;
 }
 if(initial&&activeInteraction?.name===to)disposeInteraction();
 interactionInitial=initial;view=to;quickKind=quick?to:'';if(to==='reminders')markRemindersRead();if(previous!==to||linked||newMonth)pushFrame();render();
 if(linked){
   const card=[...$('content').querySelectorAll('[data-record]')].find(el=>el.dataset.record===linked.id);
   if(card){openCard(card);return;}
 }
 if(to==='home')window.scrollTo({top:0,behavior:'instant'});
 else {
   $('feature-area').scrollIntoView({block:'start',behavior:'instant'});
   $('feature-title').focus({preventScroll:true});
 }
 if(quick&&to==='care')careForm();else if(quick&&conf[to])openEntrySheet(to);

}
async function work(task,msg,{refresh=true}={}){
 if(busy)return;busy=true;readSequence++;
 const stamp=epoch,at=navKey,anchor=anySheet()?sheetAnchor:anchorInfo();
 document.querySelectorAll('#app button,#app select').forEach(x=>x.disabled=true);
 status('正在处理…');
 try{
  const result=await task();
  if(stamp!==epoch)return;
  if(refresh){busy=false;dirty=false;editSnapshot=null;quickKind='';render();await sync({force:true,quiet:true});if(at===navKey)restoreAnchor(anchor,true);}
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
 if(k==='plan-editor'&&planEdit){
   const snap=planEdit;const mode=snap.mode;
   return savePlanFields(snap,mode.startsWith('budget-')?{amount_cents:toCents(f.get('amount'))}:{data:{...snap.row.data,[mode]:txt(f,mode)}});
 }
 const before=editSnapshot?.kind===k?editSnapshot:null;
 const spec=conf[k], d={...before?.data};
 for(const [name,label,type,required] of spec.fields){
   if(['record_date','amount','private','photo'].includes(name))continue;
   const v=txt(f,name);
   if(required&&!v)throw new Error(label+'不能为空。');
   if(type==='time'&&v&&!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v))throw new Error('开始时间格式不正确。');
   if(type==='date'&&v&&!isDate(v))throw new Error(label+'格式不正确。');
   d[name]=v;
 }
 const date=['event','activity','expense','photo'].includes(k)?txt(f,'record_date'):null;
 if(date!==null&&!isDate(date,y))throw new Error('记录日期须属于当前计划年份。请先切换年份。');
 const amount=['activity','expense'].includes(k)?toCents(f.get('amount')):0;
 if(k==='expense'&&!amount)throw new Error('支出必须大于 0。');
 const secret=k==='activity'&&(view==='surprise'||f.has('private')||(before?.author_id!==ctx.user&&Boolean(before?.private)));
 const r={id:before?.id||crypto.randomUUID(),family_id:ctx.family,kind:k,plan_year:y,record_date:date,private:secret,amount_cents:amount,data:d};
 const saved=before?await api.edit(before,recordPatch(k,r)):k==='photo'?await upload(r,await f.get('photo').arrayBuffer(),ctx):await api.add(r);
 put(saved);return saved;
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
const careDialog=$('care-dialog');
$('care-close').innerHTML=glyph('close');
$('care-close').addEventListener('click',closeCareSheet);
careDialog.addEventListener('cancel',event=>{event.preventDefault();closeCareSheet();});
careDialog.addEventListener('click',event=>{
 const b=event.target.closest('button');if(b&&!busy&&view==='care')careClick(b);
});
careDialog.addEventListener('input',event=>{if(event.target.closest('form'))dirty=true;});
careDialog.addEventListener('submit',async event=>{
 event.preventDefault();if(busy||view!=='care')return;
 const form=event.target,fields=new FormData(form),mode=form.dataset.careForm,row=careSnapshot;
 const next=txt(fields,'follow'), resolved=event.submitter?.value==='resolved';
 if(mode==='follow'&&(!row||row.data.done))return;
 if(next&&!isDate(next)){status('跟进日期格式不正确。',true);return;}
 const stamp=epoch;let ok=false;
 await work(async()=>{
   if(mode==='follow')put(await api.edit(row,{data:{...row.data,result:txt(fields,'result'),follow:next,done:resolved}}));
   else await saveForm(form,fields);
   if(epoch!==stamp)return;
   if(!row&&careFilter==='done')careFilter='todo';
   ok=true;if($('care-dialog').open){clearCareSheet();retireSheet();}
 },mode==='entry'?'沟通记录已保存。':resolved?'已标为已解决。':'跟进已保存。');
 if(ok)careFocus(row?.id);
});
const wishDialog=$('wish-dialog');
$('wish-close').innerHTML=glyph('close');
$('wish-close').addEventListener('click',closeWishSheet);
wishDialog.addEventListener('cancel',event=>{event.preventDefault();closeWishSheet();});
wishDialog.addEventListener('click',event=>{
 const b=event.target.closest('button');
 if(b&&!busy&&view==='wish')wishClick(b);
});
wishDialog.addEventListener('input',event=>{if(event.target.closest('form'))dirty=true;});
wishDialog.addEventListener('submit',async event=>{
 event.preventDefault();
 if(busy||view!=='wish')return;
 const form=event.target,fields=new FormData(form),id=editSnapshot?.id;
 const stamp=epoch;let ok=false;
 await work(async()=>{
   await saveForm(form,fields);
   if(epoch!==stamp)return;
   ok=true;
   if(!id&&wishFilter==='done')wishFilter='pending';
   clearWishSheet();retireSheet();
 },'心愿已保存到云端。');
 if(ok)wishFocus(id);
});
const entryDialog=$('entry-dialog');
$('entry-close').innerHTML=glyph('close');
$('entry-close').addEventListener('click',closeEntrySheet);
entryDialog.addEventListener('cancel',event=>{event.preventDefault();closeEntrySheet();});
entryDialog.addEventListener('click',event=>{if(event.target.closest('[data-cancel]'))closeEntrySheet();});
entryDialog.addEventListener('input',event=>{if(event.target.closest('form'))dirty=true;});
entryDialog.addEventListener('change',event=>{if(event.target.matches('input[type=file]'))dirty=true;});
entryDialog.addEventListener('submit',async event=>{
 event.preventDefault();if(busy||!entryKind)return;
 const form=event.target,fields=new FormData(form),stamp=epoch,originFrame=navKey;
 let id=null;
 await work(async()=>{
   const saved=await saveForm(form,fields);
   if(epoch!==stamp)return;
   if(saved?.kind==='expense'&&view==='expense'&&expenseRange==='month'&&saved.record_date)month=Number(saved.record_date.slice(5,7));
   id=saved?.id||null;clearEntrySheet();retireSheet();
 },'已保存到云端。');
 if(id&&epoch===stamp&&navKey===originFrame){
   const card=[...$('content').querySelectorAll('[data-record]')].find(el=>el.dataset.record===id);
   if(card){card.scrollIntoView({block:'center',behavior:'instant'});card.focus({preventScroll:true});}
 }
});
$('content').addEventListener('change',event=>{
 if(!busy&&event.target.matches('[data-pick-month]')){
   month=Number(event.target.value);expenseRange='month';render();
   $('content').querySelector('[data-pick-month]')?.focus({preventScroll:true});
 }
});
$('content').addEventListener('input',event=>{if(event.target.closest('form')&&event.target.type!=='file')dirty=true;});
$('content').addEventListener('submit',event=>{
 event.preventDefault();
 const form=event.target.closest('form[data-form]');
 if(form){const fields=new FormData(form);void work(()=>saveForm(form,fields),'已保存到云端。');}
});
function openCard(card){
 if(!card)return;
 const detail=card.querySelector('details');
 if(detail){openCards.add(detail.dataset.cardKey);detail.open=true;}
 card.scrollIntoView({block:'center',behavior:motion()});card.focus({preventScroll:true});
}
function jump(id){
 const row=rendered.get(id);
 if(!row||!rowVisible(row)||busy||!captureAndLeave())return;
 if(!['anniversary','wish'].includes(row.kind))year=row.plan_year;if(row.plan_month)month=row.plan_month;else if(row.kind==='expense'&&row.record_date)month=Number(row.record_date.slice(5,7));
 view=row.kind==='activity'&&row.private?'surprise':({event:'care',activity:'activity',anniversary:'anniversary',expense:'expense',wish:'wish',photo:'photo',year:'expense',month:'plan'})[row.kind];
 if(!view)return;
 if(view==='wish')wishFilter='all';
 if(view==='care')careFilter='all';
 if(view==='expense'){expenseRange='month';budgetOpen=row.kind==='year';}
 if(view==='plan'){planMode='month';planAll=false;}
 quickKind='';pushFrame();render();
 if(view==='care'){
   const trigger=[...$('content').querySelectorAll('[data-care-detail]')].find(b=>b.dataset.careDetail===id);
   trigger?.scrollIntoView({block:'center',behavior:'auto'});trigger?.focus({preventScroll:true});
   careDetails(row);return;
 }
 if(view==='wish'){
   const trigger=[...$('content').querySelectorAll('[data-wish-more]')].find(b=>b.dataset.wishMore===id);
   trigger?.scrollIntoView({block:'center',behavior:'auto'});trigger?.focus({preventScroll:true});
   wishDetails(row);
   return;
 }
 const card=[...$('content').querySelectorAll('[data-record]')].find(el=>el.dataset.record===row.id);
 if(card)openCard(card);
 else $('feature-area').scrollIntoView({block:'start',behavior:motion()});
}
$('content').addEventListener('toggle',event=>{
 const d=event.target;
 if(!d.matches('details[data-card-key]')||!d.isConnected)return;
 if(d.open)openCards.add(d.dataset.cardKey);else openCards.delete(d.dataset.cardKey);
},true);
$('content').addEventListener('click',event=>{
 const b=event.target.closest('button');
 if(!b||busy)return;
 const d=b.dataset;
 const restoreControl=()=>{const a=anchorInfo();render();restoreAnchor(a,true);};
 if(d.planEdit){openPlanEditor(d.planEdit);return;}
 if(d.planMode){planMode=d.planMode;restoreControl();return;}
 if(b.hasAttribute('data-plan-all')){planAll=!planAll;restoreControl();return;}
 if(d.planCheck!==undefined){changeCheck(Number(d.planCheck));return;}
 if(b.hasAttribute('data-plan-done')){changeCheck(null);return;}
 if(b.hasAttribute('data-budget-open')){budgetOpen=!budgetOpen;restoreControl();return;}
 if(d.fundMonth){month=Number(d.fundMonth);expenseRange='month';restoreControl();return;}
 if(b.hasAttribute('data-expense-range')){expenseRange=expenseRange==='all'?'month':'all';restoreControl();return;}
 if(view==='recent'&&Object.hasOwn(recentLabels,b.dataset.recentFilter)){recentFilter=b.dataset.recentFilter;$('content').innerHTML=recent();$('content').querySelector('[data-recent-filter][aria-pressed=true]')?.focus({preventScroll:true});return;}
 if(view==='wish'&&wishClick(b))return;
 if(view==='care'&&careClick(b))return;
 if(b.dataset.entryNew&&conf[b.dataset.entryNew]){openEntrySheet(b.dataset.entryNew);return;}
 if(b.hasAttribute('data-cancel')){if(leave())render();return;}
 if(b.hasAttribute('data-notice-all')){
   void work(()=>api.markNotices(notices.map(n=>n.created_at).sort().at(-1)),'已标记为已读。');return;
 }
 if(b.dataset.notice){
   const n=notices.find(x=>x.id===b.dataset.notice);
   if(!n)return;
   if(!n.read_at)void api.markNotice(n.id).then(()=>sync({quiet:true})).catch(()=>status('无法标记已读，请重试。',true));
   if(n.entry_id&&rendered.has(n.entry_id))b.dataset.jump=n.entry_id;
   else{if(n.category==='period'){if(n.verb==='period_self')go('period');return;}if(n.verb!=='removed'){go(noticeView[n.category]||'reminders',{initial:['mood','talk'].includes(n.category)?n.entry_id:null});}return;}
 }
 if(b.dataset.jump){jump(b.dataset.jump);return;}
 if(b.dataset.journalFilter){
   journalFilter=b.dataset.journalFilter;
   $('content').innerHTML=journal();
   $('content').querySelector('[data-journal-filter="'+journalFilter+'"]')?.focus({preventScroll:true});
   return;
 }
 if(b.dataset.quick){go(b.dataset.quick,{quick:true});return;}
 if(b.dataset.go){go(b.dataset.go);return;}
 if(b.dataset.month){month=Number(b.dataset.month);planMode='month';planAll=false;render();$('feature-area').scrollIntoView({block:'start',behavior:'instant'});return;}
 if(b.hasAttribute('data-print')){window.print();return;}
 if(b.hasAttribute('data-export')){
   if(confirm('备份包含私人数据，只应保存在你信任的设备。继续导出？'))void work(()=>exportFile(b.dataset.export==='full'),'已生成备份文件。',{refresh:false});
   return;
 }
 const row=rendered.get(b.dataset.id);
 if(!row)return;
 if(b.dataset.action==='edit'){if(leave())openEntrySheet(row.kind,row);return;}
 if(b.dataset.action==='photo'){void work(()=>showPhoto(row),'照片已加载。',{refresh:false});return;}
 if(dirty||editSnapshot){status('请先保存或取消当前编辑。',true);return;}
 if(b.dataset.action==='share'&&row.private&&row.author_id===api.getUser()?.id){
   if(confirm('分享后，对方可以查看这条惊喜的详情，并会收到站内消息。确定分享？'))void work(async()=>put(await api.edit(row,{private:false})),'已分享给对方。');
   return;
 }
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
 if(b?.dataset.moodQuick)go('mood',{initial:b.dataset.moodQuick});
 else if(b?.hasAttribute('data-mood-peer'))go('mood',{initial:'peer'});
 else if(b?.dataset.quick)go(b.dataset.quick,{quick:true});
 else if(b?.hasAttribute('data-budget-manage'))go('expense',{manage:true});
 else if(b?.dataset.go)go(b.dataset.go);
 else if(b?.dataset.jump)jump(b.dataset.jump);
});
$('close-feature').addEventListener('click',()=>{
 if(busy)return;
 if(navFrames.get(navKey)?.parent){history.back();return;}
 go('home');
});
$('profile').addEventListener('click',()=>go('data'));
$('header-reminders').addEventListener('click',()=>go('reminders'));
for(const [id,set] of [['year',v=>{year=v;}],['month',v=>{month=v;}]]){
 $(id).addEventListener('change',e=>{if(!busy&&leave()){set(Number(e.target.value));render();}else e.target.value=id==='year'?year:month;});
}
$('refresh').addEventListener('click',()=>{if(leave())void sync({force:true});});
$('login').addEventListener('submit',async event=>{
 event.preventDefault();
 const f=event.target, fields=new FormData(f), b=f.querySelector('button');
 b.disabled=true;status('正在登录…');
 try{const remember=fields.has('remember');$('restore-retry').hidden=true;const result=await api.login(txt(fields,'email'),String(fields.get('password')||''),{remember});f.reset();await enter();if(family&&remember&&!result.remembered)status('已登录，但这个浏览器不允许记住设备。关闭后需要重新登录。',true);}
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
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&api.checkSession())void sync({quiet:true});});
window.addEventListener('pageshow',()=>api.checkSession());
window.addEventListener('online',()=>{if(!$('restore-retry').hidden)void restoreDevice();else void sync();});
window.setInterval(()=>{if(document.visibilityState==='visible')void sync({quiet:true});},12000);
window.addEventListener('beforeunload',event=>{if(dirty||interactionDirty){event.preventDefault();event.returnValue='';}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

$('account').addEventListener('click',()=>{
  const panel=$('account-panel');
  panel.hidden=!panel.hidden;
  $('change-password').reset();
  if(!panel.hidden)panel.scrollIntoView({block:'nearest',behavior:motion()});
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
const previewForm=$('push-preview'),previewToggle=$('push-preview-enabled'),previewState=$('push-preview-state');
const preferencesForm=$('notification-preferences');
function prefsFields(entries,values){
 return entries.map(([name,[label,fallback]])=>input(name,label,'checkbox',values[name]??fallback)).join('');
}
async function refreshPreferences(){
 const stamp=epoch;
 preferencesForm.hidden=true;
 try{
   const values=await api.noticePreferences();
   if(stamp!==epoch)return;
   const entries=Object.entries(preferenceNames);
   $('notification-categories').innerHTML=prefsFields(entries.slice(0,10),values);
   $('notification-milestones').innerHTML=prefsFields(entries.slice(10),values);
   preferencesForm.elements.quiet_enabled.checked=Boolean(values.quiet_enabled);
   preferencesForm.elements.quiet_start.value=String(values.quiet_start??'22:00').slice(0,5);
   preferencesForm.elements.quiet_end.value=String(values.quiet_end??'08:00').slice(0,5);
   preferencesForm.hidden=false;
 }catch{}
}
preferencesForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const stamp=epoch,data=new FormData(preferencesForm),btn=preferencesForm.querySelector('button');
 btn.disabled=true;
 const quietOn=data.has('quiet_enabled'),start=String(data.get('quiet_start')||'22:00'),end=String(data.get('quiet_end')||'08:00');
 try{
  if(quietOn&&start===end)throw new Error('免打扰开始和结束不能是同一时间。');
  await api.saveNoticePreferences({...Object.fromEntries(Object.keys(preferenceNames).map(k=>[k,data.has(k)])),quiet_enabled:quietOn,quiet_start:start,quiet_end:end});
  if(stamp===epoch)status('已保存这个账号的手机推送偏好。');
 }catch(err){if(stamp===epoch)status(err.message,true);}
 finally{btn.disabled=false;}
});
let pushRegistration=null,pushKey=null,pushBusy=false;
function decodePushKey(key){
 if(typeof key!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(key))throw new Error('推送配置未就绪。');
 const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
 if(bytes.length!==65||bytes[0]!==4)throw new Error('推送配置未就绪。');
 return bytes;
}
async function refreshPush(){
 const stamp=epoch;
 pushKey=null;previewForm.hidden=true;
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
   pushStatus.textContent=sub?'此设备已订阅。':'此设备尚未开启手机推送。站内提醒不受影响。';
   $('push-enable').hidden=Boolean(sub);
   $('push-disable').hidden=!sub;$('push-test').hidden=!sub;
   if(sub){
     const pref=await api.pushAction('preview_get',{endpoint:sub.endpoint}).catch(()=>null);
     if(stamp!==epoch||!pref||typeof pref.enabled!=='boolean')return;
     previewToggle.checked=pref.enabled;previewState.textContent=pref.enabled?'本机已开启详细摘要。':'本机仅显示通用提醒。';
     previewForm.hidden=false;
   }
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
previewForm.addEventListener('submit',event=>{
 event.preventDefault();
 void pushWork(async stamp=>{
   const sub=await pushRegistration?.pushManager.getSubscription();
   if(!sub)throw new Error('请先开启本机推送。');
   const requested=previewToggle.checked;
   previewToggle.disabled=true;
   try{
     const result=await api.pushAction('preview_set',{endpoint:sub.endpoint,enabled:requested});
     if(stamp===epoch&&typeof result.enabled==='boolean'){
       previewToggle.checked=result.enabled;
       previewState.textContent=result.enabled?'已保存：本机显示详细摘要。':'已保存：本机仅显示通用提醒。';
     }
   }catch(err){
     if(stamp===epoch)previewState.textContent='暂未保存，设置未确认。可重试。';
     throw err;
   }finally{previewToggle.disabled=false;}
 });
});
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
async function openPhoneNotice(id){
 if(!family)return;
 const stamp=epoch,seq=++noticeOpenSeq,owner=family.id;
 const still=()=>stamp===epoch&&noticeOpenSeq===seq&&family?.id===owner&&view==='reminders';
 try{
   const n=await api.noticeById(id);
   if(!still())return;
   if(!n){status('这条消息已不可查看。');return;}
   if(!n.read_at)void api.markNotice(n.id).then(()=>sync({quiet:true})).catch(()=>{});
   if(n.category==='mood'&&/^mood:[a-f0-9-]{36}$/i.test(n.entry_id||'')){
     // The mood page fetches the target with this caller's current mood visibility rules.
     go('mood',{initial:n.entry_id});return;
   }
   if(n.category==='talk'){
     go('talk',{initial:/^talk:[a-f0-9-]{36}$/i.test(n.entry_id||'')?n.entry_id:null});return;
   }
   if(n.category==='care'&&n.verb!=='removed'&&n.entry_id){
     const row=await api.noticeCareEntry(n.entry_id,owner);
     if(!still())return;
     if(!row||row.private){status('这条记录已不可查看。');return;}
     rows=[...rows.filter(x=>x.id!==row.id),row];rendered.set(row.id,row);jump(row.id);
   }
   // All other categories retain inbox navigation; care-only health notices never deep link.
 }catch{if(still())status('暂时无法查看这条消息，请稍后打开消息中心。',true);}
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
 if(event.data?.type!=='family-reminders')return;
 const id=normNoticeId(event.data.notice);
 if(!family){reminderLaunch=true;launchNotice=id;return;}
 go('reminders');
 if(view==='reminders'&&id)void openPhoneNotice(id);
});

let restoringDevice=false;
async function restoreDevice(){
 if(restoringDevice||setupLink||family||$('login').querySelector('button').disabled)return;
 restoringDevice=true;
 const retry=$('restore-retry');retry.hidden=true;
 const button=$('login').querySelector('button');
 button.disabled=true;status('正在检查登录状态…');
 try{
  if(await api.restore())await enter();
  else{clear();status('使用夫妻账号登录。');}
 }catch(err){
  clear();status(err.message,true);
  retry.hidden=Boolean([400,401,403].includes(err.status));
 }finally{button.disabled=false;restoringDevice=false;}
}
$('restore-retry').addEventListener('click',()=>void restoreDevice());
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
  }else await restoreDevice();
 }catch(err){clear();status(err.message,true);}
}
