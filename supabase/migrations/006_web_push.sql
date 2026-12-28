-- One opt-in per browser subscription. Only the server handles push credentials.
create table public.push_devices (
  id text primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  subscription jsonb not null,
  options jsonb not null,
  time_zone text not null,
  send_hour smallint not null check (send_hour between 0 and 23),
  language text not null,
  version uuid not null default gen_random_uuid(),
  last_sent date,
  last_test timestamptz,
  pending text[] not null default '{}',
  actor uuid
);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.push_devices to service_role;
create index push_devices_owner on public.push_devices(owner);

-- Only a committed portfolio edit by a manager can enqueue payment IDs.
create function public.queue_manager_payments() returns trigger
language plpgsql security definer set search_path = '' as $$
declare payments text[];
begin
  if auth.uid() is null or auth.uid() = new.owner or
      not exists (select from public.push_devices d where d.owner = new.owner
        and d.options->>'manager' = 'true') then return new; end if;
  select array_agg(e->>'id') into payments from jsonb_array_elements(new.data->'entries') e
    where e->>'kind' in ('Rent','Bill','Received') and e->>'voided' is distinct from 'true'
    and not exists (select from jsonb_array_elements(old.data->'entries') o where o->>'id' = e->>'id');
  if payments is not null then
    update public.push_devices set pending = pending || payments, actor = auth.uid(), version = gen_random_uuid()
    where owner = new.owner and options->>'manager' = 'true';
  end if;
  return new;
end $$;
revoke all on function public.queue_manager_payments() from public, anon, authenticated;
create trigger manager_payment_push after update of data on public.portfolios
  for each row when (old.data->'entries' is distinct from new.data->'entries')
  execute function public.queue_manager_payments();

-- Filter by the device's local hour before transferring any portfolio data.
-- A manager request can only flush already queued alerts from that actor.
create function public.push_recipients(after_id text, manager_id uuid, at_time timestamptz)
returns table(id text, version uuid, subscription jsonb, options jsonb, language text,
              today date, last_sent date, scheduled boolean, pending text[], data jsonb)
language sql stable security definer set search_path = '' as $$
  select d.id, d.version, d.subscription, d.options, coalesce(u.raw_user_meta_data->>'language', d.language),
         localtime_at_device::date, d.last_sent, due, d.pending, p.data
  from public.push_devices d
  join auth.users u on d.owner = u.id
  join public.portfolios p on d.owner = p.owner
  cross join lateral (select at_time at time zone d.time_zone as localtime_at_device) clock
  cross join lateral (select manager_id is null
      and extract(hour from localtime_at_device) = d.send_hour
      and (d.last_sent is null or d.last_sent < localtime_at_device::date) as due) schedule
  where u.email_confirmed_at is not null and d.id > after_id
    and (due or (cardinality(d.pending) > 0 and (manager_id is null or d.actor = manager_id)))
  order by d.id limit 25
$$;
revoke all on function public.push_recipients(text,uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.push_recipients(text,uuid,timestamptz) to service_role;

-- Check time zone names against this server before storing them.
create function public.validate_push_zone() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.time_zone;
  return new;
end $$;
create trigger check_push_zone before insert or update of time_zone on public.push_devices
  for each row execute function public.validate_push_zone();
