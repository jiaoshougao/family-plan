begin;
alter table happiness_private.push_subscriptions add column detailed_preview boolean not null default false, add column preview_enabled_at timestamptz;

create function public.happiness_push_preview(actor uuid,sub_endpoint text,enabled boolean default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare result boolean;
begin
 if enabled is not null then
   update happiness_private.push_subscriptions s set detailed_preview=enabled, preview_enabled_at=case when enabled then coalesce(s.preview_enabled_at,statement_timestamp()) end
   where s.user_id=actor and s.endpoint=sub_endpoint returning s.detailed_preview into result;
 else
   select s.detailed_preview into result from happiness_private.push_subscriptions s
   where s.user_id=actor and s.endpoint=sub_endpoint;
 end if;
 return result;
end $$;
create or replace function happiness_private.notice_allowed(n public.happiness_notices)
returns boolean language sql stable set search_path='' as $$
 select case
 when n.category='period' then happiness_private.period_allowed(n)
 when n.category='mood' and n.verb='mood_share_preview' then coalesce(p.mood_care,true) and exists(
   select from public.happiness_moods m where 'mood:'||m.id=n.entry_id and m.family_id=n.family_id
   and m.author_id=n.actor_id and m.author_id<>n.recipient and m.shared_at is not null and m.mood=n.milestone)
 when n.category='mood' then (n.verb='mood_care' and coalesce(p.mood_care,true))
 when n.category='talk' and n.verb='talk_ready' then coalesce(p.talk,true) and exists(
   select from public.happiness_talk_sessions t where 'talk:'||t.id=n.entry_id and t.family_id=n.family_id
   and n.notice_key='talk-ready:'||t.id||':'||t.current_version and 2=(
     select count(*) from public.happiness_talk_answers a join public.happiness_members m
     on m.user_id=a.author_id and m.family_id=t.family_id
     where a.session_id=t.id and a.version=t.current_version and a.state='agreed'))
 when n.category='talk' then coalesce(p.talk,true)
 when n.category='surprise' and not coalesce(p.surprise,true) then false
 when n.milestone='plan_3d' then coalesce(p.plan_3d,true)
 when n.milestone='plan_1d' then coalesce(p.plan_1d,true)
 when n.milestone='plan_today' then coalesce(p.plan_today,true)
 when n.milestone='plan_1h' then coalesce(p.plan_1h,true)
 when n.milestone='date_7d' then coalesce(p.date_7d,true)
 when n.milestone='date_3d' then coalesce(p.date_3d,true)
 when n.milestone='date_1d' then coalesce(p.date_1d,true)
 when n.milestone='date_today' then coalesce(p.date_today,true)
 when n.category='plans' then coalesce(p.plan_changes,true)
 when n.category='dates' then coalesce(p.date_changes,true)
 when n.category='care' then coalesce(p.care,true)
 when n.category='fund' then coalesce(p.fund,false)
 when n.category='checkin' then coalesce(p.checkin,false)
 when n.category='album' then coalesce(p.album,false)
 when n.category='wishes' then coalesce(p.wishes,false)
 else false end
 from (values(1)) x(k) left join public.happiness_notice_preferences p on p.user_id=n.recipient
$$;

-- Only live share events, never backfill. Existing mood_care continues independently.
create function happiness_private.mood_preview_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is distinct from new.author_id or new.shared_at is null then return null; end if;
 if tg_op='UPDATE' and (new.shared_at,new.mood) is not distinct from (old.shared_at,old.mood) then return null; end if;
 if tg_op='UPDATE' and old.shared_at is not null and new.mood=old.mood then return null; end if;
 insert into public.happiness_notices(recipient,family_id,actor_id,entry_id,category,verb,notice_key,milestone,created_at,send_after,expires_at)
 select p.user_id,new.family_id,new.author_id,'mood:'||new.id,'mood','mood_share_preview',
 'mood-preview:'||new.id||':'||new.rev,new.mood,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '12 hours'
 from public.happiness_members p where p.family_id=new.family_id and p.user_id<>new.author_id

 and not (new.mood in ('hurt','angry') and new.care_seen and (tg_op='INSERT' or not old.care_seen))
 on conflict do nothing;
 return null;
end $$;
create trigger mood_preview_event after insert or update on public.happiness_moods for each row execute function happiness_private.mood_preview_event();

-- 006 emits a generic inbox item after the mood trigger. Keep only the new
-- item when both rows refer to the exact same share; do not touch history.
create function happiness_private.skip_duplicate_mood_share() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.category='mood' and new.verb='mood_shared' and exists (
   select from public.happiness_notices n where n.category='mood' and n.verb='mood_share_preview'
   and (n.recipient,n.family_id,n.actor_id,n.entry_id,n.created_at)=
       (new.recipient,new.family_id,new.actor_id,new.entry_id,new.created_at)
 ) then return null; end if;
 return new;
end $$;
create trigger skip_duplicate_mood_share before insert on public.happiness_notices
 for each row when (new.category='mood' and new.verb='mood_shared')
 execute function happiness_private.skip_duplicate_mood_share();

create function happiness_private.talk_ready_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare t public.happiness_talk_sessions;
begin
 if new.state<>'agreed' or new.author_id is distinct from auth.uid() then return null; end if;
 select * into t from public.happiness_talk_sessions where id=new.session_id and current_version=new.version;
 if not found or 2<>(select count(*) from public.happiness_talk_answers a join public.happiness_members m
 on m.user_id=a.author_id and m.family_id=t.family_id where a.session_id=t.id and a.version=new.version and a.state='agreed')
 then return null; end if;
 insert into public.happiness_notices(recipient,family_id,actor_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
 select m.user_id,t.family_id,new.author_id,'talk:'||t.id,'talk','talk_ready',
 'talk-ready:'||t.id||':'||new.version,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '12 hours'
 from public.happiness_members m where m.family_id=t.family_id and m.user_id<>new.author_id
 on conflict do nothing;
 return null;
end $$;
create trigger talk_ready_event after insert or update on public.happiness_talk_answers for each row execute function happiness_private.talk_ready_event();

-- Return null for an invalid lease or stale special event, {} for an authorized generic delivery.
create function public.happiness_push_notice_preview(sub_id uuid,item_id uuid,job_lease uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare n public.happiness_notices; enabled boolean; active_since timestamptz; label text; mood_row public.happiness_moods;
 care_row public.happiness_entries; ts public.happiness_talk_sessions; detail jsonb; due text;
begin
 if not public.happiness_push_notice_check(sub_id,item_id,job_lease) then return null; end if;
 select * into n from public.happiness_notices where id=item_id;
 select s.detailed_preview,s.preview_enabled_at into enabled,active_since from happiness_private.push_subscriptions s where s.id=sub_id and s.user_id=n.recipient;
 if enabled is null then return null; end if;
 enabled:=enabled and active_since is not null and n.created_at>=active_since;
 select case m.slot when 1 then '老公' when 2 then '老婆' else '对方' end into label
 from public.happiness_members m where m.family_id=n.family_id and m.user_id=n.actor_id;
 if n.category='mood' and n.verb in ('mood_care','mood_share_preview') then
   select * into mood_row from public.happiness_moods m where 'mood:'||m.id=n.entry_id
     and m.family_id=n.family_id and m.author_id=n.actor_id and m.shared_at is not null;
   if not found or label is null or n.actor_id=n.recipient then return null; end if;
   if n.verb='mood_share_preview' and n.milestone is distinct from mood_row.mood then return null; end if;
   if enabled then detail:=jsonb_build_object('kind','mood_preview','actor',label,'mood',mood_row.mood,
      'photo',nullif(to_jsonb(mood_row)->>'photo_path','') is not null); end if;
 elsif n.category='talk' and n.verb='talk_ready' then
   select * into ts from public.happiness_talk_sessions t where 'talk:'||t.id=n.entry_id and t.family_id=n.family_id;
   if not found or n.notice_key<>'talk-ready:'||ts.id||':'||ts.current_version or 2<>(
       select count(*) from public.happiness_talk_answers a join public.happiness_members m
       on m.user_id=a.author_id and m.family_id=n.family_id where a.session_id=ts.id and a.version=ts.current_version and a.state='agreed')
     then return null; end if;
   if enabled then detail:=jsonb_build_object('kind','talk_ready_preview','date',to_char(ts.week_of,'YYYY-MM-DD')); end if;
 elsif n.category='talk' and n.verb in ('talk_due','talk_action_due') and enabled then
   detail:=jsonb_build_object('kind',case n.verb when 'talk_due' then 'talk_due_preview' else 'talk_action_preview' end,
     'date',to_char(n.send_after at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI'));
 elsif n.category='care' and enabled and n.verb in ('created','edited','completed','followed','shared','due') then
   select * into care_row from public.happiness_entries e where e.family_id=n.family_id and e.id=n.entry_id and e.kind='event' and not e.private;
   if found then
     due:=care_row.data->>'follow';
     if n.verb='due' and (care_row.data->'done'='true'::jsonb or due is distinct from to_char(n.send_after at time zone 'Asia/Shanghai','YYYY-MM-DD')) then return null; end if;
     detail:=jsonb_build_object('kind','care_preview','actor',coalesce(label,case when n.verb='due' then '跟进提醒' else '对方' end),'action',n.verb,
       'date',case when due~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then due end);
   end if;
 end if;
 return coalesce(detail,'{}'::jsonb);
end $$;
revoke all on function happiness_private.mood_preview_event(),happiness_private.talk_ready_event(),happiness_private.skip_duplicate_mood_share(),
 public.happiness_push_preview(uuid,text,boolean),public.happiness_push_notice_preview(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.happiness_push_preview(uuid,text,boolean),public.happiness_push_notice_preview(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
