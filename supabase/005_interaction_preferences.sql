-- Additive changes for the three V2 interaction modules. Install after 004.
begin;
alter table public.happiness_notices drop constraint happiness_notices_category_check,
 add constraint happiness_notices_category_check check(category in ('plans','care','dates','fund','checkin','album','wishes','surprise','mood','talk'));
alter table public.happiness_notice_preferences
 add column mood_care boolean not null default true,
 add column talk boolean not null default true,
 add column quiet_enabled boolean not null default false,
 add column quiet_start time(0) not null default '22:00',
 add column quiet_end time(0) not null default '08:00',
 add constraint happiness_quiet_time_not_identical check(not quiet_enabled or quiet_start<>quiet_end);
create or replace function happiness_private.notice_allowed(n public.happiness_notices)
returns boolean language sql stable set search_path='' as $$
 select case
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

create function happiness_private.notice_in_quiet(recipient_id uuid, instant timestamptz)
returns boolean language sql stable set search_path='' as $$
 select coalesce((
 select p.quiet_enabled and
 case when p.quiet_start<p.quiet_end
 then c.local_time>=p.quiet_start and c.local_time<p.quiet_end
 else c.local_time>=p.quiet_start or c.local_time<p.quiet_end end
 from public.happiness_notice_preferences p cross join lateral (
   select (instant at time zone 'Asia/Shanghai')::time local_time
 ) c where p.user_id=recipient_id
 ),false)
$$;
revoke all on function happiness_private.notice_in_quiet(uuid,timestamptz) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
