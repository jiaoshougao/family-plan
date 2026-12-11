-- Safe first-install migration. Run only in the intended Supabase project.
-- No DROP/TRUNCATE, no membership guesses, no service key in the application.
begin;
create schema if not exists happiness_private;
revoke all on schema happiness_private from public, anon, authenticated;
grant usage on schema happiness_private to authenticated, anon;

create table public.happiness_families (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 80)
);
create table public.happiness_members (
  family_id uuid not null references public.happiness_families(id),
  user_id uuid primary key references auth.users(id),
  slot smallint not null check (slot in (1,2)),
  unique (family_id,slot)
);
create table public.happiness_entries (
  family_id uuid not null references public.happiness_families(id),
  id text not null check (char_length(id) between 1 and 200),
  author_id uuid not null default auth.uid(),
  kind text not null check (kind in ('year','month','event','activity','expense','wish','anniversary','photo')),
  plan_year smallint not null check (plan_year between 1 and 9999),
  plan_month smallint check (plan_month between 1 and 12),
  record_date date,
  private boolean not null default false,
  amount_cents bigint not null default 0 check (amount_cents between 0 and 99999999999),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data)='object' and octet_length(data::text)<131072),
  rev integer not null default 1 check (rev > 0),
  updated_at timestamptz not null default now(),
  primary key(family_id,id),
  check (not private or kind='activity'),
  check (kind<>'expense' or amount_cents>0),
  check (record_date is null or extract(year from record_date)=plan_year),
  check (kind not in ('event','activity','expense','photo') or record_date is not null),
  check ((kind='month')=(plan_month is not null)),
  check (kind<>'month' or id=('m-'||plan_year||'-'||plan_month)),
  check (kind<>'year' or id=('y-'||plan_year)),
  check (kind<>'photo' or (coalesce(data->>'path','') ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|gif)$'
    and split_part(data->>'path','/',1)=family_id::text and split_part(data->>'path','/',2)=author_id::text))
);
create index happiness_entries_year on public.happiness_entries(family_id,plan_year,kind,record_date);

create function happiness_private.has_family(f uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.happiness_members m where m.family_id=f and m.user_id=(select auth.uid()));
$$;
revoke all on function happiness_private.has_family(uuid) from public, anon, authenticated;
grant execute on function happiness_private.has_family(uuid) to authenticated, anon;

create function happiness_private.guard_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.family_id,new.id,new.kind,new.plan_year,new.plan_month,new.author_id)
      is distinct from (old.family_id,old.id,old.kind,old.plan_year,old.plan_month,old.author_id)
      or (old.kind='photo' and new.data->>'path' is distinct from old.data->>'path') then
    raise exception 'Immutable record identity';
  end if;
  if old.author_id is distinct from auth.uid() and new.private is distinct from old.private then
    raise exception 'Only the creator can change privacy';
  end if;
  new.rev=old.rev+1;
  new.updated_at=now();
  return new;
end $$;
create trigger guard_happiness_update before update on public.happiness_entries
  for each row execute function happiness_private.guard_update();
revoke all on function happiness_private.guard_update() from public, anon, authenticated;

alter table public.happiness_families enable row level security;
alter table public.happiness_members enable row level security;
alter table public.happiness_entries enable row level security;
revoke all on public.happiness_families, public.happiness_members, public.happiness_entries from public, anon, authenticated;
grant select on public.happiness_families, public.happiness_members to authenticated;
grant select, delete on public.happiness_entries to authenticated;
grant insert (family_id,id,kind,plan_year,plan_month,record_date,private,amount_cents,data) on public.happiness_entries to authenticated;
grant update (record_date,private,amount_cents,data) on public.happiness_entries to authenticated;

create policy happiness_family_read on public.happiness_families for select to authenticated
  using (happiness_private.has_family(id));
create policy happiness_membership_read on public.happiness_members for select to authenticated
  using (user_id=(select auth.uid()));
create policy happiness_entry_read on public.happiness_entries for select to authenticated
  using (happiness_private.has_family(family_id) and (not private or author_id=(select auth.uid())));
create policy happiness_entry_add on public.happiness_entries for insert to authenticated
  with check (happiness_private.has_family(family_id) and author_id=(select auth.uid()));
create policy happiness_entry_edit on public.happiness_entries for update to authenticated
  using (happiness_private.has_family(family_id) and (not private or author_id=(select auth.uid())))
  with check (happiness_private.has_family(family_id) and (not private or author_id=(select auth.uid())));
create policy happiness_entry_remove on public.happiness_entries for delete to authenticated
  using (happiness_private.has_family(family_id) and (not private or author_id=(select auth.uid()))
    and kind not in ('year','month') and (kind<>'photo' or author_id=(select auth.uid())));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('happiness-family-photos','happiness-family-photos',false,5242880,
  array['image/jpeg','image/png','image/webp','image/gif']);
-- No anonymous policy. No object update. All paths are family/creator/random.ext.
create policy happiness_photo_read on storage.objects for select to authenticated using (
  bucket_id='happiness-family-photos' and
  case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end);
create policy happiness_photo_add on storage.objects for insert to authenticated with check (
  bucket_id='happiness-family-photos' and cardinality(storage.foldername(name))=2
  and split_part(name,'/',2)=(select auth.uid())::text
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$'
  and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end);
create policy happiness_photo_remove on storage.objects for delete to authenticated using (
  bucket_id='happiness-family-photos' and split_part(name,'/',2)=(select auth.uid())::text
  and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end);
-- Guard this bucket even when older permissive policies already exist.
create policy happiness_photo_read_guard on storage.objects as restrictive for select to public using (
  bucket_id<>'happiness-family-photos' or (current_user='authenticated' and
  case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end));
create policy happiness_photo_add_guard on storage.objects as restrictive for insert to public with check (
  bucket_id<>'happiness-family-photos' or (current_user='authenticated' and cardinality(storage.foldername(name))=2
  and split_part(name,'/',2)=(select auth.uid())::text
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$'
  and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end));
create policy happiness_photo_remove_guard on storage.objects as restrictive for delete to public using (
  bucket_id<>'happiness-family-photos' or (current_user='authenticated' and split_part(name,'/',2)=(select auth.uid())::text
  and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
  then happiness_private.has_family(split_part(name,'/',1)::uuid) else false end));
create policy happiness_photo_no_update_guard on storage.objects as restrictive for update to public
  using (bucket_id<>'happiness-family-photos')
  with check (bucket_id<>'happiness-family-photos');
commit;
