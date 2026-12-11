-- Weekly couple conversation. Apply after the shared interaction foundation.
begin;

create table public.happiness_talk_sessions (
 id uuid primary key default gen_random_uuid(),
 family_id uuid not null references public.happiness_families(id),
 week_of date not null check (extract(isodow from week_of)=1),
 current_version int not null default 1 check (current_version>0),
 unique(family_id,week_of),
 unique(id,family_id)
);
create table public.happiness_talk_topics (
 session_id uuid not null references public.happiness_talk_sessions(id),
 version int not null check(version>0),
 title text not null check(char_length(btrim(title)) between 1 and 240),
 created_at timestamptz not null default now(),
 primary key(session_id,version)
);
create table public.happiness_talk_answers (
 session_id uuid not null,
 version int not null,
 author_id uuid not null references public.happiness_members(user_id),
 body text not null default '' check(char_length(body)<=3500),
 state text not null default 'draft' check(state in ('draft','agreed','skipped')),
 updated_at timestamptz not null default now(),
 primary key(session_id,version,author_id),
 foreign key(session_id,version) references public.happiness_talk_topics(session_id,version)
);
create table public.happiness_talk_actions (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null,
 version int not null,
 author_id uuid not null references public.happiness_members(user_id),
 decision text not null default '' check(char_length(decision)<=1500),
 next_step text not null default '' check(char_length(next_step)<=1400),
 owner_id uuid references public.happiness_members(user_id),
 due_date date,
 done boolean not null default false,
 plan_id text unique,
 rev integer not null default 1 check(rev>0),
 created_at timestamptz not null default now(),
 foreign key(session_id,version) references public.happiness_talk_topics(session_id,version)
);
create index happiness_talk_actions_session on public.happiness_talk_actions(session_id,version);
create index happiness_talk_actions_due on public.happiness_talk_actions(due_date) where not done and plan_id is null;
create table public.happiness_talk_settings (
 user_id uuid primary key references public.happiness_members(user_id) on delete cascade,
 enabled boolean not null default true,
 weekday smallint not null default 7 check(weekday between 1 and 7),
 reminder_time time without time zone not null default time '20:30' check(reminder_time < time '24:00')
);

alter table public.happiness_talk_sessions enable row level security;
alter table public.happiness_talk_topics enable row level security;
alter table public.happiness_talk_answers enable row level security;
alter table public.happiness_talk_actions enable row level security;
alter table public.happiness_talk_settings enable row level security;

