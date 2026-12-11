-- Add nickname lookup and DB-managed last editor. Run after 001_family.sql and before publishing the updated app.
-- Does not rewrite records or guess the last editor for pre-existing rows.
begin;
alter table public.happiness_members
  add column nickname text
  check (nickname is null or (nickname=btrim(nickname) and char_length(nickname) between 1 and 24));
alter table public.happiness_entries
  add column last_editor_id uuid,
  add column origin text not null default 'manual' check (origin in ('manual','legacy_v1'));
grant insert (origin) on public.happiness_entries to authenticated;

create function public.happiness_actor_labels()
returns table (user_id uuid, nickname text)
language sql stable security definer set search_path = '' as $$
  select p.user_id,coalesce(p.nickname,'成员 '||p.slot)
  from public.happiness_members me
  join public.happiness_members p on p.family_id=me.family_id
  where me.user_id=(select auth.uid())
  order by p.slot;
$$;
revoke all on function public.happiness_actor_labels() from public, anon, authenticated;
grant execute on function public.happiness_actor_labels() to authenticated;

create function happiness_private.stamp_create() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.last_editor_id=auth.uid();
  return new;
end $$;
revoke all on function happiness_private.stamp_create() from public, anon, authenticated;
create trigger stamp_happiness_create before insert on public.happiness_entries
  for each row execute function happiness_private.stamp_create();

create or replace function happiness_private.guard_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.family_id,new.id,new.kind,new.plan_year,new.plan_month,new.author_id,new.origin)
      is distinct from (old.family_id,old.id,old.kind,old.plan_year,old.plan_month,old.author_id,old.origin)
      or (old.kind='photo' and new.data->>'path' is distinct from old.data->>'path') then
    raise exception 'Immutable record identity';
  end if;
  if old.author_id is distinct from auth.uid() and new.private is distinct from old.private then
    raise exception 'Only the creator can change privacy';
  end if;
  new.last_editor_id=coalesce(auth.uid(),old.last_editor_id);
  new.rev=old.rev+1;
  new.updated_at=now();
  return new;
end $$;
notify pgrst, 'reload schema';
commit;
