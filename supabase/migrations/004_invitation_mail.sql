create table public.invitation_mail (
  invitation uuid primary key,
  sender uuid not null references auth.users(id) on delete cascade,
  claimed_at timestamptz not null default now()
);
alter table public.invitation_mail enable row level security;
revoke all on public.invitation_mail from public, anon, authenticated;
create index on public.invitation_mail(sender, claimed_at);

create function public.claim_invitation_mail(sender_id uuid, invitation_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare recipient text;
begin
  perform pg_advisory_xact_lock(hashtextextended(sender_id::text, 0));
  select m.email into recipient from public.portfolio_managers m
    where m.id = invitation_id and m.owner = sender_id and m.manager is null
      and m.expires_at > now() + interval '6 days 23 hours';
  if recipient is null then return null; end if;
  delete from public.invitation_mail where sender = sender_id and claimed_at < now() - interval '1 hour';
  if (select count(*) from public.invitation_mail where sender = sender_id) >= 10 then return null; end if;
  insert into public.invitation_mail(invitation, sender) values (invitation_id, sender_id)
    on conflict do nothing;
  if found then return recipient; end if;
  return null;
end $$;
revoke all on function public.claim_invitation_mail(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_invitation_mail(uuid, uuid) to service_role;
