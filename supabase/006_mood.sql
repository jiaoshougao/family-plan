-- Today's mood: additive migration, no production data rewritten. Apply after 005 (mood notice category).
begin;
create table public.happiness_moods (
 id uuid primary key default gen_random_uuid(),
 family_id uuid not null references public.happiness_families(id),
 author_id uuid not null references public.happiness_members(user_id) on delete cascade,
 mood_day date not null,
 mood text not null check(mood in ('happy','joy','calm','hurt','angry')),
 description text not null default '' check(char_length(description)<=1000),
 shared_at timestamptz,
 care_seen boolean not null default false,
 rev integer not null default 1,
 updated_at timestamptz not null default now(),
 unique(family_id,author_id,mood_day)
);
create index happiness_mood_partner on public.happiness_moods(family_id,shared_at desc,id) where shared_at is not null;
create table public.happiness_mood_replies (
 mood_id uuid primary key references public.happiness_moods(id) on delete cascade,
 responder uuid not null references public.happiness_members(user_id) on delete cascade,
 reaction text not null check(reaction in ('hug','listen','together')),
 created_at timestamptz not null default now()
);
alter table public.happiness_moods enable row level security;
alter table public.happiness_mood_replies enable row level security;
revoke all on public.happiness_moods,public.happiness_mood_replies from public,anon,authenticated,service_role;
grant select(id, family_id, author_id, mood_day, mood, description, shared_at, rev, updated_at) on public.happiness_moods to authenticated;
grant select on public.happiness_mood_replies to authenticated;
create policy mood_read on public.happiness_moods for select to authenticated using (
 happiness_private.has_family(family_id) and (author_id=(select auth.uid()) or shared_at is not null)
);
create policy mood_reply_read on public.happiness_mood_replies for select to authenticated using (
 exists(select from public.happiness_moods m where m.id=mood_id and m.shared_at is not null
   and ((select auth.uid()) in (m.author_id,responder)))
);

-- Read with the caller's RLS. Partner result is either their most recent active share
-- or a still-visible record explicitly opened from a notification.
create function public.happiness_mood_get(month_start date default null, focus_mood uuid default null) returns jsonb
language sql stable set search_path='' as $$
 with config as (
  select (now() at time zone 'Asia/Shanghai')::date as day,
   date_trunc('month',coalesce(month_start,(now() at time zone 'Asia/Shanghai')::date))::date as mon
 ), mine as (
  select m.id,m.mood_day,m.mood,m.description,m.shared_at,m.rev,
   (select r.reaction from public.happiness_mood_replies r where r.mood_id=m.id) as reaction
  from public.happiness_moods m,config c where m.author_id=(select auth.uid())
    and (m.mood_day between c.day-6 and c.day or (m.mood_day>=c.mon and m.mood_day<c.mon+interval '1 month'))
 ), partner as (
  select m.id,m.author_id,m.mood_day,m.mood,m.description,m.shared_at,
   (select r.reaction from public.happiness_mood_replies r where r.mood_id=m.id) as reaction
  from public.happiness_moods m where m.author_id<>(select auth.uid()) and m.shared_at is not null
  and (focus_mood is null or m.id=focus_mood) order by m.shared_at desc,m.id desc limit 1
 )
 select jsonb_build_object(
 'day',c.day,'recent',coalesce((select jsonb_agg(to_jsonb(m) order by m.mood_day) from mine m where m.mood_day between c.day-6 and c.day),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(m) order by m.mood_day) from mine m where m.mood_day>=c.mon and m.mood_day<c.mon+interval '1 month'),'[]'),
 'partner',(select to_jsonb(p) from partner p),
 'focus_day',(select m.mood_day from public.happiness_moods m where m.id=focus_mood and m.author_id=(select auth.uid()))
 ) from config c
$$;

