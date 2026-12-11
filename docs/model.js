export const tasks = ['至少一次夫妻单独约会','至少一次主动小惊喜','至少一次家庭户外活动','每周一次认真沟通（本月均完成）','每周安排她独立休息时间（本月均完成）','及时处理家庭矛盾（如有）','跟进之前的委屈及解决措施（如有）','记录本月幸福基金支出'];
export const themes = ['温泉度假、一起吃顿大餐','情人节鲜花、礼物、双人晚餐','踏青、拍照、下午茶','两天一夜周边游','母亲节礼物、520约会','按摩放松、美食、电影','避暑旅行、度假酒店','七夕鲜花、双人约会','秋日自驾、亲子游','两至三天家庭度假','购物、电影、美食','年终约会、礼物、回顾'];
export const budgets = [1800,1500,1000,1800,1500,1000,2200,1500,1000,2800,1000,1900];
export const totalDefault = 2000000;
export const yearId = y=>'y-'+y;
export const monthId = (y,m)=>'m-'+y+'-'+m;
export const yearDefault = ()=>({amount_cents:totalDefault,data:{}});
export const monthDefault = m=>({amount_cents:budgets[m-1]*100,data:{text:themes[m-1],done:false,checks:tasks.map(()=>false),reflection:''}});
export const pad = n=>String(n).padStart(2,'0');
export function today(d=new Date()){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
export function toCents(n){
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(n).trim());
  if (!m) throw new Error('请输入非负金额，最多两位小数。');
  return Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
}
export function isDate(s,y) {
  if(typeof s!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00.000Z');
  return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s&&(!y||Number(s.slice(0,4))===y);
}
export const fmt = cents => '¥'+(cents/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
export function metrics(rows,y,m) {
  const entries=rows.filter(x=>x.plan_year===y);
  const paid=entries.filter(x=>x.kind==='expense');
  const sum=(rs)=>rs.reduce((a,x)=>a+x.amount_cents,0);
  const budget=entries.find(x=>x.kind==='year')?.amount_cents??totalDefault, spent=sum(paid);
  return { budget,spent,left:budget-spent, monthSpent:sum(paid.filter(x=>Number(x.record_date.slice(5,7))===m)),
    pending:entries.filter(x=>x.kind==='event'&&!x.data.done).length,
    planned:themes.reduce((a,_,i)=>a+(entries.find(x=>x.id===monthId(y,i+1))?.amount_cents??budgets[i]*100),0) };
}
export const kinds = ['year','month','event','activity','expense','wish','anniversary','photo'];
export const photoTypes={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
export function photoTypeFromBytes(buffer) {
  const b=new Uint8Array(buffer), h=String.fromCharCode(...b.slice(0,12));
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(b[0]===137&&h.slice(1,4)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return 'image/png';
  if(h.startsWith('GIF89a')||h.startsWith('GIF87a'))return 'image/gif';
  if(h.startsWith('RIFF')&&h.slice(8,12)==='WEBP')return 'image/webp';
  throw new Error('照片必须是 JPEG、PNG、WebP 或 GIF。');
}
const str=x=>String(x??'');
const bo=x=>x===true;
const obj=x=>x && typeof x==='object' && !Array.isArray(x);
export const isLegacy = r => r?.origin==='legacy_v1'||typeof r?.id==='string'&&r.id.startsWith('v1-');
const make=(kind,id,y,amount_cents,data,record_date=null,plan_month=null,hidden=false)=>({kind,id,plan_year:y,plan_month,record_date,private:hidden,amount_cents,data});
export function legacyRows(file){
  if(file?.version!==1||!obj(file.years))throw new Error('不是旧版本导出的 JSON。');
  const list=[];
  for(const [key,o] of Object.entries(file.years)){
    if(!/^[1-9]\d{3}$/.test(key)||!obj(o)||!obj(o.months)||!Array.isArray(o.annual)||o.annual.length!==12)throw new Error('旧版数据结构不完整：'+key);
    const y=Number(key);
    list.push(make('year',yearId(y),y,toCents(o.budget),{}));
    o.annual.forEach((x,i)=>{
      const m=i+1, mo=o.months[m]||{};
      if(!obj(x)||!obj(mo))throw new Error('旧版月份格式错误。');
      list.push(make('month',monthId(y,m),y,toCents(x.budget),{text:str(x.text),done:bo(x.done),checks:tasks.map((_,j)=>bo(mo.checks?.[j])),reflection:str(mo.reflection)},null,m));
    });
    for(const [from,kind] of [['events','event'],['joy','activity'],['money','expense']]){
      if(!Array.isArray(o[from]))throw new Error('旧版记录类型缺失。');
      o[from].forEach((r,i)=>{
        if(!obj(r)||!isDate(r.date,y))throw new Error('旧版记录日期错误：'+key+' / '+from+' / '+(i+1));
        const id='v1-'+kind+'-'+y+'-'+String(r.id||i).slice(0,140);
        if(kind==='event')list.push(make(kind,id,y,0,{level:str(r.level),issue:str(r.issue),solution:str(r.solution),care:str(r.care),follow:str(r.follow),result:str(r.result),done:bo(r.done)},r.date));
        if(kind==='activity')list.push(make(kind,id,y,toCents(r.estimate),{type:str(r.type),plan:str(r.plan),done:bo(r.done)},r.date,null,r.type==='日常小惊喜'));
        if(kind==='expense'){const amount=toCents(r.amount);if(!amount)throw new Error('旧版支出必须大于 0。');list.push(make(kind,id,y,amount,{type:str(r.type),note:str(r.note)},r.date));}
      });
    }
  }
  if(list.some(x=>new TextEncoder().encode(JSON.stringify(x.data)).length>=100000))throw new Error('旧备份有单条内容过长。请保留原备份，再拆分该条记录后重新导入。');
  if(new Set(list.map(x=>x.id)).size!==list.length)throw new Error('备份内有重复记录 ID。');
  return list.map(row=>({...row,origin:'legacy_v1'}));
}
export function backupRows(file){
  if(file?.version===1)return legacyRows(file);
  if(file?.version!==2||!Array.isArray(file.entries)||file.entries.length>5000)throw new Error('不支持的备份格式，或备份超过 5000 条。');
  const ids=new Set();
  return file.entries.map(x=>{
    if(!obj(x)||ids.has(x.id)||typeof x.id!=='string'||!/^[-a-zA-Z0-9_]{1,200}$/.test(x.id)||!kinds.includes(x.kind)
      ||!Number.isInteger(x.plan_year)||x.plan_year<1000||x.plan_year>9999||!Number.isSafeInteger(x.amount_cents)
      ||x.amount_cents<0||x.amount_cents>99999999999||!obj(x.data)||new TextEncoder().encode(JSON.stringify(x.data)).length>=100000
      ||(x.private&&x.kind!=='activity')||(['event','activity','expense','photo'].includes(x.kind)&&!isDate(x.record_date,x.plan_year))
      ||(x.record_date!=null&&!isDate(x.record_date,x.plan_year))||(x.kind==='expense'&&!x.amount_cents)
      ||(x.kind==='year'&&x.id!==yearId(x.plan_year))||(x.kind==='month'&&(!Number.isInteger(x.plan_month)||x.plan_month<1||x.plan_month>12||x.id!==monthId(x.plan_year,x.plan_month)))
      ||(x.kind!=='month'&&x.plan_month!=null))throw new Error('备份包含无效或重复条目。');
    ids.add(x.id);
    const row=make(x.kind,x.id,x.plan_year,x.amount_cents,x.data,x.record_date??null,x.plan_month??null,bo(x.private));
    if(isLegacy(x))row.origin='legacy_v1';
    if(x.kind==='photo'&&typeof x.photo==='string')row.photo=x.photo;
    return row;
  });
}

// Feb 29 anniversaries are shown on Feb 28 in non-leap years.
export function nextAnniversary(date,ref=today()){
 if(!isDate(date)||!isDate(ref))return null;
 const yr=Number(ref.slice(0,4));
 const at=y=>{const d=y+date.slice(4);return isDate(d)?d:y+'-02-28';};
 return at(yr)>=ref?at(yr):at(yr+1);
}

// Pass local calendar day, not a UTC timestamp, so dates stay stable across timezones.
export function reminderItems(rows,ref=today(),limitDays=7){
  if(!isDate(ref))return [];
  const end=new Date(ref+'T00:00:00Z');
  end.setUTCDate(end.getUTCDate()+limitDays);
  const until=end.toISOString().slice(0,10), items=[];
  for(const row of rows){
    const data=row.data||{};
    let day=null,label='';
    if(row.kind==='activity'&&!data.done&&isDate(row.record_date)&&row.record_date>=ref){day=row.record_date;label=data.type||'活动计划';}
    else if(row.kind==='anniversary'){day=nextAnniversary(data.date,ref);label=data.type||'纪念日';}
    else if(row.kind==='event'&&!data.done&&isDate(data.follow)){day=data.follow;label='沟通跟进';}
    if(day&&day<=until)items.push({row,day,label,overdue:day<ref});
  }
  return items.sort((a,b)=>a.day.localeCompare(b.day)||String(a.row.id).localeCompare(String(b.row.id)));
}
