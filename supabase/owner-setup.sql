-- Highland Hub HQ owner setup
-- 1. Create the owner in Supabase Auth first: Authentication > Users > Add user
--    Use email + password, and mark the email as confirmed.
-- 2. Replace OWNER_EMAIL_HERE with that exact email.
-- 3. Run this whole script in the SQL editor.
-- This file does not contain a real email on purpose.
-- Variable names are prefixed so they cannot collide with table columns.

do $$
declare
  owner_email text := 'OWNER_EMAIL_HERE';
  v_owner_id uuid;
  v_room_id uuid;
begin
  if owner_email is null or position('@' in owner_email) = 0 or owner_email like 'OWNER_EMAIL%' then
    raise exception 'Replace the placeholder owner email with the owner Auth email before running this script.';
  end if;

  select users.id into v_owner_id
  from auth.users as users
  where lower(users.email) = lower(owner_email);

  if v_owner_id is null then
    raise exception 'No Auth user found for %. Create that user first.', owner_email;
  end if;

  insert into public.hq_owners (user_id)
  values (v_owner_id)
  on conflict (user_id) do nothing;

  insert into public.usage_accounts (owner_id)
  values (v_owner_id)
  on conflict (owner_id) do nothing;

  insert into public.chat_rooms (owner_id, name)
  values (v_owner_id, 'Highland Hub Group Chat')
  on conflict (owner_id) do update
    set name = excluded.name
  returning chat_rooms.id into v_room_id;

  if v_room_id is null then
    select rooms.id into v_room_id
    from public.chat_rooms as rooms
    where rooms.owner_id = v_owner_id;
  end if;

  insert into public.ai_employees (
    owner_id, slug, name, role_summary, sort_order, provider_label, model_id, gateway
  )
  values
    (v_owner_id, 'ceo', 'HUB CEO', 'Leadership and company priorities', 1, 'Cohere', 'cohere/command-a-plus', 'openrouter'),
    (v_owner_id, 'technology', 'Product & Technology', 'Product, website, and app planning', 2, 'OpenAI', 'gpt-6-luna', 'openai'),
    (v_owner_id, 'engineering', 'Engineering', 'Building, bugs, and technical fixes', 3, 'Anthropic', 'anthropic/claude-sonnet-5.6', 'openrouter'),
    (v_owner_id, 'marketing', 'Marketing & Outreach', 'Brand, outreach, and customer growth', 4, 'xAI', 'x-ai/grok-4.3', 'openrouter'),
    (v_owner_id, 'finance', 'Sales & Finance', 'Pricing, costs, budget, and revenue', 5, 'Google', 'google/gemini-3.5-flash-lite', 'openrouter'),
    (v_owner_id, 'research', 'Research & Intelligence', 'Research, comparison, and fact checks', 6, 'Perplexity', 'perplexity/sonar', 'openrouter'),
    (v_owner_id, 'hr', 'HR & Workplace Relations', 'People, hiring, and workplace issues', 7, 'Mistral', 'mistralai/mistral-5-flash', 'openrouter'),
    (v_owner_id, 'legal', 'Legal & Compliance Research', 'Contracts, rules, and compliance questions', 8, 'DeepSeek', 'deepseek/deepseek-v4.1-flash-1214', 'openrouter')
  on conflict (owner_id, slug) do update
    set
      name = excluded.name,
      role_summary = excluded.role_summary,
      sort_order = excluded.sort_order,
      provider_label = excluded.provider_label,
      model_id = excluded.model_id,
      gateway = excluded.gateway;
end $$;
