-- Additive migration: per-employee providers, per-model pricing, and per-call reservations.
-- Preserves existing owners, rooms, employees, messages, and usage rows.

alter table public.ai_employees
  add column if not exists provider_label text,
  add column if not exists model_id text,
  add column if not exists gateway text;

alter table public.usage_ledger
  add column if not exists provider_label text,
  add column if not exists gateway text,
  add column if not exists request_fee_usd numeric(12, 6) not null default 0;

create table if not exists public.model_pricing (
  model_id text primary key,
  provider_label text not null,
  gateway text not null check (gateway in ('openai', 'openrouter')),
  input_usd_per_million numeric(12, 6) not null,
  output_usd_per_million numeric(12, 6) not null,
  request_fee_usd numeric(12, 6) not null default 0,
  reasoning_effort text,
  max_output_tokens integer not null default 500,
  updated_at timestamptz not null default now()
);

create table if not exists public.usage_model_totals (
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  model_id text not null,
  provider_label text not null,
  gateway text not null,
  call_count integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (owner_id, model_id)
);

insert into public.model_pricing (
  model_id, provider_label, gateway, input_usd_per_million, output_usd_per_million,
  request_fee_usd, reasoning_effort, max_output_tokens
) values
  ('cohere/command-a-plus', 'Cohere', 'openrouter', 0.30, 1.50, 0, 'none', 800),
  ('gpt-6-luna', 'OpenAI', 'openai', 0.10, 0.50, 0, 'none', 500),
  ('anthropic/claude-sonnet-5.6', 'Anthropic', 'openrouter', 2.00, 10.00, 0, 'low', 2500),
  ('x-ai/grok-4.3', 'xAI', 'openrouter', 1.25, 2.50, 0, 'none', 800),
  ('google/gemini-3.5-flash-lite', 'Google', 'openrouter', 0.30, 2.50, 0, 'minimal', 2000),
  ('perplexity/sonar', 'Perplexity', 'openrouter', 1.00, 1.00, 0.005, null, 800),
  ('mistralai/mistral-5-flash', 'Mistral', 'openrouter', 0.084, 0.24, 0, 'low', 2000),
  ('deepseek/deepseek-v4.1-flash-1214', 'DeepSeek', 'openrouter', 0.15, 0.60, 0, 'none', 800)
on conflict (model_id) do update
set
  provider_label = excluded.provider_label,
  gateway = excluded.gateway,
  input_usd_per_million = excluded.input_usd_per_million,
  output_usd_per_million = excluded.output_usd_per_million,
  request_fee_usd = excluded.request_fee_usd,
  reasoning_effort = excluded.reasoning_effort,
  max_output_tokens = excluded.max_output_tokens,
  updated_at = now();

update public.ai_employees set provider_label = 'Cohere', model_id = 'cohere/command-a-plus', gateway = 'openrouter' where slug = 'ceo';
update public.ai_employees set provider_label = 'OpenAI', model_id = 'gpt-6-luna', gateway = 'openai' where slug = 'technology';
update public.ai_employees set provider_label = 'Anthropic', model_id = 'anthropic/claude-sonnet-5.6', gateway = 'openrouter' where slug = 'engineering';
update public.ai_employees set provider_label = 'xAI', model_id = 'x-ai/grok-4.3', gateway = 'openrouter' where slug = 'marketing';
update public.ai_employees set provider_label = 'Google', model_id = 'google/gemini-3.5-flash-lite', gateway = 'openrouter' where slug = 'finance';
update public.ai_employees set provider_label = 'Perplexity', model_id = 'perplexity/sonar', gateway = 'openrouter' where slug = 'research';
update public.ai_employees set provider_label = 'Mistral', model_id = 'mistralai/mistral-5-flash', gateway = 'openrouter' where slug = 'hr';
update public.ai_employees set provider_label = 'DeepSeek', model_id = 'deepseek/deepseek-v4.1-flash-1214', gateway = 'openrouter' where slug = 'legal';

alter table public.model_pricing enable row level security;
alter table public.usage_model_totals enable row level security;

drop policy if exists usage_model_totals_owner_select on public.usage_model_totals;
create policy usage_model_totals_owner_select
  on public.usage_model_totals
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

revoke all on public.model_pricing from anon, authenticated;
revoke all on public.usage_model_totals from anon, authenticated;
grant select on public.usage_model_totals to authenticated;

revoke all on function public.is_hq_owner() from public;
revoke execute on function public.is_hq_owner() from anon;
grant execute on function public.is_hq_owner() to authenticated;

