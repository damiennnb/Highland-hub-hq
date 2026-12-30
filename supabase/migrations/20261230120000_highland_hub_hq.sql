-- Highland Hub HQ: owner-only chat, usage ledger, and budget reservations.
-- Apply this whole file as one migration. Do not put owner emails in this file.

create extension if not exists pgcrypto;

create table if not exists public.hq_owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.hq_config (
  id integer primary key default 1 check (id = 1),
  model text not null default 'gpt-6-luna',
  reasoning_effort text not null default 'none',
  max_output_tokens integer not null default 500,
  max_input_tokens integer not null default 8000,
  history_limit integer not null default 10,
  max_responders integer not null default 3,
  max_message_chars integer not null default 2000,
  daily_message_cap integer not null default 100,
  lifetime_budget_usd numeric(12, 6) not null default 8.00,
  daily_budget_usd numeric(12, 6) not null default 0.50,
  input_usd_per_million numeric(12, 6) not null default 0.10,
  output_usd_per_million numeric(12, 6) not null default 0.50,
  allowed_origin text not null default 'https://damiennnb.github.io',
  updated_at timestamptz not null default now()
);

insert into public.hq_config (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.chat_rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  name text not null default 'Highland Hub Group Chat',
  created_at timestamptz not null default now(),
  unique (owner_id)
);

