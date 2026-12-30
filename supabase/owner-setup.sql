-- Highland Hub HQ owner setup
-- 1. Create the owner in Supabase Auth first: Authentication > Users > Add user
--    Use email + password, and mark the email as confirmed.
-- 2. Replace OWNER_EMAIL_HERE with that exact email.
-- 3. Run this whole script in the SQL editor.
-- This file does not contain a real email on purpose.

do $$
declare
  owner_email text := 'OWNER_EMAIL_HERE';
  owner_id uuid;
  room_id uuid;
begin
  if owner_email = 'OWNER_EMAIL_HERE' or position('@' in owner_email) = 0 then
    raise exception 'Replace OWNER_EMAIL_HERE with the owner Auth email before running this script.';
  end if;

  select id into owner_id
  from auth.users
  where lower(email) = lower(owner_email);

  if owner_id is null then
    raise exception 'No Auth user found for %. Create that user first.', owner_email;
  end if;

  insert into public.hq_owners (user_id)
  values (owner_id)
  on conflict (user_id) do nothing;

  insert into public.usage_accounts (owner_id)
  values (owner_id)
  on conflict (owner_id) do nothing;

  insert into public.chat_rooms (owner_id, name)
  values (owner_id, 'Highland Hub Group Chat')
  on conflict (owner_id) do update
    set name = excluded.name
  returning id into room_id;

  if room_id is null then
    select id into room_id from public.chat_rooms where owner_id = owner_id;
  end if;

  insert into public.ai_employees (owner_id, slug, name, role_summary, sort_order)
  values
    (owner_id, 'ceo', 'HUB CEO', 'Leadership and company priorities', 1),
    (owner_id, 'technology', 'Product & Technology', 'Product, website, and app planning', 2),
    (owner_id, 'engineering', 'Engineering', 'Building, bugs, and technical fixes', 3),
    (owner_id, 'marketing', 'Marketing & Outreach', 'Brand, outreach, and customer growth', 4),
    (owner_id, 'finance', 'Sales & Finance', 'Pricing, costs, budget, and revenue', 5),
    (owner_id, 'research', 'Research & Intelligence', 'Research, comparison, and fact checks', 6),
    (owner_id, 'hr', 'HR & Workplace Relations', 'People, hiring, and workplace issues', 7),
    (owner_id, 'legal', 'Legal & Compliance Research', 'Contracts, rules, and compliance questions', 8)
  on conflict (owner_id, slug) do update
    set
      name = excluded.name,
      role_summary = excluded.role_summary,
      sort_order = excluded.sort_order;
end $$;
