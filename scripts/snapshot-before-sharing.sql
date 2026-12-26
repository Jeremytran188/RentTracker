select replace(encode(convert_to(jsonb_build_object(
  'users', (select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'email', email, 'email_confirmed_at', email_confirmed_at
  ) order by id), '[]') from auth.users),
  'portfolios', (select coalesce(jsonb_agg(p order by owner), '[]') from public.portfolios p),
  'portfolio_managers', '[]'::jsonb,
  'email_reminders', '[]'::jsonb
)::text, 'UTF8'), 'base64'), E'\n', '') as snapshot
where to_regclass('public.portfolio_managers') is null
  and to_regclass('public.email_reminders') is null;
