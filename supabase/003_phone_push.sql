-- Owner opt-in subscriptions and a generic once-per-day reminder digest.
-- Apply after 001_family.sql. No publication, Auth config, or family data changes.
begin;
create table happiness_private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.happiness_members(user_id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 25 and 4096),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_secret text not null check (auth_secret ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  last_test_at timestamptz
);
create index happiness_push_subscriptions_user on happiness_private.push_subscriptions (user_id);
create table happiness_private.push_deliveries (
  subscription_id uuid not null references happiness_private.push_subscriptions(id) on delete cascade,
  digest_day date not null,
  state text not null default 'pending' check (state in ('pending','sending','delivered','failed')),
  attempts integer not null default 0 check (attempts between 0 and 4),
  due_at timestamptz not null default now(),
  lease uuid,
  primary key(subscription_id,digest_day)
);
alter table happiness_private.push_subscriptions enable row level security;
alter table happiness_private.push_deliveries enable row level security;
revoke all on happiness_private.push_subscriptions,happiness_private.push_deliveries from public,anon,authenticated,service_role;

-- RPCs run with owner rights but are callable only by the Edge Function service role.
-- User-facing actions pass only an identity verified via Supabase Auth.
create function public.happiness_push_subscribe(actor uuid, sub_endpoint text, sub_key text, sub_auth text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  if not exists(select from public.happiness_members where user_id=actor) then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,0));
  select user_id into existing from happiness_private.push_subscriptions where endpoint=sub_endpoint;
  if existing is not null and existing<>actor then return false; end if;
  if existing is null and (select count(*) from happiness_private.push_subscriptions where user_id=actor)>=8 then return false; end if;
  insert into happiness_private.push_subscriptions(user_id,endpoint,p256dh,auth_secret)
  values (actor,sub_endpoint,sub_key,sub_auth)
  on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_secret=excluded.auth_secret
  where push_subscriptions.user_id=actor;
  return found;
end $$;
create function public.happiness_push_unsubscribe(actor uuid, sub_endpoint text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from happiness_private.push_subscriptions where user_id=actor and endpoint=sub_endpoint;
  return found;
end $$;
create function public.happiness_push_test(actor uuid, sub_endpoint text)
returns table(subscription_id uuid,endpoint text,p256dh text,auth_secret text)
language sql security definer set search_path = '' as $$
  update happiness_private.push_subscriptions s set last_test_at=now()
  where s.user_id=actor and s.endpoint=sub_endpoint and (s.last_test_at is null or s.last_test_at < now()-interval '2 minutes')
  returning s.id,s.endpoint,s.p256dh,s.auth_secret
$$;

-- Evaluated at queueing AND before any retry so future retries do not notify
-- about newly completed/deleted/privatized records.
create function happiness_private.push_due(actor uuid, day date)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from public.happiness_members m join public.happiness_entries e using(family_id)
    where m.user_id=actor and (not e.private or e.author_id=actor)
    and coalesce(e.data->'done','false'::jsonb)<>'true'::jsonb and (
      (e.kind='activity' and e.record_date in (day,day+1))
      or (e.kind='event' and e.data->>'follow'=day::text)
      or (e.kind='anniversary' and (
        substring(e.data->>'date',6,5)=any(array[to_char(day,'MM-DD'),to_char(day+3,'MM-DD')])
        or (substring(e.data->>'date',6,5)='02-29' and (
          (to_char(day,'MM-DD')='02-28' and to_char(day+1,'MM-DD')='03-01') or
          (to_char(day+3,'MM-DD')='02-28' and to_char(day+4,'MM-DD')='03-01')
        ))
      ))
    )
  )
$$;
revoke all on function happiness_private.push_due(uuid,date) from public,anon,authenticated,service_role;
create function happiness_private.push_claim_at(instant timestamptz)
returns table(subscription_id uuid,digest_day date,lease uuid,endpoint text,p256dh text,auth_secret text)
language plpgsql set search_path = '' as $$
declare local_now timestamp := instant at time zone 'Asia/Shanghai';
        local_day date := local_now::date;
begin
  if extract(hour from local_now)<9 or extract(hour from local_now)>=21 then return; end if;
  delete from happiness_private.push_deliveries d where d.digest_day < local_day-30;
  -- Only a boolean due condition leaves this query. Never select title, notes, event details, or recipient labels.
  insert into happiness_private.push_deliveries(subscription_id,digest_day)
  select s.id,local_day from happiness_private.push_subscriptions s
  where happiness_private.push_due(s.user_id,local_day)
  on conflict do nothing;
  return query with picked as (
    select d.subscription_id,d.digest_day from happiness_private.push_deliveries d
    join happiness_private.push_subscriptions s on s.id=d.subscription_id
    where d.digest_day=local_day and d.state in ('pending','sending') and d.due_at<=now() and d.attempts<4
      and happiness_private.push_due(s.user_id,local_day)
    order by d.due_at,d.subscription_id limit 25 for update of d skip locked
  ), claimed as (
    update happiness_private.push_deliveries d set state='sending',attempts=d.attempts+1,
      lease=gen_random_uuid(),due_at=now()+interval '15 minutes'
    from picked p where d.subscription_id=p.subscription_id and d.digest_day=p.digest_day
    returning d.subscription_id,d.digest_day,d.lease
  )
  select c.subscription_id,c.digest_day,c.lease,s.endpoint,s.p256dh,s.auth_secret
  from claimed c join happiness_private.push_subscriptions s on s.id=c.subscription_id;
end $$;
revoke all on function happiness_private.push_claim_at(timestamptz) from public,anon,authenticated,service_role;
create function public.happiness_push_claim()
returns table(subscription_id uuid,digest_day date,lease uuid,endpoint text,p256dh text,auth_secret text)
language sql security definer set search_path = '' as $$
  select * from happiness_private.push_claim_at(now())
$$;
create function public.happiness_push_finish(sub_id uuid, job_day date, job_lease uuid, outcome text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from happiness_private.push_deliveries
    where subscription_id=sub_id and digest_day=job_day and lease=job_lease and state='sending' for update;
  if not found then return false; end if;
  if outcome='expire' then
    delete from happiness_private.push_subscriptions where id=sub_id;
  else
    update happiness_private.push_deliveries set
      state=case when outcome='sent' then 'delivered' when outcome='retry' and attempts<4 then 'pending' else 'failed' end,
      lease=null, due_at=now()+ make_interval(mins=>15*attempts)
    where subscription_id=sub_id and digest_day=job_day and lease=job_lease;
  end if;
  return found;
end $$;
create function public.happiness_push_expire(sub_id uuid, actor uuid)
returns void language sql security definer set search_path = '' as $$
  delete from happiness_private.push_subscriptions where id=sub_id and user_id=actor
$$;
revoke all on function public.happiness_push_subscribe(uuid,text,text,text), public.happiness_push_unsubscribe(uuid,text),
public.happiness_push_test(uuid,text), public.happiness_push_claim(), public.happiness_push_finish(uuid,date,uuid,text),
public.happiness_push_expire(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.happiness_push_subscribe(uuid,text,text,text), public.happiness_push_unsubscribe(uuid,text),
public.happiness_push_test(uuid,text), public.happiness_push_claim(), public.happiness_push_finish(uuid,date,uuid,text),
public.happiness_push_expire(uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
