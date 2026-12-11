-- Apply after 004 and after redeploying family-push. Updates the existing named job.
do $$
begin
  if not exists(select from vault.decrypted_secrets where name='family_push_project_url')
     or not exists(select from vault.decrypted_secrets where name='family_push_cron_secret') then
    raise exception 'Missing family push Vault entries';
  end if;
end $$;
select cron.schedule('family-plan-push','*/5 * * * *',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='family_push_project_url') || '/functions/v1/family-push',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-family-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='family_push_cron_secret')),
    body := '{"action":"dispatch"}'::jsonb,
    timeout_milliseconds := 45000
  );
$job$);
