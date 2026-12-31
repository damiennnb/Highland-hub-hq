-- Phase 1.5 Autonomous Team.
-- Raises the prepaid budget caps, adds owner autonomy controls, and schedules
-- server-side huddles. Cron secrets stay in Vault and are not stored in this file.

update public.hq_config
set
  lifetime_budget_usd = 19.00,
  daily_budget_usd = 1.50,
  daily_message_cap = 300,
  updated_at = now()
where id = 1;

alter table public.hq_config
  alter column lifetime_budget_usd set default 19.00,
  alter column daily_budget_usd set default 1.50,
  alter column daily_message_cap set default 300;

create table if not exists public.autonomy_state (
  owner_id uuid primary key references public.hq_owners (user_id) on delete cascade,
  enabled boolean not null default true,
  paused boolean not null default false,
  halt_reason text,
  last_huddle_at timestamptz,
  autonomous_project_date date not null default ((timezone('utc', now()))::date),
  autonomous_projects_today integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.autonomy_state (owner_id)
select user_id from public.hq_owners
on conflict (owner_id) do nothing;

alter table public.autonomy_state enable row level security;

drop policy if exists autonomy_state_owner_select on public.autonomy_state;
create policy autonomy_state_owner_select on public.autonomy_state
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

revoke all on public.autonomy_state from anon, authenticated;
grant select on public.autonomy_state to authenticated;

create or replace function public.hq_begin_autonomy_turn(p_owner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.hq_config%rowtype;
  acct public.usage_accounts%rowtype;
  state public.autonomy_state%rowtype;
  reservation uuid := gen_random_uuid();
begin
  select * into cfg from public.hq_config where id = 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing_config');
  end if;

  insert into public.autonomy_state (owner_id)
  values (p_owner_id)
  on conflict (owner_id) do nothing;

  select * into state
  from public.autonomy_state
  where owner_id = p_owner_id
  for update;

  if not state.enabled then
    return jsonb_build_object('ok', false, 'code', 'autonomy_off');
  end if;
  if state.paused then
    return jsonb_build_object('ok', false, 'code', 'autonomy_paused');
  end if;
  if state.halt_reason is not null and length(state.halt_reason) > 0 then
    return jsonb_build_object('ok', false, 'code', 'autonomy_halted', 'reason', state.halt_reason);
  end if;

  insert into public.usage_accounts (owner_id)
  values (p_owner_id)
  on conflict (owner_id) do nothing;

  perform public.hq_reset_daily_usage(p_owner_id);

  select * into acct
  from public.usage_accounts
  where owner_id = p_owner_id
  for update;

  if acct.active_reservation_id is not null
     and acct.reservation_started_at > now() - interval '3 minutes' then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  if acct.daily_messages >= cfg.daily_message_cap then
    return jsonb_build_object('ok', false, 'code', 'daily_message_cap');
  end if;

  if acct.lifetime_spent_usd >= cfg.lifetime_budget_usd then
    return jsonb_build_object('ok', false, 'code', 'lifetime_budget');
  end if;

  if acct.daily_spent_usd >= cfg.daily_budget_usd then
    return jsonb_build_object('ok', false, 'code', 'daily_budget');
  end if;

  update public.usage_accounts
  set
    lifetime_reserved_usd = 0,
    daily_reserved_usd = 0,
    daily_messages = daily_messages + 1,
    active_reservation_id = reservation,
    reservation_started_at = now(),
    updated_at = now()
  where owner_id = p_owner_id;

  return jsonb_build_object('ok', true, 'reservation_id', reservation);
end;
$$;

create or replace function public.hq_autonomy_secret_matches(p_secret text)
returns boolean
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  stored text;
begin
  if p_secret is null or length(p_secret) < 16 then
    return false;
  end if;
  select decrypted_secret into stored
  from vault.decrypted_secrets
  where name = 'autonomy_cron_secret'
  limit 1;
  return stored is not null and stored = p_secret;
end;
$$;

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

revoke all on function public.hq_begin_autonomy_turn(uuid) from public, anon, authenticated;
revoke all on function public.hq_autonomy_secret_matches(text) from public, anon, authenticated;
revoke all on function public.hq_enqueue_autonomy_tick() from public, anon, authenticated;
grant execute on function public.hq_begin_autonomy_turn(uuid) to service_role;
grant execute on function public.hq_autonomy_secret_matches(text) to service_role;
grant execute on function public.hq_enqueue_autonomy_tick() to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'highland-hub-autonomy') then
    perform cron.unschedule('highland-hub-autonomy');
  end if;
  perform cron.schedule(
    'highland-hub-autonomy',
    '*/10 * * * *',
    'select public.hq_enqueue_autonomy_tick()'
  );
end;
$$;
