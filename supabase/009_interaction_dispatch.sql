-- Apply after 005–008. Keeps the existing device tables, dispatcher and schedule.
begin;
create or replace function happiness_private.notice_claim_at(instant timestamptz)
returns table(subscription_id uuid,notice_id uuid,lease uuid,endpoint text,p256dh text,auth_secret text)
language plpgsql set search_path='' as $$
begin
 perform happiness_private.notice_tick(instant);
 perform happiness_private.talk_notice_tick(instant);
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
  and not happiness_private.notice_in_quiet(n.recipient,instant)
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
create or replace function public.happiness_push_notice_check(sub_id uuid,item_id uuid,job_lease uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from happiness_private.notice_jobs j
 join public.happiness_notices n on n.id=j.notice_id
 join happiness_private.push_subscriptions s on s.id=j.subscription_id and s.user_id=n.recipient
 join public.happiness_members m on m.user_id=n.recipient and m.family_id=n.family_id
 where j.subscription_id=sub_id and j.notice_id=item_id and j.lease=job_lease and j.state='sending'
 and n.expires_at>now() and happiness_private.notice_allowed(n)
 and not happiness_private.notice_in_quiet(n.recipient,now()))
$$;
notify pgrst,'reload schema';
commit;