create function happiness_private.talk_family(sid uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select s.family_id from public.happiness_talk_sessions s
 join public.happiness_members m on m.family_id=s.family_id and m.user_id=(select auth.uid())
 where s.id=sid
$$;
create function happiness_private.talk_mutual(sid uuid,ver int) returns boolean
language sql stable security definer set search_path='' as $$
 select 2=(select count(*) from public.happiness_talk_answers a
           join public.happiness_members m on m.user_id=a.author_id and m.family_id=s.family_id
           where a.session_id=s.id and a.version=ver and a.state='agreed')
 from public.happiness_talk_sessions s where s.id=sid
 and s.family_id=happiness_private.talk_family(sid)
$$;
revoke all on function happiness_private.talk_family(uuid),happiness_private.talk_mutual(uuid,int) from public,anon,authenticated,service_role;
grant execute on function happiness_private.talk_family(uuid),happiness_private.talk_mutual(uuid,int) to authenticated;

revoke all on public.happiness_talk_sessions,public.happiness_talk_topics,public.happiness_talk_answers,public.happiness_talk_actions,
 public.happiness_talk_settings from public,anon,authenticated,service_role;
grant select on public.happiness_talk_sessions,public.happiness_talk_topics,public.happiness_talk_answers,public.happiness_talk_actions,
 public.happiness_talk_settings to authenticated;
create policy happiness_talk_session_members on public.happiness_talk_sessions for select to authenticated
 using(happiness_private.has_family(family_id));
create policy happiness_talk_topic_members on public.happiness_talk_topics for select to authenticated
 using(happiness_private.talk_family(session_id) is not null);
create policy happiness_talk_answer_read on public.happiness_talk_answers for select to authenticated
 using(happiness_private.talk_family(session_id) is not null and (author_id=(select auth.uid()) or happiness_private.talk_mutual(session_id,version)));
create policy happiness_talk_action_members on public.happiness_talk_actions for select to authenticated
 using(happiness_private.talk_family(session_id) is not null);
create policy happiness_talk_settings_owner on public.happiness_talk_settings for select to authenticated
 using(user_id=(select auth.uid()));

-- Derive family and writer solely from Auth. All mutations for a session lock its row.
create function public.happiness_talk_change(cmd text,payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare me uuid:=auth.uid(); fid uuid; week_start date:=date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
  sess public.happiness_talk_sessions%rowtype; action public.happiness_talk_actions%rowtype;
  vers int; owner uuid; action_id uuid; t text; st text; blurb text; step text; due date;
  planref text;
begin
 select m.family_id into fid from public.happiness_members m where m.user_id=me;
 if fid is null then raise exception 'Family access required' using errcode='42501'; end if;
 if jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid talk request' using errcode='22023'; end if;
 if cmd='settings' then
   insert into public.happiness_talk_settings(user_id,enabled,weekday,reminder_time)
   values(me,(payload->>'enabled')::boolean,(payload->>'weekday')::smallint,(payload->>'reminder_time')::time)
   on conflict(user_id) do update set enabled=excluded.enabled,weekday=excluded.weekday,reminder_time=excluded.reminder_time;
   if not (payload->>'enabled')::boolean then
     update public.happiness_notices n set expires_at=least(n.expires_at,now())
     where n.recipient=me and n.family_id=fid and n.category='talk' and n.verb='talk_due' and n.expires_at>now();
   end if;
   return jsonb_build_object('ok',true);
 end if;
 if cmd='ensure' then
   t:=btrim(payload->>'title');
   if t is null or char_length(t) not between 1 and 240 then raise exception 'Invalid topic' using errcode='22023'; end if;
   insert into public.happiness_talk_sessions(family_id,week_of) values(fid,week_start) on conflict (family_id,week_of) do nothing;
   select * into sess from public.happiness_talk_sessions s where s.family_id=fid and s.week_of=week_start for update;
   insert into public.happiness_talk_topics(session_id,version,title) values(sess.id,1,t) on conflict do nothing;
   return jsonb_build_object('id',sess.id,'version',sess.current_version);
 end if;
 select * into sess from public.happiness_talk_sessions s where s.family_id=fid and s.id=(payload->>'session_id')::uuid for update;
 if not found then raise exception 'Talk session unavailable' using errcode='42501'; end if;
 vers:=(payload->>'version')::int;
 if cmd in ('topic','answer','decision') and
   (sess.week_of<>week_start or vers is distinct from sess.current_version) then
   raise exception 'Talk topic changed; refresh before editing' using errcode='40001';
 end if;
 if cmd='topic' then
   t:=btrim(payload->>'title');
   if t is null or char_length(t) not between 1 and 240 then raise exception 'Invalid topic' using errcode='22023'; end if;
   if exists(select from public.happiness_talk_topics p where p.session_id=sess.id and p.version=vers and p.title=t) then
     return jsonb_build_object('id',sess.id,'version',vers);
   end if;
   insert into public.happiness_talk_topics(session_id,version,title) values(sess.id,vers+1,t);
   update public.happiness_talk_sessions set current_version=vers+1 where id=sess.id;
   return jsonb_build_object('id',sess.id,'version',vers+1);
 elsif cmd='answer' then
   st:=payload->>'state'; t:=coalesce(payload->>'body','');
   if st is null or st not in ('draft','agreed','skipped') or char_length(t)>3500
      or (st='agreed' and btrim(t)='') then raise exception 'Invalid answer' using errcode='22023'; end if;
   insert into public.happiness_talk_answers(session_id,version,author_id,body,state)
   values(sess.id,vers,me,t,st) on conflict(session_id,version,author_id) do update
   set body=excluded.body,state=excluded.state,updated_at=now();
   if st in ('skipped','agreed') then
     update public.happiness_notices n set expires_at=least(n.expires_at,now())
     where n.recipient=me and n.family_id=fid and n.notice_key='talk:week:'||sess.week_of::text and n.expires_at>now();
   end if;
   return jsonb_build_object('ok',true);
 elsif cmd='decision' then
   owner:=nullif(payload->>'owner_id','')::uuid; due:=nullif(payload->>'due_date','')::date;
   step:=btrim(coalesce(payload->>'next_step','')); blurb:=btrim(coalesce(payload->>'decision',''));
   if (blurb='' and step='') or char_length(blurb)>1500 or char_length(step)>1400
      or (owner is not null and not exists(select from public.happiness_members m where m.family_id=fid and m.user_id=owner))
      or (due is not null and (due < week_start or due > week_start+3650)) then
     raise exception 'Invalid follow-up' using errcode='22023';
   end if;
   action_id:=(payload->>'action_id')::uuid;
   if action_id is null then raise exception 'Follow-up identifier required' using errcode='22023'; end if;
   insert into public.happiness_talk_actions(id,session_id,version,author_id,decision,next_step,owner_id,due_date)
   values(action_id,sess.id,vers,me,blurb,step,owner,due) on conflict (id) do nothing;
   if not found and not exists(select from public.happiness_talk_actions a where a.id=action_id and a.session_id=sess.id and a.version=vers and a.author_id=me)
   then raise exception 'Follow-up unavailable' using errcode='42501'; end if;
   return jsonb_build_object('id',action_id);
 elsif cmd in ('convert','complete','edit_decision') then
   select * into action from public.happiness_talk_actions a where a.session_id=sess.id and a.id=(payload->>'action_id')::uuid for update;
   if not found then raise exception 'Follow-up unavailable' using errcode='42501'; end if;
   if cmd='complete' then
     if action.plan_id is not null then raise exception 'Complete this in your plans' using errcode='22023'; end if;
     update public.happiness_talk_actions set done=true,rev=rev+1 where id=action.id and not done;
   elsif cmd='edit_decision' then
     if action.plan_id is not null then raise exception 'Edit the linked plan instead' using errcode='22023'; end if;
     if action.rev is distinct from (payload->>'rev')::int then raise exception 'Follow-up changed; refresh before editing' using errcode='40001'; end if;
     owner:=nullif(payload->>'owner_id','')::uuid; due:=nullif(payload->>'due_date','')::date;
     step:=btrim(coalesce(payload->>'next_step','')); blurb:=btrim(coalesce(payload->>'decision',''));
     if (blurb='' and step='') or char_length(blurb)>1500 or char_length(step)>1400
        or (owner is not null and not exists(select from public.happiness_members m where m.family_id=fid and m.user_id=owner))
        or (due is not null and (due < sess.week_of or due > sess.week_of+3650)) then
       raise exception 'Invalid follow-up' using errcode='22023';
     end if;
     update public.happiness_talk_actions set decision=blurb,next_step=step,owner_id=owner,due_date=due,rev=rev+1 where id=action.id;
     if (action.due_date,action.owner_id) is distinct from (due,owner) then
       delete from public.happiness_notices n where n.family_id=fid and n.verb='talk_action_due' and n.notice_key like 'talk:action:'||action.id::text||':%';
     end if;
   else
     if action.plan_id is not null then return jsonb_build_object('plan_id',action.plan_id); end if;
     if action.done or action.due_date is null or action.next_step='' then
        raise exception 'Plan requires an unfinished action with a date' using errcode='22023';
     end if;
     -- Never copy the topic, personal answers, decision text, or a nonzero expense.
     planref:='talk-plan-'||gen_random_uuid()::text;
     insert into public.happiness_entries(family_id,id,author_id,kind,plan_year,record_date,private,amount_cents,data)
     values(fid,planref,me,'activity',extract(year from action.due_date)::smallint,action.due_date,false,0,
        jsonb_build_object('type','谈心后续行动','plan',action.next_step,'done',false));
     update public.happiness_talk_actions set plan_id=planref,rev=rev+1 where id=action.id;
   end if;
   if cmd in ('complete','convert') then
     update public.happiness_notices n set expires_at=least(n.expires_at,now())
     where n.family_id=fid and n.verb='talk_action_due' and n.notice_key like 'talk:action:'||action.id::text||':%';
   end if;
   return jsonb_build_object('plan_id',planref,'ok',true);
 end if;
 raise exception 'Unknown talk command' using errcode='22023';
end $$;

-- Only this read API exposes partner preparation status; the draft body stays withheld.
create function public.happiness_talk_read(sid uuid default null,topic_version int default null,before_week date default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); fid uuid; sess public.happiness_talk_sessions%rowtype;
 today_local date:=(now() at time zone 'Asia/Shanghai')::date;
 week_start date:=today_local-(extract(isodow from today_local)::int-1);
 ver int; current_topic text; out_data jsonb; own_data jsonb; settings jsonb; paired boolean:=false;
begin
 select m.family_id into fid from public.happiness_members m where m.user_id=me;
 if fid is null then raise exception 'Family access required' using errcode='42501'; end if;
 if sid is null then
   select * into sess from public.happiness_talk_sessions s where s.family_id=fid and s.week_of=week_start;
 else
   select * into sess from public.happiness_talk_sessions s where s.family_id=fid and s.id=sid;
   if not found then raise exception 'Talk session unavailable' using errcode='42501'; end if;
 end if;
 select to_jsonb(t)-'user_id' into settings from public.happiness_talk_settings t where t.user_id=me;
 if sess.id is not null then
   ver:=coalesce(topic_version,sess.current_version);
   select p.title into current_topic from public.happiness_talk_topics p where p.session_id=sess.id and p.version=ver;
   if not found then raise exception 'Talk topic unavailable' using errcode='42501'; end if;
   paired:=coalesce(happiness_private.talk_mutual(sess.id,ver),false);
   select jsonb_build_object('body',a.body,'state',a.state) into own_data from public.happiness_talk_answers a
    where a.session_id=sess.id and a.version=ver and a.author_id=me;
 end if;
 select jsonb_build_object(
   'week_start',week_start,
   'session',case when sess.id is not null then jsonb_build_object('id',sess.id,'week_of',sess.week_of,'version',ver,'current_version',sess.current_version,'title',current_topic,
      'versions',(select coalesce(jsonb_agg(p.version order by p.version desc),'[]') from public.happiness_talk_topics p where p.session_id=sess.id)) end,
   'own',own_data,
   'mutual',paired,
   'members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'state',coalesce(a.state,'none'),
     'body',case when paired and m.user_id<>me then a.body end) order by m.slot),'[]')
     from public.happiness_members m left join public.happiness_talk_answers a on a.author_id=m.user_id and a.session_id=sess.id and a.version=ver where m.family_id=fid),
   'settings',coalesce(settings,jsonb_build_object('enabled',true,'weekday',7,'reminder_time','20:30')),
   'actions',(select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('plan_done',coalesce(e.data->'done'='true'::jsonb,false),
      'plan_visible',e.id is not null) order by a.created_at,a.id),'[]') from public.happiness_talk_actions a
      left join public.happiness_entries e on e.family_id=fid and e.id=a.plan_id and (not e.private or e.author_id=me)
      where a.session_id=sess.id and a.version=ver),
   'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.week_of desc),'[]') from
      (select s.id,s.week_of,p.title from public.happiness_talk_sessions s join public.happiness_talk_topics p on p.session_id=s.id and p.version=s.current_version
       where s.family_id=fid and s.week_of<coalesce(before_week,week_start) order by s.week_of desc limit 24) h)
 ) into out_data;
 return out_data;
