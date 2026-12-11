import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toCents,metrics,legacyRows,backupRows,isDate,nextAnniversary,reminderItems,photoTypeFromBytes} from '../docs/model.js';
import {validatedConfig,readAuthLink} from '../docs/api.js';
const month=Array.from({length:12},(_,i)=>({text:'保留主题 '+i,budget:1000+i,done:!i}));
const old={version:1,years:{2027:{budget:20000,annual:month,months:{1:{checks:[true],reflection:'月末回顾'}},events:[{id:'x',date:'2027-01-01',level:'明显委屈',issue:'事情',solution:'解决',result:'下次跟进'}],joy:[{id:'x',date:'2027-12-09',type:'日常小惊喜',estimate:'15.55',plan:'保留安排'}],money:[{id:'x',date:'2027-01-03',type:'旅行',amount:'0.1',note:'甲'},{id:'y',date:'2027-01-04',type:'旅行',amount:'0.2',note:'乙'}]}}};
test('money uses exact cents and validates invalid values',()=>{
 assert.equal(toCents('0.1')+toCents('0.20'),30);
 for(const n of ['-1','0.001','NaN','1e-2','',null,1e12])assert.throws(()=>toCents(n));
});
test('legacy migrates all kinds, review, completion and places surprises in creator-only',()=>{
 const rows=legacyRows(old);
 assert.equal(rows.length,17);
 assert.equal(rows.find(r=>r.id==='m-2027-1').data.reflection,'月末回顾');
 assert.equal(rows.find(r=>r.id==='m-2027-1').data.checks.length,8);
 assert.equal(rows.find(r=>r.kind==='event').data.result,'下次跟进');
 assert.equal(rows.find(r=>r.kind==='activity').private,true);
 assert.equal(rows.find(r=>r.kind==='activity').amount_cents,1555);
 assert.equal(metrics(rows,2027,1).left,1999970);
 assert.equal(metrics(rows,2027,1).monthSpent,30);
 assert.equal(metrics(rows,2027,12).monthSpent,0);
 const loaded=backupRows({version:2,entries:rows});
 assert.deepEqual(loaded,rows);
});
test('backup rejects duplicate IDs, foreign date-year, private expenses and bad anniversary timestamp input',()=>{
 const rows=legacyRows(old), expense=rows.find(r=>r.kind==='expense');
 assert.throws(()=>backupRows({version:2,entries:[expense,expense]}));
 assert.throws(()=>backupRows({version:2,entries:[{...expense,record_date:'2028-01-02'}]}));
 assert.throws(()=>backupRows({version:2,entries:[{...expense,private:true}]}));
 assert.equal(isDate('2027-02-29'),false);
 assert.equal(isDate('2028-02-29'),true);
});
test('only public API keys and HTTPS Supabase project origins are accepted',()=>{
 const url='https://example.supabase.co';
 const jwt=role=>'abc.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.z';
 assert.ok(validatedConfig({url,publishableKey:'sb_publishable_fake'}));
 assert.ok(validatedConfig({url,publishableKey:jwt('anon')}));
 assert.equal(validatedConfig({url,publishableKey:jwt('service_role')}),null);
 assert.equal(validatedConfig({url,publishableKey:'sb_secret_fake'}),null);
 assert.equal(validatedConfig({url:url+'.example.org',publishableKey:'sb_publishable_fake'}),null);
});
test('photo content check accepts configured raster types and refuses HTML/SVG',()=>{
 const blob=a=>new Uint8Array(a).buffer;
 assert.equal(photoTypeFromBytes(blob([0xff,0xd8,0xff])),'image/jpeg');
 assert.equal(photoTypeFromBytes(blob([137,80,78,71,13,10,26,10])),'image/png');
 assert.throws(()=>photoTypeFromBytes(new TextEncoder().encode('<svg/>').buffer));
});

test('invite/recovery callback only accepts a plausible Supabase JWT and never returns refresh token',()=>{
  const request='#access_token=x.y.z&refresh_token=not-exposed&token_type=bearer&type=invite';
  assert.deepEqual(readAuthLink(request),{type:'invite',token:'x.y.z'});
  assert.equal(readAuthLink('#section'),null);
  for(const hash of [request+'&type=invite',request.replace('invite','signup'),request.replace('x.y.z','not-a-jwt'), '#error=access_denied'])assert.throws(()=>readAuthLink(hash));
});

test('anniversaries recur from any original year and handle leap days',()=>{
 assert.equal(nextAnniversary('2020-02-29','2027-02-01'),'2027-02-28');
 assert.equal(nextAnniversary('2020-02-29','2027-03-01'),'2028-02-29');
 assert.equal(nextAnniversary('2019-06-15','2027-06-15'),'2027-06-15');
});

test('reminders include overdue followup, +7 edge, upcoming recurrence and skip old/completed activity',()=>{
 const rows=[
   {id:'own',kind:'activity',private:true,record_date:'2027-02-08',data:{done:false,type:'惊喜'}},
   {id:'late',kind:'event',data:{done:false,follow:'2026-12-20'}},
   {id:'done',kind:'event',data:{done:true,follow:'2026-12-20'}},
   {id:'edge',kind:'anniversary',data:{date:'2024-02-08'}},
   {id:'past',kind:'activity',record_date:'2027-01-31',data:{}},
   {id:'future',kind:'activity',record_date:'2027-02-09',data:{}}
 ];
 const result=reminderItems(rows,'2027-02-01');
 assert.deepEqual(result.map(r=>r.row.id),['late','edge','own']);
 assert.equal(result[0].overdue,true);
});