create table if not exists public.ai_employees (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  slug text not null,
  name text not null,
  role_summary text not null,
  sort_order integer not null,
  created_at timestamptz not null default now(),
  unique (owner_id, slug)
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  sender_type text not null check (sender_type in ('owner', 'employee', 'system')),
  employee_slug text,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_room_created_idx
  on public.chat_messages (room_id, created_at);

create table if not exists public.message_assignments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  employee_slug text not null,
  score integer not null default 0,
  matched_terms text[] not null default '{}',
  used_fallback boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.usage_accounts (
  owner_id uuid primary key references public.hq_owners (user_id) on delete cascade,
  lifetime_spent_usd numeric(12, 6) not null default 0,
  lifetime_reserved_usd numeric(12, 6) not null default 0,
  daily_date date not null default ((timezone('utc', now()))::date),
  daily_spent_usd numeric(12, 6) not null default 0,
  daily_reserved_usd numeric(12, 6) not null default 0,
  daily_messages integer not null default 0,
  active_reservation_id uuid,
  reservation_started_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.usage_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  reservation_id uuid,
  message_id uuid references public.chat_messages (id) on delete set null,
  employee_slug text,
  model text,
  status text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  reasoning_tokens integer not null default 0,
  estimated_cost_usd numeric(12, 6) not null default 0,
  actual_cost_usd numeric(12, 6) not null default 0,
  error_text text,
  created_at timestamptz not null default now()
);

create or replace function public.is_hq_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.hq_owners
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_hq_owner() from public;
grant execute on function public.is_hq_owner() to authenticated;

alter table public.hq_owners enable row level security;
alter table public.hq_config enable row level security;
alter table public.chat_rooms enable row level security;
alter table public.ai_employees enable row level security;
alter table public.chat_messages enable row level security;
alter table public.message_assignments enable row level security;
alter table public.usage_accounts enable row level security;
alter table public.usage_ledger enable row level security;

drop policy if exists hq_owners_select_self on public.hq_owners;
create policy hq_owners_select_self
  on public.hq_owners
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists chat_rooms_owner_select on public.chat_rooms;
create policy chat_rooms_owner_select
  on public.chat_rooms
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists ai_employees_owner_select on public.ai_employees;
create policy ai_employees_owner_select
  on public.ai_employees
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists chat_messages_owner_select on public.chat_messages;
create policy chat_messages_owner_select
  on public.chat_messages
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists message_assignments_owner_select on public.message_assignments;
create policy message_assignments_owner_select
  on public.message_assignments
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists usage_accounts_owner_select on public.usage_accounts;
create policy usage_accounts_owner_select
  on public.usage_accounts
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists usage_ledger_owner_select on public.usage_ledger;
create policy usage_ledger_owner_select
  on public.usage_ledger
  for select
  to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

revoke all on public.hq_owners from anon, authenticated;
revoke all on public.hq_config from anon, authenticated;
revoke all on public.chat_rooms from anon, authenticated;
revoke all on public.ai_employees from anon, authenticated;
revoke all on public.chat_messages from anon, authenticated;
revoke all on public.message_assignments from anon, authenticated;
revoke all on public.usage_accounts from anon, authenticated;
revoke all on public.usage_ledger from anon, authenticated;

grant select on public.hq_owners to authenticated;
grant select on public.chat_rooms to authenticated;
grant select on public.ai_employees to authenticated;
grant select on public.chat_messages to authenticated;
grant select on public.message_assignments to authenticated;
grant select on public.usage_accounts to authenticated;
grant select on public.usage_ledger to authenticated;

create or replace function public.hq_reset_daily_usage(p_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.usage_accounts
  set
    daily_date = (timezone('utc', now()))::date,
    daily_spent_usd = 0,
    daily_reserved_usd = 0,
    daily_messages = 0,
    updated_at = now()
  where owner_id = p_owner_id
    and daily_date <> (timezone('utc', now()))::date;
end;
$$;

create or replace function public.hq_reserve_chat_turn(
  p_owner_id uuid,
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
  reservation uuid := gen_random_uuid();
begin
  if p_estimated_cost_usd is null or p_estimated_cost_usd <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_estimate');
  end if;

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

  if acct.active_reservation_id is not null then
    update public.usage_accounts
    set
      lifetime_reserved_usd = 0,
      daily_reserved_usd = 0,
      active_reservation_id = null,
      reservation_started_at = null,
      updated_at = now()
    where owner_id = p_owner_id;
    acct.lifetime_reserved_usd := 0;
    acct.daily_reserved_usd := 0;
  end if;

  if acct.daily_messages >= cfg.daily_message_cap then
    return jsonb_build_object('ok', false, 'code', 'daily_message_cap');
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
    daily_messages = daily_messages + 1,
    active_reservation_id = reservation,
    reservation_started_at = now(),
    updated_at = now()
  where owner_id = p_owner_id;

  insert into public.usage_ledger (
    owner_id, reservation_id, status, estimated_cost_usd
  ) values (
    p_owner_id, reservation, 'reserved', p_estimated_cost_usd
  );

  return jsonb_build_object(
    'ok', true,
    'reservation_id', reservation,
    'estimated_cost_usd', p_estimated_cost_usd
  );
end;
$$;

create or replace function public.hq_finalize_chat_turn(
  p_owner_id uuid,
  p_reservation_id uuid,
  p_actual_cost_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  acct public.usage_accounts%rowtype;
  reserved numeric(12, 6);
begin
  select * into acct
  from public.usage_accounts
  where owner_id = p_owner_id
  for update;

  if not found or acct.active_reservation_id is distinct from p_reservation_id then
    return jsonb_build_object('ok', false, 'code', 'reservation_mismatch');
  end if;

  reserved := acct.lifetime_reserved_usd;

  update public.usage_accounts
  set
    lifetime_reserved_usd = 0,
    daily_reserved_usd = 0,
    lifetime_spent_usd = lifetime_spent_usd + greatest(p_actual_cost_usd, 0),
    daily_spent_usd = daily_spent_usd + greatest(p_actual_cost_usd, 0),
    active_reservation_id = null,
    reservation_started_at = null,
    updated_at = now()
  where owner_id = p_owner_id;

  insert into public.usage_ledger (
    owner_id, reservation_id, status, estimated_cost_usd, actual_cost_usd
  ) values (
    p_owner_id, p_reservation_id, 'finalized', reserved, greatest(p_actual_cost_usd, 0)
  );

  return jsonb_build_object('ok', true, 'actual_cost_usd', greatest(p_actual_cost_usd, 0));
end;
$$;

revoke all on function public.hq_reset_daily_usage(uuid) from public, anon, authenticated;
revoke all on function public.hq_reserve_chat_turn(uuid, numeric) from public, anon, authenticated;
revoke all on function public.hq_finalize_chat_turn(uuid, uuid, numeric) from public, anon, authenticated;
