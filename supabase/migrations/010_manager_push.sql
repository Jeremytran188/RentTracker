begin;

-- A manager can follow a shared portfolio. No portfolio means the person's own.
-- The key needs an accepted invitation, so leaving or revoking access also deletes the device's row.
alter table public.push_devices add column portfolio uuid check (portfolio <> owner),
  add constraint push_devices_access foreign key (portfolio, owner)
    references public.portfolio_managers(owner, manager) on delete cascade;
create index push_devices_portfolio on public.push_devices(portfolio);

-- Only a committed edit by a signed-in person can enqueue record IDs, and only for the other side:
-- a manager's payments and corrections for the landlord, and a landlord's new requests for managers.
create function public.queue_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare received text[]; outgoing text[]; requests text[];
begin
  if auth.uid() is null then return new; end if;
  if auth.uid() = new.owner then
    if not exists (select from public.push_devices d where d.portfolio = new.owner
        and d.options->>'newRequests' = 'true') then return new; end if;
    select array_agg(r->>'id') into requests
      from jsonb_array_elements(coalesce(new.data->'requests', '[]')) r
      left join jsonb_array_elements(coalesce(old.data->'requests', '[]')) o on o->>'id' = r->>'id'
      where o is null and r->>'status' in ('New','Approved','In progress');
    if requests is not null then
      update public.push_devices set pending = pending || requests, actor = auth.uid(), version = gen_random_uuid()
      where portfolio = new.owner and options->>'newRequests' = 'true';
    end if;
    return new;
  end if;
  if not exists (select from public.push_devices d where d.owner = new.owner and d.portfolio is null
      and 'true' in (d.options->>'manager', d.options->>'outgoing')) then return new; end if;
  -- A void stores its reason. It counts once, when it happens. Anything else that isn't new was already reported.
  select array_agg(e->>'id') filter (where nullif(e->>'voided','') is null and e->>'kind' in ('Rent','Bill','Received')),
         array_agg(e->>'id') filter (where nullif(e->>'voided','') is not null or e->>'kind' in ('Refund','Returned','Deducted','Applied'))
    into received, outgoing
    from jsonb_array_elements(new.data->'entries') e
    left join jsonb_array_elements(old.data->'entries') o on o->>'id' = e->>'id'
    where case when nullif(e->>'voided','') is null then o is null else o is not null and nullif(o->>'voided','') is null end;
  update public.push_devices set actor = auth.uid(), version = gen_random_uuid(), pending = pending
      || case when options->>'manager' = 'true' then coalesce(received, '{}') else '{}' end
      || case when options->>'outgoing' = 'true' then coalesce(outgoing, '{}') else '{}' end
    where owner = new.owner and portfolio is null
      and ((received is not null and options->>'manager' = 'true')
        or (outgoing is not null and options->>'outgoing' = 'true'));
  return new;
end $$;
revoke all on function public.queue_changes() from public, anon, authenticated;
drop trigger manager_payment_push on public.portfolios;
drop function public.queue_manager_payments();
create trigger queue_changes after update of data on public.portfolios
  for each row when (old.data->'entries' is distinct from new.data->'entries'
    or old.data->'requests' is distinct from new.data->'requests')
  execute function public.queue_changes();

-- As in 006, plus the shared portfolio a device follows. manager_id is whoever made the change, landlords included.
-- The name stays so the previous app version keeps working during a release.
drop function public.push_recipients(text,uuid,timestamptz);
create function public.push_recipients(after_id text, manager_id uuid, at_time timestamptz)
returns table(id text, version uuid, subscription jsonb, options jsonb, language text,
              today date, last_sent date, scheduled boolean, pending text[], data jsonb,
              portfolio uuid, owner_email text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.version, d.subscription, d.options, coalesce(u.raw_user_meta_data->>'language', d.language),
         localtime_at_device::date, d.last_sent, due, d.pending, p.data, d.portfolio, landlord.email::text
  from public.push_devices d
  join auth.users u on d.owner = u.id
  join public.portfolios p on p.owner = coalesce(d.portfolio, d.owner)
  left join auth.users landlord on landlord.id = d.portfolio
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

commit;
