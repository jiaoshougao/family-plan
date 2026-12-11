-- Run only in Dashboard SQL Editor after creating and confirming both accounts.
-- Replace the two UUID placeholders; do not add your passwords to this file.
begin;
do $$
declare
  spouse_1 uuid := 'REPLACE_WITH_FIRST_AUTH_USER_UUID';
  spouse_2 uuid := 'REPLACE_WITH_SECOND_AUTH_USER_UUID';
  new_family uuid;
begin
  if spouse_1=spouse_2 then raise exception 'Use two different Auth UUIDs'; end if;
  if (select count(*) from auth.users where id in (spouse_1,spouse_2) and email_confirmed_at is not null) <> 2
    then raise exception 'Both accounts must already exist and have verified email'; end if;
  if exists(select 1 from public.happiness_members where user_id in (spouse_1,spouse_2))
    then raise exception 'At least one account is already bound; no changes applied'; end if;
  insert into public.happiness_families(label) values ('我们的小家') returning id into new_family;
  insert into public.happiness_members(family_id,user_id,slot)
    values (new_family,spouse_1,1),(new_family,spouse_2,2);
end $$;
commit;
