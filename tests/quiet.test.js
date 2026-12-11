import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const A='11111111-1111-4111-8111-111111111111';
const B='22222222-2222-4222-8222-222222222222';
const F='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('quiet hours across midnight: only valid jobs resume, care sharing rules and old preferences preserved',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 create function storage.foldername(p text) returns text[] language sql as $$ select (string_to_array(p,'/'))[1:cardinality(string_to_array(p,'/'))-1] $$;
 create function storage.filename(p text) returns text language sql as $$ select (string_to_array(p,'/'))[cardinality(string_to_array(p,'/'))] $$;`);
 const apply=async f=>db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'));
 for (const f of ['001_family.sql','002_actor_labels.sql','003_phone_push.sql','004_family_notices.sql'])await apply(f);
 await db.query('insert into auth.users values ($1),($2)',[A,B]);
 await db.query("insert into public.happiness_families values($1,'Synthetic')",[F]);
 await db.query('insert into public.happiness_members(family_id,user_id,slot) values($1,$2,1),($1,$3,2)',[F,A,B]);
 await db.query("insert into public.happiness_notice_preferences(user_id,fund) values($1,true)",[A]);
 await apply('005_interaction_preferences.sql');
 await db.exec("create function happiness_private.talk_notice_tick(timestamptz) returns void language sql as $$ select $$;");
 await apply('009_interaction_dispatch.sql');
 const value=async(q,params)=>Object.values((await db.query(q,params)).rows[0])[0];
 assert.equal(await value('select fund from public.happiness_notice_preferences where user_id=$1',[A]),true);
 await db.query("update public.happiness_notice_preferences set quiet_enabled=true where user_id=$1",[A]);
 assert.equal(await value("select happiness_private.notice_in_quiet($1,'2099-01-01 14:00Z')",[A]),true);
 assert.equal(await value("select happiness_private.notice_in_quiet($1,'2099-01-01 23:59Z')",[A]),true);
 assert.equal(await value("select happiness_private.notice_in_quiet($1,'2099-01-02 00:00Z')",[A]),false);
 assert.equal(await value("select happiness_private.notice_in_quiet($1,'2099-01-01 18:00Z')",[B]),false);
 await assert.rejects(db.query("update public.happiness_notice_preferences set quiet_end=quiet_start where user_id=$1",[A]),/happiness_quiet_time_not_identical/);
 await db.query("insert into happiness_private.push_subscriptions(user_id,endpoint,p256dh,auth_secret,created_at) values($1,'https://fcm.googleapis.com/fcm/device',repeat('A',87),repeat('B',22),'2099-01-01 00:00Z')",[A]);
 for(const [verb,expires] of [['mood_care','2099-01-02 02:00Z'],['mood_shared','2099-01-02 02:00Z'],['talk_action_due','2099-01-02 01:00Z'],['talk_due','2099-01-01 22:00Z']]){
  await db.query("insert into public.happiness_notices(recipient,family_id,notice_key,category,verb,created_at,send_after,expires_at) values($1,$2,$3,$4,$3,'2099-01-01 15:00Z','2099-01-01 15:00Z',$5)",[A,F,verb,verb.startsWith('mood')?'mood':'talk',expires]);
 }
 const jobs=async time=>(await db.query('select * from happiness_private.notice_claim_at($1)',[time])).rows;
 assert.equal((await jobs('2099-01-01 16:00Z')).length,0);
 const morning=await jobs('2099-01-02 00:00Z');assert.equal(morning.length,2);
 const sent=(await db.query('select verb from public.happiness_notices where id=any($1::uuid[]) order by verb',[morning.map(j=>j.notice_id)])).rows;
 assert.deepEqual(sent,[{verb:'mood_care'},{verb:'talk_action_due'}]);
 assert.equal((await jobs('2099-01-02 00:00Z')).length,0);
});
