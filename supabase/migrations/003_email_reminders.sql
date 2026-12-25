-- Keep consent outside the portfolio document, which managers can edit.
create table public.email_reminders (
  owner uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  time_zone text not null check (length(time_zone) between 1 and 100),
  language text not null check (length(language) between 1 and 16),
  last_sent_on date
);
alter table public.email_reminders enable row level security;
revoke all on public.email_reminders from public, anon, authenticated;
grant select, insert(owner, enabled, time_zone, language), update(enabled, time_zone, language)
  on public.email_reminders to authenticated;
create policy own_reminders on public.email_reminders for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
grant select, update(last_sent_on) on public.email_reminders to service_role;

-- Read the current verified email from Auth. Never take a recipient from the portfolio.
create function public.reminder_recipients(after_owner uuid default null)
returns table (owner uuid, email text, time_zone text, language text, last_sent_on date, data jsonb)
language sql stable security definer set search_path = '' as $$
  select r.owner, u.email::text, r.time_zone,
    coalesce(u.raw_user_meta_data->>'language', r.language), r.last_sent_on, p.data
  from public.email_reminders r
  join auth.users u on u.id = r.owner
  join public.portfolios p on p.owner = r.owner
  where r.enabled and u.email_confirmed_at is not null and nullif(u.email, '') is not null
    and (after_owner is null or r.owner > after_owner)
  order by r.owner
  limit 20
$$;
revoke all on function public.reminder_recipients(uuid) from public, anon, authenticated;
grant execute on function public.reminder_recipients(uuid) to service_role;
