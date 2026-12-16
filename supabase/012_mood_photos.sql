-- Optional mood photo: private authenticated access, bound to a currently visible mood.
begin;
alter table public.happiness_moods add column photo_path text unique
 check(photo_path is null or photo_path ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.]jpg$');
grant select(photo_path) on public.happiness_moods to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('happiness-mood-photos','happiness-mood-photos',false,2097152,array['image/jpeg']);

create function happiness_private.mood_photo_owner(object_path text) returns boolean
language sql stable set search_path='' as $$
 select object_path ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.]jpg$'
 and split_part(object_path,'/',1)=(select auth.uid())::text
$$;
create function happiness_private.mood_photo_access(object_path text) returns boolean
language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null then return false; end if;
 return happiness_private.mood_photo_owner(object_path)
  or exists(select from public.happiness_moods m where m.photo_path=object_path and m.shared_at is not null);
end $$;
create function happiness_private.mood_photo_deletable(object_path text) returns boolean
language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null then return false; end if;
 return happiness_private.mood_photo_owner(object_path)
 and not exists(select from public.happiness_moods m where m.photo_path=object_path);
end $$;
create function happiness_private.mood_photo_preparable(object_path text) returns boolean
language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null then return false; end if;
 return happiness_private.mood_photo_owner(object_path)
 and exists(select from public.happiness_members where user_id=(select auth.uid()));
end $$;
revoke all on function happiness_private.mood_photo_owner(text),happiness_private.mood_photo_access(text),
 happiness_private.mood_photo_deletable(text),happiness_private.mood_photo_preparable(text) from public,anon,authenticated,service_role;
grant execute on function happiness_private.mood_photo_owner(text),happiness_private.mood_photo_access(text),
 happiness_private.mood_photo_deletable(text),happiness_private.mood_photo_preparable(text) to authenticated,anon;

create policy mood_photo_read on storage.objects for select to authenticated using (
 bucket_id='happiness-mood-photos' and happiness_private.mood_photo_access(name));
create policy mood_photo_create on storage.objects for insert to authenticated with check (
 bucket_id='happiness-mood-photos' and happiness_private.mood_photo_preparable(name));
create policy mood_photo_remove on storage.objects for delete to authenticated using (
 bucket_id='happiness-mood-photos' and happiness_private.mood_photo_deletable(name));
-- Existing unrelated bucket policies must not make mood images publicly accessible.
create policy mood_photo_read_guard on storage.objects as restrictive for select to public using (
 case when bucket_id<>'happiness-mood-photos' then true when current_user='authenticated'
 then happiness_private.mood_photo_access(name) else false end);
create policy mood_photo_create_guard on storage.objects as restrictive for insert to public with check (
 case when bucket_id<>'happiness-mood-photos' then true when current_user='authenticated'
 then happiness_private.mood_photo_preparable(name)
 else false end);
create policy mood_photo_delete_guard on storage.objects as restrictive for delete to public using (
 case when bucket_id<>'happiness-mood-photos' then true when current_user='authenticated'
 then happiness_private.mood_photo_deletable(name) else false end);
create policy mood_photo_no_update on storage.objects as restrictive for update to public
 using(bucket_id<>'happiness-mood-photos') with check(bucket_id<>'happiness-mood-photos');

create or replace function public.happiness_mood_get(month_start date default null, focus_mood uuid default null) returns jsonb
language sql stable set search_path='' as $$
 with config as (
  select (now() at time zone 'Asia/Shanghai')::date as day,
   date_trunc('month',coalesce(month_start,(now() at time zone 'Asia/Shanghai')::date))::date as mon
 ), mine as (
  select m.id,m.mood_day,m.mood,m.description,m.shared_at,m.rev,m.photo_path,
   (select r.reaction from public.happiness_mood_replies r where r.mood_id=m.id) as reaction
  from public.happiness_moods m,config c where m.author_id=(select auth.uid())
    and (m.mood_day between c.day-6 and c.day or (m.mood_day>=c.mon and m.mood_day<c.mon+interval '1 month'))
 ), partner as (
  select m.id,m.author_id,m.mood_day,m.mood,m.description,m.shared_at,m.photo_path,
   (select r.reaction from public.happiness_mood_replies r where r.mood_id=m.id) as reaction
  from public.happiness_moods m where m.author_id<>(select auth.uid()) and m.shared_at is not null
  and (focus_mood is null or m.id=focus_mood) order by m.shared_at desc,m.id desc limit 1
 )
 select jsonb_build_object(
 'day',c.day,'recent',coalesce((select jsonb_agg(to_jsonb(m) order by m.mood_day) from mine m where m.mood_day between c.day-6 and c.day),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(m) order by m.mood_day) from mine m where m.mood_day>=c.mon and m.mood_day<c.mon+interval '1 month'),'[]'),
 'partner',(select to_jsonb(p) from partner p),
 'focus_day',(select m.mood_day from public.happiness_moods m where m.id=focus_mood and m.author_id=(select auth.uid()))
 ) from config c
$$;

-- Install uploaded objects first, then atomically save mood, share, notice and object link.
-- Unlinked prepared uploads are never visible to the partner.
create function public.happiness_mood_save_photo(mood_code text,mood_text text,share_it boolean,
 expected_rev integer,next_photo text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare who uuid:=auth.uid(); fam uuid; d date:=(now() at time zone 'Asia/Shanghai')::date;
 previous public.happiness_moods; result jsonb; changed public.happiness_moods; placed uuid;
begin
 select family_id into fam from public.happiness_members where user_id=who;
 if fam is null then raise sqlstate '42501' using message='Family membership required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mood:'||fam::text||':'||who::text||':'||d::text,0));
 select * into previous from public.happiness_moods where family_id=fam and author_id=who and mood_day=d for update;
 if found and (previous.mood,previous.description,previous.shared_at is not null)=(mood_code,btrim(coalesce(mood_text,'')),share_it)
    and previous.photo_path is not distinct from next_photo then
  return jsonb_build_object('id',previous.id,'rev',previous.rev,'photo_path',previous.photo_path,'detach_path',null);
 end if;
 if coalesce(previous.rev,0) is distinct from expected_rev then raise sqlstate '40001' using message='Mood changed on another device'; end if;
 if next_photo is not null then
  if not coalesce(happiness_private.mood_photo_owner(next_photo),false) then raise sqlstate '42501' using message='Mood photo unavailable'; end if;
  -- Object row is only locked, not modified. It was uploaded via Storage API.
  perform from storage.objects where bucket_id='happiness-mood-photos' and name=next_photo for key share;
  if not found then raise sqlstate '22023' using message='Mood photo upload incomplete'; end if;
 end if;
 result:=public.happiness_mood_save(mood_code,mood_text,share_it,expected_rev);
 placed:=(result->>'id')::uuid;
 update public.happiness_moods set photo_path=next_photo,
  rev=case when rev=coalesce(previous.rev,0) then rev+1 else rev end,updated_at=statement_timestamp()
  where id=placed and photo_path is distinct from next_photo;
 select * into changed from public.happiness_moods where id=placed;
 return jsonb_build_object('id',changed.id,'rev',changed.rev,'photo_path',changed.photo_path,
  'detach_path',case when previous.photo_path is distinct from changed.photo_path then previous.photo_path end);
end $$;
revoke all on function public.happiness_mood_save_photo(text,text,boolean,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.happiness_mood_save_photo(text,text,boolean,integer,text) to authenticated;
notify pgrst,'reload schema';
commit;
