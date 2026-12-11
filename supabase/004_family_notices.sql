-- Additive notice inbox and per-device delivery queue. Apply after 003.
begin;
create table public.happiness_notices (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references public.happiness_members(user_id) on delete cascade,
 family_id uuid not null references public.happiness_families(id),
 actor_id uuid,
 entry_id text,
 category text not null check(category in ('plans','care','dates','fund','checkin','album','wishes','surprise')),
 verb text not null,
 notice_key text not null,
 milestone text,
 items integer not null default 1,
 created_at timestamptz not null,
 read_at timestamptz,
 send_after timestamptz not null,
 expires_at timestamptz not null,
 unique(recipient,notice_key)
);
create index happiness_notices_inbox on public.happiness_notices(recipient,created_at desc,id);
create index happiness_notices_queue on public.happiness_notices(send_after,expires_at);
create index happiness_notices_entry on public.happiness_notices(family_id,entry_id);
alter table public.happiness_notices enable row level security;
revoke all on public.happiness_notices from public,anon,authenticated,service_role;
grant select(id,actor_id,entry_id,category,verb,milestone,items,created_at,read_at) on public.happiness_notices to authenticated;
grant update(read_at) on public.happiness_notices to authenticated;
create policy happiness_notice_view on public.happiness_notices for select to authenticated
 using (recipient=(select auth.uid()) and happiness_private.has_family(family_id));
create policy happiness_notice_read on public.happiness_notices for update to authenticated
 using (recipient=(select auth.uid()) and happiness_private.has_family(family_id))
 with check (recipient=(select auth.uid()) and happiness_private.has_family(family_id));
create function public.happiness_notice_unread() returns bigint
language sql stable set search_path='' as $$
 select count(id) from public.happiness_notices where read_at is null
$$;
revoke all on function public.happiness_notice_unread() from public,anon,authenticated,service_role;
grant execute on function public.happiness_notice_unread() to authenticated;
create table public.happiness_notice_preferences (
 user_id uuid primary key default auth.uid() references public.happiness_members(user_id) on delete cascade,
 plan_changes boolean not null default true,
 care boolean not null default true,
 date_changes boolean not null default true,
 fund boolean not null default false,
 checkin boolean not null default false,
 album boolean not null default false,
 wishes boolean not null default false,
 surprise boolean not null default true,
 plan_3d boolean not null default true, plan_1d boolean not null default true,
 plan_today boolean not null default true, plan_1h boolean not null default true,
 date_7d boolean not null default true, date_3d boolean not null default true,
 date_1d boolean not null default true, date_today boolean not null default true
);
alter table public.happiness_notice_preferences enable row level security;
revoke all on public.happiness_notice_preferences from public,anon,authenticated,service_role;
grant select,insert,update on public.happiness_notice_preferences to authenticated;
create policy happiness_preference_owner on public.happiness_notice_preferences for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create table happiness_private.notice_jobs (
 subscription_id uuid references happiness_private.push_subscriptions(id) on delete cascade,
 notice_id uuid references public.happiness_notices(id) on delete cascade,
 due_at timestamptz not null,
 attempts integer not null default 0,
 state text not null default 'pending' check(state in ('pending','sending','delivered','failed')),
 lease uuid,
 primary key(subscription_id,notice_id)
);
alter table happiness_private.notice_jobs enable row level security;
revoke all on happiness_private.notice_jobs from public,anon,authenticated,service_role;
create table happiness_private.notice_start (started_at timestamptz not null default now());
insert into happiness_private.notice_start default values;
alter table happiness_private.notice_start enable row level security;
revoke all on happiness_private.notice_start from public,anon,authenticated,service_role;

create function happiness_private.notice_allowed(n public.happiness_notices)
returns boolean language sql stable set search_path='' as $$
 select case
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
-- Only logical changes count. A private record never produces a partner event.
create function happiness_private.record_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare who uuid := auth.uid(); r public.happiness_entries;
 cat text; action text; at_time timestamptz:=statement_timestamp(); when_send timestamptz:=at_time;
 key text; link text;
