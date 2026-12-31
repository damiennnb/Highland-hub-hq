-- Team Execution System v1, Phase 1.
-- Additive only: projects, tasks, deliverables, and budget turns that do not consume the chat message cap.

alter table public.hq_config
  add column if not exists max_project_steps integer not null default 12,
  add column if not exists deliverable_output_tokens integer not null default 4000;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  title text not null,
  brief text not null,
  status text not null default 'Pending'
    check (status in ('Pending', 'Assigned', 'In Progress', 'Review', 'Completed', 'Failed', 'Paused')),
  pause_reason text,
  step_count integer not null default 0,
  max_steps integer not null default 12,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  title text not null,
  instructions text not null,
  assignee_slug text,
  status text not null default 'Pending'
    check (status in ('Pending', 'Assigned', 'In Progress', 'Review', 'Completed', 'Failed')),
  result_summary text,
  review_notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deliverables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  task_id uuid references public.project_tasks (id) on delete set null,
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  kind text not null check (kind in ('plan', 'document', 'code', 'app')),
  title text not null,
  body text not null,
  mime_type text not null default 'text/plain',
  created_by_slug text,
  check_results jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.project_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  task_id uuid references public.project_tasks (id) on delete set null,
  actor_slug text,
  event_type text not null,
  detail text not null,
  created_at timestamptz not null default now()
);

create index if not exists projects_owner_updated_idx on public.projects (owner_id, updated_at desc);
create index if not exists project_tasks_project_idx on public.project_tasks (project_id, sort_order);
create index if not exists deliverables_project_idx on public.deliverables (project_id, created_at);

alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;
alter table public.deliverables enable row level security;
alter table public.project_events enable row level security;

drop policy if exists projects_owner_select on public.projects;
create policy projects_owner_select on public.projects
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists project_tasks_owner_select on public.project_tasks;
create policy project_tasks_owner_select on public.project_tasks
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists deliverables_owner_select on public.deliverables;
create policy deliverables_owner_select on public.deliverables
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

drop policy if exists project_events_owner_select on public.project_events;
create policy project_events_owner_select on public.project_events
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

revoke all on public.projects from anon, authenticated;
revoke all on public.project_tasks from anon, authenticated;
revoke all on public.deliverables from anon, authenticated;
revoke all on public.project_events from anon, authenticated;
grant select on public.projects to authenticated;
grant select on public.project_tasks to authenticated;
grant select on public.deliverables to authenticated;
grant select on public.project_events to authenticated;

create or replace function public.hq_begin_budget_turn(p_owner_id uuid)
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
    active_reservation_id = reservation,
    reservation_started_at = now(),
    updated_at = now()
  where owner_id = p_owner_id;

  return jsonb_build_object('ok', true, 'reservation_id', reservation);
end;
$$;

revoke all on function public.hq_begin_budget_turn(uuid) from public, anon, authenticated;
grant execute on function public.hq_begin_budget_turn(uuid) to service_role;
