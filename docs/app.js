import * as api from './api.js';
import {tasks, themes, kinds, yearId, monthId, yearDefault, monthDefault, toCents, metrics, fmt, today, pad, isDate, nextAnniversary, backupRows, photoTypeFromBytes,photoTypes} from './model.js';
const $=id=>document.getElementById(id);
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
let rows=[],family=null,view='home',year=new Date().getFullYear(),month=new Date().getMonth()+1,epoch=0;
let readSequence=0, setupLink=null;
const arrivingHash=location.hash;
if(arrivingHash&&/(?:^#|&)(?:access_token|refresh_token|error|error_code|type)=/.test(arrivingHash))history.replaceState(null,'',location.pathname+location.search);
let busy=false,dirty=false,lastRead=0,editSnapshot=null,rendered=new Map(),urls=new Set();
const familyRows=(y=year)=>rows.filter(r=>r.plan_year===y);
const find=id=>rows.find(r=>r.id===id);
const span=(x,name='span')=>'<'+name+'>'+e(x)+'</'+name+'>';
function status(msg,bad=false){$('status').textContent=msg;$('status').dataset.error=String(bad);}
function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
function clear(){
  epoch++;family=null;rows=[];busy=false;dirty=false;editSnapshot=null;rendered.clear();lastRead=0;revoke();
  $('app').hidden=true;$('landing').hidden=false;$('login').hidden=!api.configured;$('content').replaceChildren();$('logout').hidden=!api.getUser();
  setupLink=null;$('initial-password').hidden=true;$('initial-password').reset();$('initial-email').textContent='';
  $('account').hidden=true;$('account-panel').hidden=true;$('change-password').reset();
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
  $('logout').hidden=false;
  if(!f){$('login').hidden=true;status('这个账号尚未绑定家庭。请由管理员绑定后重新登录。',true);return;}
  family=f;$('account').hidden=false;$('family').textContent=f.label;$('landing').hidden=true;$('app').hidden=false;
  render();await sync({force:true});
}
function stats(){
  const s=metrics(rows,year,month), m=find(monthId(year,month))||monthDefault(month);
  return '<div class="metrics">'+[['年度基金',fmt(s.budget)],['年度已支出',fmt(s.spent)],['年度余额',fmt(s.left)],['本月预算／实付',fmt(m.amount_cents)+' / '+fmt(s.monthSpent)]].map(([k,v])=>'<div class="metric"><small>'+e(k)+'</small><strong>'+e(v)+'</strong></div>').join('')+'</div>';
}
const section=(title,body,cls='')=>'<section class="surface '+cls+'"><h2>'+e(title)+'</h2>'+body+'</section>';
const byDate=(a,b)=>(a.record_date||a.data?.date||'').localeCompare(b.record_date||b.data?.date||'');
const empty='<p class="muted">还没有记录。</p>';
function home(){
  const m=find(monthId(year,month))||monthDefault(month), n=tasks.filter((_,i)=>m.data.checks?.[i]).length;
  const list=familyRows().filter(r=>r.kind==='activity'&&!r.data.done&&r.record_date>=today()).map(r=>({...r,when:r.record_date}));
  if(year===Number(today().slice(0,4)))for(const r of rows.filter(r=>r.kind==='anniversary')){const when=nextAnniversary(r.data.date);if(when)list.push({...r,when});}
  const next=list.sort((a,b)=>a.when.localeCompare(b.when)).slice(0,5);
  const recent=next.map(x=>'<li>'+e(x.when.slice(5))+' · '+e(x.data.title||x.data.plan)+' <span class="tag">'+e(x.private?'仅自己可见':x.data.type||'')+'</span></li>').join('');
  const pending=metrics(rows,year,month).pending;
  return stats()+'<div class="grid">'+section(month+'月计划','<p class="notes">'+e(m.data.text||'还没安排')+'</p><small>'+(m.data.done?'本月计划已完成':'本月计划进行中')+'</small><div class="actions"><button data-go="plan">查看计划</button></div>')
  +section('陪伴打卡','<p>本月完成 <strong>'+n+' / 8</strong> 项</p><progress value="'+n+'" max="8" aria-label="本月完成度"></progress><div class="actions"><button data-go="plan">去打卡</button></div>')
  +section('近期活动',recent?'<ul class="list">'+recent+'</ul>':empty)
  +section('别把要紧的话留太久','<p>还有 <strong>'+pending+'</strong> 件沟通记录待跟进。</p><div class="actions"><button data-go="care">查看跟进</button></div>')+'</div>';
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
function plan(){
  const y=find(yearId(year))||yearDefault(), m=find(monthId(year,month))||monthDefault(month);
  const s=metrics(rows,year,month);
  const cards=themes.map((_,i)=>{
    const r=find(monthId(year,i+1))||monthDefault(i+1);
    return '<button type="button" data-month="'+(i+1)+'" aria-current="'+(month===i+1)+'"><strong>'+(i+1)+'月 · '+(r.data.done?'已完成':'待安排')+'</strong><small>'+e(r.data.text)+'</small><small>预算 '+fmt(r.amount_cents)+' · 实付 '+fmt(metrics(rows,year,i+1).monthSpent)+'</small></button>';
  }).join('');
  return stats()+section('年度幸福计划','<p>默认年度基金为 20,000 元。可以灵活调整，不用为了花完而消费。</p><p>全年月度计划预算 '+fmt(s.planned)+'；实际支出 '+fmt(s.spent)+'。</p><form data-form="year"><div class="fields">'+input('amount','年度基金（元）','money',y.amount_cents/100,true)+'</div><button>保存年度预算</button></form><div class="actions year-months">'+cards+'</div>')
  +section(month+'月计划与陪伴打卡','<form data-form="month"><div class="fields">'+input('text','主题与安排','textarea',m.data.text)+input('amount','月度预算（元）','money',m.amount_cents/100,true)+input('done','月度计划已完成','checkbox',m.data.done)+'</div><div class="checks">'+tasks.map((t,i)=>'<label><input name="check'+i+'" type="checkbox" '+(m.data.checks?.[i]?'checked':'')+'>'+e(t)+'</label>').join('')+'</div><progress value="'+tasks.filter((_,i)=>m.data.checks?.[i]).length+'" max="8" aria-label="本月完成度"></progress>'+input('reflection','本月回顾','textarea',m.data.reflection)+'<button>保存本月计划和打卡</button></form>');
}
function defaultDate(){return Number(today().slice(0,4))===year?today():year+'-'+pad(month)+'-01';}
function recordForm(kind){
  const spec=conf[kind], row=editSnapshot?.kind===kind?editSnapshot:null;
  const vals={record_date:defaultDate(),date:defaultDate(),amount:0,...row?.data};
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
   return '<article class="record notes"><small>'+e(r.record_date)+'</small> '+details(r)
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
function data(){
 const s=metrics(rows,year,month), r=familyRows();
 const report=['event','activity','wish','photo'].map(k=>[conf[k].title,k==='photo'?r.filter(x=>x.kind===k).length:r.filter(x=>x.kind===k&&x.data.done).length]);
 return stats()+section(year+' 年幸福回顾','<div class="report-grid">'+report.map(([k,v])=>'<div><small>'+e(k)+'</small><strong>'+v+'</strong></div>').join('')+'</div><p>全年计划预算 '+fmt(s.planned)+'，实际支出 '+fmt(s.spent)+'，待跟进 '+s.pending+' 件。已完成打卡 '+r.filter(x=>x.kind==='month').reduce((n,x)=>n+tasks.filter((_,i)=>x.data.checks?.[i]).length,0)+' 项。</p><div class="actions"><button class="quiet" data-print>打印 / 保存 PDF</button></div>')
  +section('历史备份与迁移','<p>备份包含当前账号可见的全部年份；自己的私密惊喜也会写入备份，请勿上传到公开仓库或转发。</p><p>两人请分别保管各自备份。旧版请使用「导出全部记录 JSON」。导入只补缺项，不覆盖云端原记录；旧版日常小惊喜默认仅导入账号可见。照片可选纳入备份。</p><div class="actions"><button data-export>导出数据</button><button class="quiet" data-export="full">导出数据和照片</button></div><form data-form="import"><label>选择 JSON 备份<input type="file" name="backup" required accept=".json,application/json"></label><button>预检并导入</button></form>','no-print');
}
function render(){
 if(!family)return;
 revoke();const yrs=[...new Set([year,...Array.from({length:22},(_,i)=>2025+i),...rows.map(x=>x.plan_year)])].sort((a,b)=>a-b);
 $('year').innerHTML=yrs.map(y=>'<option value="'+y+'" '+(y===year?'selected':'')+'>'+y+' 年</option>').join('');
 $('month').innerHTML=themes.map((_,i)=>'<option value="'+(i+1)+'" '+(i+1===month?'selected':'')+'>'+(i+1)+' 月</option>').join('');
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.view===view)));
 rendered=new Map(rows.map(x=>[x.id,x]));
 $('content').innerHTML=({home,plan,care,activity:()=>recordSection('activity'),expense:()=>stats()+recordSection('expense'),memories:()=>recordSection('wish')+recordSection('anniversary')+recordSection('photo'),data})[view]();
}
function leave(){
 if((dirty||editSnapshot)&&!confirm('放弃未保存的编辑？'))return false;
 dirty=false;editSnapshot=null;return true;
}
function go(to){if(!busy&&leave()){view=to;render();}}
async function work(task,msg,{refresh=true}={}){
 if(busy)return;busy=true;readSequence++;
 const stamp=epoch;
 document.querySelectorAll('#app button,#app select').forEach(x=>x.disabled=true);
 status('正在处理…');
 try{
  const result=await task();
  if(stamp!==epoch)return;
  if(refresh){busy=false;dirty=false;editSnapshot=null;render();await sync({force:true,quiet:true});}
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
 for(const {id,kind,plan_year,plan_month,record_date,private:secret,amount_cents,data} of list){
   if(stamp!==epoch)return;
   const item={id,kind,plan_year,plan_month,record_date,private:secret,amount_cents,data:{...data}};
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
 if(b.dataset.go){go(b.dataset.go);return;}
 if(b.dataset.month){if(leave()){month=Number(b.dataset.month);render();}return;}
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
$('logout').addEventListener('click',async()=>{
 if(!leave())return;
 const revokeServer=api.logout();clear();
 try{await revokeServer;status('已退出。');}catch{status('已清除本机登录。服务器未确认会话撤销。',true);}
});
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
