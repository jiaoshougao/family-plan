-- Additive: only new tables/functions, no rewrite to existing entries.
begin;

create table public.happiness_box_draws (
 id uuid primary key default gen_random_uuid(),
 family_id uuid not null references public.happiness_families(id),
 user_id uuid not null references public.happiness_members(user_id) on delete cascade,
 idea_id text not null check(idea_id ~ '^(date|surprise|trip|care)-[0-9]{2}$'),
 title text not null check(char_length(btrim(title)) between 1 and 70),
 guide text not null check(char_length(btrim(guide)) between 1 and 400),
 estimate_cents integer not null check(estimate_cents between 0 and 200000),
 drawn_at timestamptz not null default now(),
 adopted_plan_id text,
 adopted_at timestamptz,
 check ((adopted_plan_id is null)=(adopted_at is null))
);
create index happiness_box_draws_recent on public.happiness_box_draws(user_id,family_id,drawn_at desc,id);
create table public.happiness_box_favorites (
 family_id uuid not null references public.happiness_families(id),
 user_id uuid not null references public.happiness_members(user_id) on delete cascade,
 idea_id text not null check(idea_id ~ '^(date|surprise|trip|care)-[0-9]{2}$'),
 saved_at timestamptz not null default now(),
 primary key (user_id,family_id,idea_id)
);
alter table public.happiness_box_draws enable row level security;
alter table public.happiness_box_favorites enable row level security;
revoke all on public.happiness_box_draws,public.happiness_box_favorites from public,anon,authenticated,service_role;
grant select on public.happiness_box_draws,public.happiness_box_favorites to authenticated;
create policy box_draw_owner on public.happiness_box_draws for select to authenticated using
(user_id=(select auth.uid()) and happiness_private.has_family(family_id));
create policy box_fav_owner on public.happiness_box_favorites for select to authenticated using
(user_id=(select auth.uid()) and happiness_private.has_family(family_id));

create function public.happiness_box_state()
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
   'history',coalesce((select jsonb_agg(to_jsonb(r) order by r.drawn_at desc,r.id)
    from (select id,idea_id,title,drawn_at,adopted_plan_id from public.happiness_box_draws order by drawn_at desc,id limit 40) r),'[]'::jsonb),
   'favorites',coalesce((select jsonb_agg(idea_id order by saved_at desc) from public.happiness_box_favorites),'[]'::jsonb)
 )
$$;

create function public.happiness_box_draw(draw_id uuid, card_id text, card_title text, card_guide text, estimate integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); f uuid; result uuid;
begin
 select m.family_id into f from public.happiness_members m where m.user_id=u;
 if f is null then raise exception 'Not a household member' using errcode='42501'; end if;
 insert into public.happiness_box_draws(id,family_id,user_id,idea_id,title,guide,estimate_cents)
 values(draw_id,f,u,card_id,card_title,card_guide,estimate)
 on conflict(id) do nothing;
 select d.id into result from public.happiness_box_draws d
 where (d.id,d.family_id,d.user_id)=(draw_id,f,u)
 and (d.idea_id,d.title,d.guide,d.estimate_cents)=(card_id,card_title,card_guide,estimate);
 if result is null then raise exception 'Draw unavailable' using errcode='42501'; end if;
 return result;
end $$;

create function public.happiness_box_favorite(card_id text, keep boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); f uuid;
begin
 select m.family_id into f from public.happiness_members m where m.user_id=u;
 if f is null then raise exception 'Not a household member' using errcode='42501'; end if;
 if keep then
  insert into public.happiness_box_favorites(family_id,user_id,idea_id) values(f,u,card_id) on conflict do nothing;
 else
  delete from public.happiness_box_favorites where (family_id,user_id,idea_id)=(f,u,card_id);
 end if;
 return keep;
end $$;

create function public.happiness_box_adopt(draw_id uuid, planned_date date, secret boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); f uuid; card public.happiness_box_draws%rowtype;
 item_id text; item_type text; actual_private boolean;
begin
 select m.family_id into f from public.happiness_members m where m.user_id=u;
 if f is null then raise exception 'Plan unavailable' using errcode='42501'; end if;
 select d.* into card from public.happiness_box_draws d where (d.id,d.family_id,d.user_id)=(draw_id,f,u) for update;
 if not found then raise exception 'Plan unavailable' using errcode='42501'; end if;
 -- A repeated request returns the first successful result without changing date/visibility.
 if card.adopted_plan_id is not null then
  select e.private into actual_private from public.happiness_entries e where (e.family_id,e.id,e.author_id)=(f,card.adopted_plan_id,u);
  return jsonb_build_object('id',card.adopted_plan_id,'private',actual_private,'exists',found);
 end if;
 if planned_date is null or not isfinite(planned_date) or extract(year from planned_date) not between 1 and 9999 or secret is null then
  raise exception 'Invalid plan date or visibility' using errcode='22023';
 end if;
 item_id:=gen_random_uuid()::text;
 item_type:=case when secret or card.idea_id like 'surprise-%' then '日常小惊喜'
   when card.idea_id like 'trip-%' then '周末出游'
   when card.idea_id like 'care-%' then '独立休息时间' else '夫妻约会' end;
 -- The existing notice trigger sees auth.uid() and the privacy flag; no extra notice or expense.
 insert into public.happiness_entries(family_id,id,kind,plan_year,record_date,private,amount_cents,data)
 values(f,item_id,'activity',extract(year from planned_date),planned_date,secret,card.estimate_cents,
 jsonb_build_object('type',item_type,'plan',card.title||E'\n'||card.guide,'done',false));
 update public.happiness_box_draws set adopted_plan_id=item_id,adopted_at=now() where id=card.id;
 return jsonb_build_object('id',item_id,'private',secret,'exists',true);
end $$;

revoke all on function public.happiness_box_state(), public.happiness_box_draw(uuid,text,text,text,integer),
 public.happiness_box_favorite(text,boolean), public.happiness_box_adopt(uuid,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.happiness_box_state(), public.happiness_box_draw(uuid,text,text,text,integer),
 public.happiness_box_favorite(text,boolean), public.happiness_box_adopt(uuid,date,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