end $$;

-- Generic personal dashboard summary; never returns topics, replies, or action text.
create function public.happiness_talk_upcoming() returns jsonb
language sql stable security definer set search_path='' as $$
 with clock as (select (now() at time zone 'Asia/Shanghai')::date as d0,
   date_trunc('week',now() at time zone 'Asia/Shanghai')::date as dweek),
 mine as (
   select m.*,clock.d0,clock.dweek,p.enabled,s.id sid,a.state,
      ((clock.dweek+coalesce(p.weekday,7)-1)+coalesce(p.reminder_time,time '20:30')) at time zone 'Asia/Shanghai' due
   from public.happiness_members m cross join clock
   left join public.happiness_talk_settings p on p.user_id=m.user_id
   left join public.happiness_talk_sessions s on s.family_id=m.family_id and s.week_of=clock.dweek
   left join public.happiness_talk_answers a on a.session_id=s.id and a.version=s.current_version and a.author_id=m.user_id
   where m.user_id=(select auth.uid())
 )
 select jsonb_build_object('next_weekly_at',case when coalesce(m.enabled,true) and exists(select from public.happiness_members partner where partner.family_id=m.family_id and partner.user_id<>m.user_id) then
          case when m.due<=now() or m.state in ('agreed','skipped') then m.due+interval '7 days' else m.due end end,
    'next_action_date',(select min(a.due_date) from public.happiness_talk_actions a
          join public.happiness_talk_sessions s on s.id=a.session_id and s.family_id=m.family_id
          where a.due_date>=m.d0 and not a.done and a.plan_id is null and a.next_step<>''
          and (a.owner_id is null or a.owner_id=m.user_id)))
 from mine m
