-- 010: private menstrual records and consented reminders. Apply after 009.
begin;
create table public.happiness_periods (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.happiness_members(user_id) on delete cascade,
 start_day date not null,
 end_day date,
 check(end_day is null or end_day>=start_day),
 unique(owner_id,start_day)
);
create unique index happiness_period_one_open on public.happiness_periods(owner_id) where end_day is null;
create table public.happiness_period_preferences (
 owner_id uuid primary key references public.happiness_members(user_id) on delete cascade,
 partner_id uuid references public.happiness_members(user_id) on delete set null,
 detailed_push boolean not null default false
);
alter table public.happiness_periods enable row level security;
alter table public.happiness_period_preferences enable row level security;
revoke all on public.happiness_periods,public.happiness_period_preferences from public,anon,authenticated,service_role;
grant select on public.happiness_periods,public.happiness_period_preferences to authenticated;
create policy period_own on public.happiness_periods for select to authenticated using(owner_id=(select auth.uid()));
create policy period_prefs_own on public.happiness_period_preferences for select to authenticated using(owner_id=(select auth.uid()));

create function happiness_private.period_estimate(owner uuid)
returns table(anchor date,lo date,hi date)
language sql stable set search_path='' as $$
 with recent as (
  select start_day,end_day from public.happiness_periods where owner_id=owner order by start_day desc limit 4
 ), spans as (select start_day-lag(start_day) over(order by start_day) n from recent)
 select last_day.start_day+p.mid,last_day.start_day+p.mid-p.width,last_day.start_day+p.mid+p.width
 from (select start_day,end_day from recent order by start_day desc limit 1) last_day
 cross join lateral (
  select (array_agg(n order by n))[2] mid,greatest(2,max(n)-min(n)) width
  from spans where n is not null having count(*)=3 and min(n)>=14 and max(n)<=60 and max(n)-min(n)<=7
 ) p where last_day.end_day is not null
$$;
create function public.happiness_period_get() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); fid uuid; d date:=(now() at time zone 'Asia/Shanghai')::date;
begin
 select family_id into fid from public.happiness_members where user_id=me;
 if fid is null then raise exception 'not a family member' using errcode='42501'; end if;
 return jsonb_build_object('today',d,
  'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.start_day) from
     (select id,start_day,end_day from public.happiness_periods where owner_id=me) r),'[]'::jsonb),
  'forecast',(select to_jsonb(e) from happiness_private.period_estimate(me) e where e.hi>=d),
  'shared',exists(select from public.happiness_period_preferences p join public.happiness_members m on m.user_id=p.partner_id
     where p.owner_id=me and m.family_id=fid and m.user_id<>me),
  'details',coalesce((select detailed_push from public.happiness_period_preferences where owner_id=me),false));
end $$;
create function public.happiness_period_change(action text, input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); fid uuid; peer uuid; target public.happiness_periods%rowtype;
 d date:=(now() at time zone 'Asia/Shanghai')::date; a date; z date;
begin
 select family_id into fid from public.happiness_members where user_id=me for update;
 if fid is null then raise exception 'not a family member' using errcode='42501'; end if;
 if action='prefs' then
  if (input->>'share')::boolean then
   select user_id into peer from public.happiness_members where family_id=fid and user_id<>me
   and (select count(*) from public.happiness_members where family_id=fid)=2;
   if peer is null then raise exception '未找到唯一的另一位家庭成员'; end if;
  end if;
  insert into public.happiness_period_preferences(owner_id,partner_id,detailed_push)
   values(me,peer,coalesce((input->>'details')::boolean,false))
  on conflict(owner_id) do update set partner_id=excluded.partner_id,detailed_push=excluded.detailed_push;
  if peer is null then
   update public.happiness_notices n set expires_at=least(n.expires_at,now())
   where category='period' and actor_id=me and recipient<>me and expires_at>now();
  end if;
  return public.happiness_period_get();
 end if;
 a:=(input->>'day')::date;
 if a is null or a>d or a<d-36525 then raise exception '日期无效或是未来日期'; end if;
 if action='end' then
  select * into target from public.happiness_periods where owner_id=me and end_day is null and start_day<=a;
  if target.id is null then raise exception '请先记录这次经期的开始日期'; end if;
  z:=a;a:=target.start_day;
 elsif action='edit' then
  select * into target from public.happiness_periods where id=(input->>'id')::uuid and owner_id=me;
  if target.id is null then raise exception '记录不存在' using errcode='42501'; end if;
  z:=nullif(input->>'end','')::date;
 elsif action<>'start' or action is null then
  raise exception '操作无效';
 end if;
 if z<a or z>d then raise exception '结束日期不能早于开始或晚于今天'; end if;
 if exists(select from public.happiness_periods x where x.owner_id=me and x.id is distinct from target.id
     and x.start_day<=coalesce(z,d) and coalesce(x.end_day,d)>=a) then raise exception '日期与已有记录重叠，请用原记录的更正入口'; end if;
 if target.id is null then insert into public.happiness_periods(owner_id,start_day,end_day) values(me,a,z);
 else update public.happiness_periods set start_day=a,end_day=z where id=target.id and owner_id=me; end if;
 update public.happiness_notices n set expires_at=least(n.expires_at,now())
 where category='period' and actor_id=me and expires_at>now()
 and not exists(select from happiness_private.period_estimate(me) e
   where (n.send_after at time zone 'Asia/Shanghai')::date between e.anchor-7 and e.anchor-1
     and split_part(n.notice_key,':',4)=e.anchor::text);
 return public.happiness_period_get();
