-- Recover interrupted project steps and prevent two workers from running the same project.

alter table public.projects
  add column if not exists step_lock_until timestamptz;

create or replace function public.hq_claim_project_step(
  p_owner_id uuid,
  p_project_id uuid,
  p_resume boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  proj public.projects%rowtype;
begin
  select * into proj
  from public.projects
  where id = p_project_id
    and owner_id = p_owner_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  if proj.status = 'Completed' then
    return jsonb_build_object('ok', false, 'code', 'done', 'status', proj.status);
  end if;

  if proj.status = 'Failed'
     and coalesce(proj.pause_reason, '') ilike '%step limit%'
     and not p_resume then
    return jsonb_build_object('ok', false, 'code', 'done', 'status', proj.status);
  end if;

  if proj.step_lock_until is not null and proj.step_lock_until > now() then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  -- The lock was free, so any In Progress task was left behind by an interrupted step.
  update public.project_tasks
  set
    status = 'Assigned',
    result_summary = coalesce(nullif(result_summary, ''), 'Recovered after an interrupted step.'),
    updated_at = now()
  where project_id = p_project_id
    and owner_id = p_owner_id
    and status = 'In Progress';

  if p_resume then
    update public.project_tasks
    set
      status = 'Assigned',
      updated_at = now()
    where project_id = p_project_id
      and owner_id = p_owner_id
      and status = 'Failed';

    if proj.status in ('Paused', 'Failed')
       and coalesce(proj.pause_reason, '') not ilike '%step limit%' then
      update public.projects
      set
        status = 'In Progress',
        pause_reason = null,
        updated_at = now()
      where id = p_project_id;
    end if;
  elsif proj.status = 'Paused' then
    update public.projects
    set
      status = 'In Progress',
      pause_reason = null,
      updated_at = now()
    where id = p_project_id;
  end if;

  update public.projects
  set
    step_lock_until = now() + interval '4 minutes',
    updated_at = now()
  where id = p_project_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.hq_release_project_step(p_owner_id uuid, p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.projects
  set
    step_lock_until = null,
    updated_at = now()
  where id = p_project_id
    and owner_id = p_owner_id;
end;
$$;

revoke all on function public.hq_claim_project_step(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.hq_release_project_step(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_claim_project_step(uuid, uuid, boolean) to service_role;
grant execute on function public.hq_release_project_step(uuid, uuid) to service_role;
