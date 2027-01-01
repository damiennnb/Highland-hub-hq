-- Give projects room to finish, record owner-started projects separately,
-- and remember huddle topics that are waiting on the owner.

update public.hq_config
set
  max_project_steps = 30,
  updated_at = now()
where id = 1;

alter table public.hq_config
  alter column max_project_steps set default 30;

alter table public.projects
  add column if not exists started_by text not null default 'owner',
  add column if not exists wrapup_done boolean not null default false;

alter table public.projects
  drop constraint if exists projects_started_by_check;

alter table public.projects
  add constraint projects_started_by_check
  check (started_by in ('owner', 'autonomy'));

update public.projects
set started_by = 'autonomy'
where title in (
  'Design Review Checklist',
  'Business Onboarding Guide',
  'Business Onboarding Guide Finalization',
  'Vendor Checklist & Pricing Copy Distribution',
  'Launch Checklist & Pricing Copy Finalization',
  'Vendor Launch FAQ Draft'
);

update public.projects
set
  max_steps = 30,
  status = 'In Progress',
  pause_reason = null,
  wrapup_done = false,
  updated_at = now()
where id in (
  'e9b2ae9b-a93d-4ae9-a3f1-3b5db2fa53ea',
  '59d86017-6448-4074-81c4-891cc0fb5154'
)
and status = 'Failed'
and pause_reason ilike '%step limit%';

create table if not exists public.autonomy_blocks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hq_owners (user_id) on delete cascade,
  topic text not null,
  needs text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists autonomy_blocks_owner_open_idx
  on public.autonomy_blocks (owner_id, resolved_at);

alter table public.autonomy_blocks enable row level security;

drop policy if exists autonomy_blocks_owner_select on public.autonomy_blocks;
create policy autonomy_blocks_owner_select on public.autonomy_blocks
  for select to authenticated
  using (owner_id = auth.uid() and public.is_hq_owner());

revoke all on public.autonomy_blocks from anon, authenticated;
grant select on public.autonomy_blocks to authenticated;
