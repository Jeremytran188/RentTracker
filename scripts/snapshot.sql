-- One MVCC snapshot. Include identity links, never passwords, tokens or sessions.
select replace(encode(convert_to(jsonb_build_object(
  'users', (select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'email', email, 'email_confirmed_at', email_confirmed_at
  ) order by id), '[]') from auth.users),
  'portfolios', (select coalesce(jsonb_agg(p order by owner), '[]') from public.portfolios p),
  'portfolio_managers', (select coalesce(jsonb_agg(m order by id), '[]') from public.portfolio_managers m),
  'email_reminders', (select coalesce(jsonb_agg(r order by owner), '[]') from public.email_reminders r)
)::text, 'UTF8'), 'base64'), E'\n', '') as snapshot;
