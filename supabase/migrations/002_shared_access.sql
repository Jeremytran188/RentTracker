-- Only an accepted invitation grants access. Bind it to the account permanently,
-- so a later change of email cannot transfer access to another person.
create table public.portfolio_managers (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.portfolios(owner) on delete cascade,
  email text not null check (email = lower(trim(email)) and length(email) between 3 and 320),
  expires_at timestamptz not null default now() + interval '7 days',
  manager uuid references auth.users(id) on delete cascade check (manager <> owner),
  unique(owner, email),
  unique(owner, manager)
);
alter table public.portfolio_managers enable row level security;
revoke all on public.portfolio_managers from public, anon, authenticated;
grant select, insert(email), delete on public.portfolio_managers to authenticated;
create policy see_access on public.portfolio_managers for select to authenticated
  using (owner = auth.uid() or manager = auth.uid());
create policy invite_manager on public.portfolio_managers for insert to authenticated
  with check (owner = auth.uid() and manager is null);
create policy remove_access on public.portfolio_managers for delete to authenticated
  using (owner = auth.uid() or manager = auth.uid());

create policy manager_read on public.portfolios for select to authenticated
  using (exists (select from public.portfolio_managers m
    where m.owner = portfolios.owner and m.manager = auth.uid()));
create policy manager_edit on public.portfolios for update to authenticated
  using (exists (select from public.portfolio_managers m
    where m.owner = portfolios.owner and m.manager = auth.uid()));

-- Resolve verified addresses in Auth without exposing a user directory.
create function public.shared_portfolios()
returns table (id uuid, owner uuid, owner_email text, accepted boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.owner, landlord.email::text, m.manager is not null
  from public.portfolio_managers m
  join auth.users landlord on landlord.id = m.owner
  join auth.users recipient on recipient.id = auth.uid()
  where m.manager = recipient.id or (
    m.manager is null and m.owner <> recipient.id and m.expires_at > now()
    and recipient.email_confirmed_at is not null and lower(recipient.email) = m.email
  )
$$;

create function public.accept_portfolio(invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.portfolio_managers m set manager = recipient.id
  from auth.users recipient
  where m.id = invitation and m.manager is null and m.owner <> recipient.id
    and m.expires_at > now() and recipient.id = auth.uid()
    and recipient.email_confirmed_at is not null and lower(recipient.email) = m.email;
  if not found then raise exception 'Invitation unavailable. Refresh shared access.'; end if;
end $$;
revoke all on function public.shared_portfolios(), public.accept_portfolio(uuid) from public, anon;
grant execute on function public.shared_portfolios(), public.accept_portfolio(uuid) to authenticated;