begin
 if tg_op='DELETE' then r:=old; else r:=new; end if;
 if tg_op='UPDATE' then
  if (new.private,new.record_date,new.amount_cents,new.data) is not distinct from
     (old.private,old.record_date,old.amount_cents,old.data) then return null; end if;
  if new.private and not old.private then
   delete from public.happiness_notices n
   where n.family_id=r.family_id and n.entry_id=r.id and n.recipient<>r.author_id;
  end if;
 end if;
 if tg_op='DELETE' or tg_op='UPDATE' then
   -- Invalidate pending reminders on removal, completion, moved schedule or privacy changes.
   if tg_op='DELETE' or (new.private,new.record_date,new.data->>'time',new.data->>'follow',new.data->>'date',new.data->'done')
      is distinct from (old.private,old.record_date,old.data->>'time',old.data->>'follow',old.data->>'date',old.data->'done') then
     update public.happiness_notices n set expires_at=least(n.expires_at,at_time)
     where n.family_id=r.family_id and n.entry_id=r.id and n.milestone is not null;
   end if;
 end if;
 if who is null or r.private or r.origin='legacy_v1'
   or not exists(select from public.happiness_members where user_id=who and family_id=r.family_id) then return null; end if;
 cat:=case r.kind when 'activity' then 'plans' when 'year' then 'plans'
 when 'month' then 'plans' when 'event' then 'care' when 'expense' then 'fund'
 when 'photo' then 'album' when 'wish' then 'wishes' when 'anniversary' then 'dates' end;
 action:=case tg_op when 'INSERT' then 'created' when 'DELETE' then 'removed' else 'edited' end;
 if tg_op='UPDATE' then
   if old.private and not new.private then action:='shared';
   elsif new.data->'done'='true'::jsonb and old.data->'done' is distinct from 'true'::jsonb then action:='completed';
   elsif r.kind='activity' and (new.record_date,new.data->>'time') is distinct from (old.record_date,old.data->>'time') then action:='rescheduled';
   elsif r.kind='event' and new.data->>'result' is distinct from old.data->>'result' then action:='followed';
   elsif r.kind='month' and new.data->'checks' is distinct from old.data->'checks' then cat:='checkin';action:='checked';
   end if;
 elsif tg_op='INSERT' and r.kind='month' and exists(
   select from jsonb_array_elements(case when jsonb_typeof(r.data->'checks')='array' then r.data->'checks' else '[]'::jsonb end) x
   where x='true'::jsonb) then cat:='checkin';action:='checked';
 end if;
 link:=r.id;
 if r.kind='photo' and tg_op='INSERT' then
   when_send:=date_trunc('minute',at_time)+interval '1 minute';
   key:='album:'||who||':'||extract(epoch from when_send);
   link:=null;
 else
   key:='change:'||gen_random_uuid();
 end if;
 insert into public.happiness_notices(recipient,family_id,actor_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
 select p.user_id,r.family_id,who,link,cat,action,key,at_time,when_send,when_send+interval '12 hours'
 from public.happiness_members p where p.family_id=r.family_id and p.user_id<>who
 on conflict(recipient,notice_key) do update set items=happiness_notices.items+1;
 return null;
end $$;
create trigger queue_happiness_notice after insert or update or delete on public.happiness_entries
 for each row execute function happiness_private.record_notice();

-- Compute scheduled timestamps in Beijing time. Only actionable recent windows are queued.
create function happiness_private.notice_tick(instant timestamptz) returns void
language sql volatile set search_path='' as $$
 with clock as (select (instant at time zone 'Asia/Shanghai')::date as day),
 candidates as (
 select e.*, k.code,k.due at time zone 'Asia/Shanghai' as due,
   case when e.private then 'surprise' when e.kind='activity' then 'plans'
        when e.kind='event' then 'care' else 'dates' end cat
 from public.happiness_entries e cross join clock c
 cross join lateral (
 select case when e.data->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (e.data->>'time')::time end t,
   case when e.data->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then right(e.data->>'date',5) end mmdd
 ) v
 cross join lateral (
  select code, d+time '09:00' due from (values ('plan_3d',e.record_date-3),('plan_1d',e.record_date-1),('plan_today',e.record_date)) s(code,d)
   where e.kind='activity' and (code<>'plan_today' or v.t is null or v.t>time '09:00')
  union all select 'plan_today',e.record_date+v.t where e.kind='activity' and v.t<=time '09:00'
  union all select 'plan_1h',e.record_date+v.t-interval '1 hour' where e.kind='activity' and v.t is not null
  union all select 'care_today',c.day+time '09:00' where e.kind='event' and e.data->>'follow'=c.day::text
  union all select code,c.day+time '09:00' from (values ('date_7d',7),('date_3d',3),('date_1d',1),('date_today',0)) a(code,offset_days)
    where e.kind='anniversary' and (to_char(c.day+offset_days,'MM-DD')=v.mmdd
     or (v.mmdd='02-29' and to_char(c.day+offset_days,'MM-DD')='02-28' and to_char(c.day+offset_days+1,'MM-DD')='03-01'))
 ) k
 where coalesce(e.data->'done','false'::jsonb)<>'true'::jsonb
 )
 insert into public.happiness_notices(recipient,family_id,entry_id,category,verb,notice_key,milestone,created_at,send_after,expires_at)
 select p.user_id,e.family_id,e.id,e.cat,'due',
 'due:'||e.id||':'||e.code||':'||extract(epoch from e.due)||':'||
   case when e.kind='activity' then e.record_date::text||':'||coalesce(e.data->>'time','')||':'||e.private
        when e.kind='anniversary' then coalesce(e.data->>'date','') else '' end,
 e.code,e.due,e.due,
 e.due+case when e.code='plan_1h' then interval '1 hour' else interval '12 hours' end
 from candidates e join public.happiness_members p on p.family_id=e.family_id
 where (not e.private or e.author_id=p.user_id)
 and e.due <= instant and e.due >= (select started_at from happiness_private.notice_start)
 and e.due + case when e.code='plan_1h' then interval '1 hour' else interval '12 hours' end > instant
 on conflict(recipient,notice_key) do nothing
$$;
create function happiness_private.notice_claim_at(instant timestamptz)
returns table(subscription_id uuid,notice_id uuid,lease uuid,endpoint text,p256dh text,auth_secret text)
language plpgsql set search_path='' as $$
begin
 perform happiness_private.notice_tick(instant);
 -- Drop only system-generated inbox history after 90 days, not business data.
 delete from public.happiness_notices n where n.created_at<instant-interval '90 days';
 insert into happiness_private.notice_jobs(subscription_id,notice_id,due_at)
 select s.id,n.id,n.send_after from public.happiness_notices n
 join happiness_private.push_subscriptions s on s.user_id=n.recipient and s.created_at<=n.created_at
 where n.send_after<=instant and n.expires_at>instant and happiness_private.notice_allowed(n)
 on conflict do nothing;
 return query with picked as (
  select j.subscription_id,j.notice_id from happiness_private.notice_jobs j
  join public.happiness_notices n on n.id=j.notice_id
  join public.happiness_members m on m.user_id=n.recipient and m.family_id=n.family_id
  where n.expires_at>instant and j.due_at<=instant and j.state in ('pending','sending')
  and j.attempts<4 and happiness_private.notice_allowed(n)
  order by j.due_at,j.notice_id,j.subscription_id limit 25
  for update of j skip locked
 ), claimed as (
  update happiness_private.notice_jobs j set state='sending',attempts=j.attempts+1,lease=gen_random_uuid(),due_at=instant+interval '5 minutes'
  from picked p where (j.subscription_id,j.notice_id)=(p.subscription_id,p.notice_id)
  returning j.subscription_id,j.notice_id,j.lease
 )
 select c.subscription_id,c.notice_id,c.lease,s.endpoint,s.p256dh,s.auth_secret
 from claimed c join happiness_private.push_subscriptions s on s.id=c.subscription_id;
end $$;
create function public.happiness_push_notice_claim()
returns table(subscription_id uuid,notice_id uuid,lease uuid,endpoint text,p256dh text,auth_secret text)
language sql security definer set search_path='' as $$
 select * from happiness_private.notice_claim_at(now())
$$;
create function public.happiness_push_notice_check(sub_id uuid,item_id uuid,job_lease uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from happiness_private.notice_jobs j
 join public.happiness_notices n on n.id=j.notice_id
 join happiness_private.push_subscriptions s on s.id=j.subscription_id and s.user_id=n.recipient
 join public.happiness_members m on m.user_id=n.recipient and m.family_id=n.family_id
 where j.subscription_id=sub_id and j.notice_id=item_id and j.lease=job_lease and j.state='sending'
 and n.expires_at>now() and happiness_private.notice_allowed(n))
$$;
create function public.happiness_push_notice_finish(sub_id uuid,item_id uuid,job_lease uuid,outcome text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform from happiness_private.notice_jobs where subscription_id=sub_id and notice_id=item_id and lease=job_lease and state='sending' for update;
 if not found then return false; end if;
 if outcome='expire' then delete from happiness_private.push_subscriptions where id=sub_id;
 else update happiness_private.notice_jobs j set state=case when outcome='sent' then 'delivered'
  when outcome='retry' and j.attempts<4 then 'pending' else 'failed' end,
  lease=null,due_at=now()+make_interval(mins=>5*j.attempts)
  where j.subscription_id=sub_id and j.notice_id=item_id and j.lease=job_lease;
 end if;
 return found;
end $$;
revoke all on function happiness_private.notice_allowed(public.happiness_notices),
 happiness_private.record_notice(), happiness_private.notice_tick(timestamptz),
 happiness_private.notice_claim_at(timestamptz),public.happiness_push_notice_claim(),
 public.happiness_push_notice_finish(uuid,uuid,uuid,text),public.happiness_push_notice_check(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.happiness_push_notice_claim(),public.happiness_push_notice_finish(uuid,uuid,uuid,text),public.happiness_push_notice_check(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
