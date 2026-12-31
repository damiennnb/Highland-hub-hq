-- Huddles and project steps can take longer than the default pg_net timeout.

create or replace function public.hq_enqueue_autonomy_tick()
returns void
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  cron_secret text;
  anon_jwt text;
  function_url text;
begin
  select decrypted_secret into cron_secret
  from vault.decrypted_secrets
  where name = 'autonomy_cron_secret'
  limit 1;

  select decrypted_secret into anon_jwt
  from vault.decrypted_secrets
  where name = 'autonomy_anon_jwt'
  limit 1;

  select decrypted_secret into function_url
  from vault.decrypted_secrets
  where name = 'autonomy_function_url'
  limit 1;

  if cron_secret is null or anon_jwt is null or function_url is null then
    return;
  end if;

  perform net.http_post(
    url := function_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || anon_jwt,
      'apikey', anon_jwt,
      'x-autonomy-secret', cron_secret
    ),
    body := jsonb_build_object('action', 'autonomy_tick'),
    timeout_milliseconds := 150000
  );
end;
$$;

revoke all on function public.hq_enqueue_autonomy_tick() from public, anon, authenticated;
grant execute on function public.hq_enqueue_autonomy_tick() to service_role;
