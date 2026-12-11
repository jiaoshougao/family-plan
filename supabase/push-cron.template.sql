-- Run only after deploying and validating the Edge Function. Prerequisites:
-- enable pg_cron and pg_net via the official Supabase integrations/dashboard.
-- Create two private Vault entries through Dashboard (not in saved SQL snippets):
-- family_push_project_url = project HTTPS URL (no trailing slash)
-- family_push_cron_secret = same 32+ character secret as the Edge Function.
-- The SQL body stores only Vault entry names, never their values.
do $$
begin
  if not exists(select from vault.decrypted_secrets where name='family_push_project_url')
     or not exists(select from vault.decrypted_secrets where name='family_push_cron_secret') then
    raise exception 'Missing family push Vault entries';
  end if;
end $$;
select cron.schedule('family-plan-push','0,30 1-12 * * *',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='family_push_project_url') || '/functions/v1/family-push',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-family-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='family_push_cron_secret')),
    body := '{"action":"dispatch"}'::jsonb,
    timeout_milliseconds := 45000
  );
$job$);