end $$;

alter table public.happiness_notices drop constraint happiness_notices_category_check,
 add constraint happiness_notices_category_check check(category in ('plans','care','dates','fund','checkin','album','wishes','surprise','mood','talk','period'));

create function happiness_private.period_allowed(n public.happiness_notices) returns boolean
language sql stable set search_path='' as $$
 select exists(select from public.happiness_members a join public.happiness_members b using(family_id)
  join lateral happiness_private.period_estimate(a.user_id) e on true
  left join public.happiness_period_preferences p on p.owner_id=a.user_id
  where a.user_id=n.actor_id and b.user_id=n.recipient and a.family_id=n.family_id
    and (n.send_after at time zone 'Asia/Shanghai')::date between e.anchor-7 and e.anchor-1
    and split_part(n.notice_key,':',4)=e.anchor::text
    and ((n.verb='period_self' and n.recipient=a.user_id)
      or (n.verb='period_partner' and n.recipient=p.partner_id and a.user_id<>b.user_id)))
$$;
create or replace function happiness_private.notice_allowed(n public.happiness_notices)
returns boolean language sql stable set search_path='' as $$
 select case
 when n.category='period' then happiness_private.period_allowed(n)
 when n.category='mood' then (n.verb='mood_care' and coalesce(p.mood_care,true))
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
create function happiness_private.period_tick(instant timestamptz) returns void
language sql set search_path='' as $$
 with c as (select (instant at time zone 'Asia/Shanghai')::date stamp),
 eligible as (
  select m.user_id owner,m.family_id,e.anchor,c.stamp,p.partner_id
  from (select distinct owner_id from public.happiness_periods) roster
  join public.happiness_members m on m.user_id=roster.owner_id
  join lateral happiness_private.period_estimate(m.user_id) e on true
  left join public.happiness_period_preferences p on p.owner_id=m.user_id
  cross join c
  where c.stamp between e.anchor-7 and e.anchor-1
   and instant>=((c.stamp+time '09:00') at time zone 'Asia/Shanghai')
 )
 insert into public.happiness_notices(recipient,family_id,actor_id,category,verb,notice_key,milestone,created_at,send_after,expires_at)
 select b.user_id,a.family_id,a.owner,'period',
  case when b.user_id=a.owner then 'period_self' else 'period_partner' end,
  'period:'||a.owner::text||':'||a.stamp::text||':'||a.anchor::text,
  case when b.user_id=a.owner then (a.anchor-a.stamp)::text else null end,
  instant,((a.stamp+time '09:00') at time zone 'Asia/Shanghai'),((a.stamp+1)::timestamp at time zone 'Asia/Shanghai')
 from eligible a join public.happiness_members b on b.family_id=a.family_id and (b.user_id=a.owner or b.user_id=a.partner_id)
 on conflict do nothing
$$;
-- One notice to each recipient for this person's reminder per local date, even after recalculation.
create unique index happiness_period_no_repeat on public.happiness_notices(recipient,actor_id,(split_part(notice_key,':',3))) where category='period';
create function public.happiness_push_notice_claim_period()
returns table(subscription_id uuid,notice_id uuid,lease uuid,endpoint text,p256dh text,auth_secret text,delivery_kind text,countdown integer)
language plpgsql security definer set search_path='' as $$
begin
 perform happiness_private.period_tick(now());
 return query select j.subscription_id,j.notice_id,j.lease,j.endpoint,j.p256dh,j.auth_secret,
 case when n.category='period' and p.detailed_push then n.verb end,
 case when n.category='period' and p.detailed_push and n.verb='period_self' and n.milestone~'^[1-7]$' then n.milestone::int end
 from happiness_private.notice_claim_at(now()) j
 left join public.happiness_notices n on n.id=j.notice_id
 left join public.happiness_period_preferences p on p.owner_id=n.actor_id and n.category='period';
end $$;
create function public.happiness_push_period_detail_allowed(sub_id uuid,item_id uuid,job_lease uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.happiness_push_notice_check(sub_id,item_id,job_lease)
  and exists(select from public.happiness_notices n join public.happiness_period_preferences p on p.owner_id=n.actor_id
    where n.id=item_id and n.category='period' and p.detailed_push)
$$;
revoke all on function public.happiness_push_period_detail_allowed(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.happiness_push_period_detail_allowed(uuid,uuid,uuid) to service_role;
revoke all on function happiness_private.period_estimate(uuid),happiness_private.period_tick(timestamptz),
 happiness_private.period_allowed(public.happiness_notices),public.happiness_period_get(),public.happiness_period_change(text,jsonb),
 public.happiness_push_notice_claim_period() from public,anon,authenticated,service_role;
grant execute on function public.happiness_period_get(),public.happiness_period_change(text,jsonb) to authenticated;
grant execute on function public.happiness_push_notice_claim_period() to service_role;
notify pgrst,'reload schema';
commit;