create or replace function public.hq_begin_chat_turn(p_owner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.hq_config%rowtype;
  acct public.usage_accounts%rowtype;
  reservation uuid := gen_random_uuid();
begin
  select * into cfg from public.hq_config where id = 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing_config');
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

create or replace function public.hq_reserve_model_call(
  p_owner_id uuid,
  p_reservation_id uuid,
  p_estimated_cost_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.hq_config%rowtype;
  acct public.usage_accounts%rowtype;
begin
  if p_estimated_cost_usd is null or p_estimated_cost_usd <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_estimate');
  end if;

  select * into cfg from public.hq_config where id = 1;
  select * into acct
  from public.usage_accounts
  where owner_id = p_owner_id
  for update;

  if not found or acct.active_reservation_id is distinct from p_reservation_id then
    return jsonb_build_object('ok', false, 'code', 'reservation_mismatch');
  end if;

  if acct.lifetime_spent_usd + acct.lifetime_reserved_usd + p_estimated_cost_usd > cfg.lifetime_budget_usd then
    return jsonb_build_object('ok', false, 'code', 'lifetime_budget');
  end if;

  if acct.daily_spent_usd + acct.daily_reserved_usd + p_estimated_cost_usd > cfg.daily_budget_usd then
    return jsonb_build_object('ok', false, 'code', 'daily_budget');
  end if;

  update public.usage_accounts
  set
    lifetime_reserved_usd = lifetime_reserved_usd + p_estimated_cost_usd,
    daily_reserved_usd = daily_reserved_usd + p_estimated_cost_usd,
    updated_at = now()
  where owner_id = p_owner_id;

  return jsonb_build_object('ok', true, 'estimated_cost_usd', p_estimated_cost_usd);
end;
$$;

create or replace function public.hq_settle_model_call(
  p_owner_id uuid,
  p_reservation_id uuid,
  p_estimated_cost_usd numeric,
  p_actual_cost_usd numeric,
  p_model_id text,
  p_provider_label text,
  p_gateway text,
  p_input_tokens integer,
  p_output_tokens integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  acct public.usage_accounts%rowtype;
  actual numeric(12, 6) := greatest(coalesce(p_actual_cost_usd, 0), 0);
  estimated numeric(12, 6) := greatest(coalesce(p_estimated_cost_usd, 0), 0);
begin
  select * into acct
  from public.usage_accounts
  where owner_id = p_owner_id
  for update;

  if not found or acct.active_reservation_id is distinct from p_reservation_id then
    return jsonb_build_object('ok', false, 'code', 'reservation_mismatch');
  end if;

  update public.usage_accounts
  set
    lifetime_reserved_usd = greatest(lifetime_reserved_usd - estimated, 0),
    daily_reserved_usd = greatest(daily_reserved_usd - estimated, 0),
    lifetime_spent_usd = lifetime_spent_usd + actual,
    daily_spent_usd = daily_spent_usd + actual,
    updated_at = now()
  where owner_id = p_owner_id;

  insert into public.usage_model_totals (
    owner_id, model_id, provider_label, gateway, call_count, input_tokens, output_tokens, cost_usd
  ) values (
    p_owner_id, p_model_id, p_provider_label, p_gateway, 1,
    greatest(coalesce(p_input_tokens, 0), 0),
    greatest(coalesce(p_output_tokens, 0), 0),
    actual
  )
  on conflict (owner_id, model_id) do update
  set
    call_count = public.usage_model_totals.call_count + 1,
    input_tokens = public.usage_model_totals.input_tokens + excluded.input_tokens,
    output_tokens = public.usage_model_totals.output_tokens + excluded.output_tokens,
    cost_usd = public.usage_model_totals.cost_usd + excluded.cost_usd,
    provider_label = excluded.provider_label,
    gateway = excluded.gateway,
    updated_at = now();

  return jsonb_build_object('ok', true, 'actual_cost_usd', actual);
end;
$$;

create or replace function public.hq_end_chat_turn(
  p_owner_id uuid,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  acct public.usage_accounts%rowtype;
begin
  select * into acct
  from public.usage_accounts
  where owner_id = p_owner_id
  for update;

  if not found or acct.active_reservation_id is distinct from p_reservation_id then
    return jsonb_build_object('ok', false, 'code', 'reservation_mismatch');
  end if;

  update public.usage_accounts
  set
    lifetime_reserved_usd = 0,
    daily_reserved_usd = 0,
    active_reservation_id = null,
    reservation_started_at = null,
    updated_at = now()
  where owner_id = p_owner_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.hq_begin_chat_turn(uuid) from public, anon, authenticated;
revoke all on function public.hq_reserve_model_call(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.hq_settle_model_call(uuid, uuid, numeric, numeric, text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.hq_end_chat_turn(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_begin_chat_turn(uuid) to service_role;
grant execute on function public.hq_reserve_model_call(uuid, uuid, numeric) to service_role;
grant execute on function public.hq_settle_model_call(uuid, uuid, numeric, numeric, text, text, text, integer, integer) to service_role;
grant execute on function public.hq_end_chat_turn(uuid, uuid) to service_role;
