begin;

-- An invitation could be claimed once, before delivery, so a failed email could never be sent again.
-- Keep a row per attempt and allow three for each invitation. The sender's hourly limit still counts every attempt.
alter table public.invitation_mail drop constraint invitation_mail_pkey;
alter table public.invitation_mail add column id bigint generated always as identity primary key;

create or replace function public.claim_invitation_mail(sender_id uuid, invitation_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare recipient text;
begin
  perform pg_advisory_xact_lock(hashtextextended(sender_id::text, 0));
  select m.email into recipient from public.portfolio_managers m
    where m.id = invitation_id and m.owner = sender_id and m.manager is null
      and m.expires_at > now() + interval '6 days 23 hours';
  if recipient is null then return null; end if;
  delete from public.invitation_mail where sender = sender_id and claimed_at < now() - interval '1 hour';
  if (select count(*) from public.invitation_mail where sender = sender_id) >= 10
    or (select count(*) from public.invitation_mail where sender = sender_id and invitation = invitation_id) >= 3
  then return null; end if;
  insert into public.invitation_mail(invitation, sender) values (invitation_id, sender_id);
  return recipient;
end $$;
revoke all on function public.claim_invitation_mail(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_invitation_mail(uuid, uuid) to service_role;
commit;
