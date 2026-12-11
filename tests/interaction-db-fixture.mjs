// Isolated local test bridge for real PostgreSQL RPCs under an emulated Auth role.
import http from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const AA='11111111-1111-4111-8111-111111111111', AB='22222222-2222-4222-8222-222222222222', F='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;
 create table auth.users(id uuid primary key);grant usage on schema auth to authenticated,anon,service_role;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 create function storage.foldername(p text) returns text[] language sql as $$ select (string_to_array(p,'/'))[1:cardinality(string_to_array(p,'/'))-1] $$;
 create function storage.filename(p text) returns text language sql as $$ select (string_to_array(p,'/'))[cardinality(string_to_array(p,'/'))] $$;`);
const here=new URL('../supabase/',import.meta.url);
for(const f of (await readdir(here)).filter(x=>/^00[1-9]_.*\.sql$/.test(x)).sort())await db.exec(await readFile(new URL(f,here),'utf8'));
await db.query('insert into auth.users values ($1),($2)',[AA,AB]);
await db.query("insert into public.happiness_families values($1,'测试小家')",[F]);
await db.query("insert into public.happiness_members(family_id,user_id,slot,nickname) values($1,$2,1,'合成甲'),($1,$3,2,'合成乙')",[F,AA,AB]);
const query=(q,p=[])=>db.query(q,p).then(x=>x.rows);
async function handle(path,name,body,url){
 if(path.endsWith('/happiness_entries'))return query('select * from public.happiness_entries where ($1::text is null or id>$1) order by id limit 250',[url.searchParams.get('id')?.slice(3)||null]);
 if(path.endsWith('/happiness_notices'))return query('select id,actor_id,entry_id,category,verb,milestone,items,created_at,read_at from public.happiness_notices order by created_at desc,id desc limit 50');
 if(!/^happiness_[a-z0-9_]+$/.test(name)||Object.keys(body).some(k=>!/^[_a-z][_a-z0-9]*$/.test(k)))throw Error('RPC not available');
 const info=(await query("select proretset from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1",[name]))[0];
 if(!info)throw Error('RPC missing: '+name);
 const params=Object.keys(body).map((k,i)=>k+' => $'+(i+1)).join(',');
 const args=Object.values(body).map(v=>v&&typeof v==='object'?JSON.stringify(v):v);
 const call='public.'+name+'('+params+')';
 if(info.proretset)return query('select * from '+call,args);
 return (await query('select '+call+' as response',args))[0]?.response??null;
}
let chain=Promise.resolve();
const server=http.createServer(async (req,res)=>{
 let raw='';for await (const c of req)raw+=c;
 const url=new URL(req.url,'http://127.0.0.1');
 const path=url.pathname,name=path.split('/').at(-1);
 const user=req.headers['x-test-actor'];
 const reply=(status,json)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(json));};
 if(![AA,AB].includes(user))return reply(401,{});
 if(!path.startsWith('/rest/v1/'))return reply(404,{});
 chain=chain.then(async()=>{
  try{
   await db.exec('set role authenticated');
   await query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
   reply(200,await handle(path,name,JSON.parse(raw||'{}'),url));
  }catch(e){reply(400,{code:e.code||'fixture',message:e.message});}
  finally{await db.exec('reset role');}
 });
});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