$$;

create function happiness_private.talk_notice_tick(instant timestamptz) returns void
language plpgsql volatile security definer set search_path='' as $$
declare local_day date:=(instant at time zone 'Asia/Shanghai')::date;
 week_start date:=local_day-(extract(isodow from local_day)::int-1);
begin
 insert into public.happiness_notices(recipient,family_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
 select m.user_id,m.family_id,case when s.id is not null then 'talk:'||s.id::text end,'talk','talk_due',
  'talk:week:'||week_start::text,d.due,d.due,d.due+interval '20 hours'
 from public.happiness_members m
 left join public.happiness_talk_settings p on p.user_id=m.user_id
 left join public.happiness_talk_sessions s on s.family_id=m.family_id and s.week_of=week_start
 left join public.happiness_talk_answers a on a.session_id=s.id and a.version=s.current_version and a.author_id=m.user_id
 cross join lateral (select ((week_start+coalesce(p.weekday,7)-1)+coalesce(p.reminder_time,time '20:30')) at time zone 'Asia/Shanghai' as due) d
 where coalesce(p.enabled,true) and coalesce(a.state,'none') not in ('skipped','agreed')
 and exists(select from public.happiness_members partner where partner.family_id=m.family_id and partner.user_id<>m.user_id)
 and d.due <= instant and d.due+interval '20 hours' > instant
 on conflict(recipient,notice_key) do nothing;

 insert into public.happiness_notices(recipient,family_id,entry_id,category,verb,notice_key,created_at,send_after,expires_at)
 select m.user_id,m.family_id,'talk:'||s.id::text,'talk','talk_action_due',
   'talk:action:'||a.id::text||':'||local_day::text,d.due,d.due,d.due+interval '12 hours'
 from public.happiness_talk_actions a
 join public.happiness_talk_sessions s on s.id=a.session_id
 join public.happiness_members m on m.family_id=s.family_id and (a.owner_id is null or a.owner_id=m.user_id)
 cross join lateral (select (local_day+time '09:00') at time zone 'Asia/Shanghai' as due) d
 where a.due_date=local_day and a.next_step<>'' and a.plan_id is null and not a.done
 and d.due<=instant and d.due+interval '12 hours'>instant
 on conflict(recipient,notice_key) do nothing;
end $$;

revoke all on function public.happiness_talk_change(text,jsonb),public.happiness_talk_read(uuid,int,date),public.happiness_talk_upcoming(),
 happiness_private.talk_notice_tick(timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.happiness_talk_change(text,jsonb),public.happiness_talk_read(uuid,int,date),public.happiness_talk_upcoming() to authenticated;
notify pgrst,'reload schema';
commit;