create function public.happiness_mood_save(mood_code text,mood_text text,share_it boolean,expected_rev integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare who uuid:=auth.uid(); fam uuid; d date:=(now() at time zone 'Asia/Shanghai')::date;
 at_time timestamptz:=statement_timestamp(); rec public.happiness_moods; sent_care boolean;
 do_notice text; body text:=btrim(coalesce(mood_text,''));
begin
 select family_id into fam from public.happiness_members where user_id=who;
 if fam is null then raise sqlstate '42501' using message='Family membership required'; end if;
 if mood_code is null or mood_code not in ('happy','joy','calm','hurt','angry') or share_it is null
  or expected_rev is null or expected_rev<0 or char_length(body)>1000
 then raise sqlstate '22023' using message='Invalid mood fields'; end if;

 -- Serialize daily create and edits, including two tabs attempting the first entry.
 perform pg_advisory_xact_lock(hashtextextended('mood:'||fam::text||':'||who::text||':'||d::text,0));
 select * into rec from public.happiness_moods where family_id=fam and author_id=who and mood_day=d for update;
 if found and (rec.mood,rec.description,rec.shared_at is not null)=(mood_code,body,share_it) then
  return jsonb_build_object('id',rec.id,'rev',rec.rev);
 end if;
 if coalesce(rec.rev,0)<>expected_rev then
  raise sqlstate '40001' using message='Mood changed on another device';
 end if;
 sent_care:=share_it and mood_code in ('hurt','angry') and not coalesce(rec.care_seen,false);
 if rec.id is null then
  insert into public.happiness_moods(family_id,author_id,mood_day,mood,description,shared_at,care_seen)
  values(fam,who,d,mood_code,body,case when share_it then at_time end,sent_care) returning * into rec;
 else
  update public.happiness_moods set mood=mood_code,description=body,
   shared_at=case when share_it then at_time end, rev=rev+1,updated_at=at_time,care_seen=care_seen or sent_care
  where id=rec.id returning * into rec;
 end if;
 if not share_it then
  -- Entry-specific; linked not-yet-sent delivery jobs cascade away.
  delete from public.happiness_notices where family_id=fam and entry_id='mood:'||rec.id and category='mood';
 else
  do_notice:=case when sent_care then 'mood_care' else 'mood_shared' end;
  if mood_code not in ('hurt','angry') then
   update public.happiness_notices set verb='mood_shared' where family_id=fam and entry_id='mood:'||rec.id
    and category='mood' and verb='mood_care';
  end if;
  insert into public.happiness_notices(recipient,family_id,actor_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
  select m.user_id,fam,who,'mood:'||rec.id,'mood',do_notice,'mood-share:'||rec.id,at_time,at_time,at_time+interval '12 hours'
  from public.happiness_members m where m.family_id=fam and m.user_id<>who
  on conflict(recipient,notice_key) do update
   set verb=excluded.verb, read_at=null,created_at=excluded.created_at, send_after=excluded.send_after, expires_at=excluded.expires_at
   where sent_care;
 end if;
 return jsonb_build_object('id',rec.id,'rev',rec.rev);
end $$;

create function public.happiness_mood_revoke(mood_id uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare who uuid:=auth.uid(); rec public.happiness_moods; fam uuid;
begin
 select family_id into fam from public.happiness_members where user_id=who;
 select * into rec from public.happiness_moods m where m.id=mood_id and m.author_id=who and m.family_id=fam for update;
 if not found then raise sqlstate '42501' using message='Mood unavailable'; end if;
 update public.happiness_moods set shared_at=null,updated_at=statement_timestamp(),rev=rev+1
  where id=rec.id and shared_at is not null;
 delete from public.happiness_notices where family_id=fam and entry_id='mood:'||rec.id and category='mood';
 return true;
end $$;

create function public.happiness_mood_reply(mood_id uuid,reaction_code text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare who uuid:=auth.uid(); fam uuid; rec public.happiness_moods; at_time timestamptz:=statement_timestamp();
begin
 select family_id into fam from public.happiness_members where user_id=who;
 if reaction_code is null or reaction_code not in ('hug','listen','together') then
  raise sqlstate '22023' using message='Invalid reply'; end if;
 select * into rec from public.happiness_moods m where m.id=mood_id and m.author_id<>who and m.family_id=fam
  and m.shared_at is not null for update;
 if not found then raise sqlstate '42501' using message='Mood unavailable'; end if;

 insert into public.happiness_mood_replies(mood_id,responder,reaction)
 values(rec.id,who,reaction_code) on conflict on constraint happiness_mood_replies_pkey do nothing;
 if found then
  insert into public.happiness_notices(recipient,family_id,actor_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
  values(rec.author_id,fam,who,'mood:'||rec.id,'mood','mood_reply','mood-reply:'||rec.id,at_time,at_time,at_time+interval '12 hours')
  on conflict(recipient,notice_key) do nothing;
 end if;
 return true;
end $$;

revoke all on function public.happiness_mood_get(date,uuid),public.happiness_mood_save(text,text,boolean,integer),
 public.happiness_mood_revoke(uuid),public.happiness_mood_reply(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.happiness_mood_get(date,uuid),public.happiness_mood_save(text,text,boolean,integer),
 public.happiness_mood_revoke(uuid),public.happiness_mood_reply(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
