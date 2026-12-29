-- Cancelled bookings retain their links but do not reserve dates.
begin;
-- One revision per landlord. References are local to the document.
create or replace function public.valid_portfolio(doc jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
 k text; x jsonb; y jsonb; data jsonb; ids text[] := '{}';
begin
 foreach k in array array['properties','rooms','tenants','agreements','bills','entries'] loop
   data := doc->k;
   if jsonb_typeof(data) is distinct from 'array' then return false; end if;
   for x in select * from jsonb_array_elements(data) loop
     if nullif(x->>'id','') is null or x->>'id'=any(ids) then return false; end if;
     ids := array_append(ids,x->>'id');
     if k in ('rooms','bills') and not exists(select from jsonb_array_elements(doc->'properties') p where p->>'id'=x->>'property') then return false; end if;
     if k='agreements' then
       if not exists(select from jsonb_array_elements(doc->'rooms') r where r->>'id'=x->>'room')
       or not exists(select from jsonb_array_elements(doc->'tenants') t where t->>'id'=x->>'tenant')
       or exists(select from jsonb_array_elements(data) a where a->>'room'=x->>'room' and a->>'id'<>x->>'id'
          and nullif(x->>'cancelled','') is null and nullif(a->>'cancelled','') is null
          and daterange((a->>'start')::date,nullif(a->>'end','')::date,'[]') && daterange((x->>'start')::date,nullif(x->>'end','')::date,'[]'))
       then return false; end if;
     end if;
     if k='bills' then
       for y in select * from jsonb_array_elements(x->'shares') loop
         if not exists(select from jsonb_array_elements(doc->'agreements') a join jsonb_array_elements(doc->'rooms') r on r->>'id'=a->>'room'
            where a->>'id'=y->>'agreement' and r->>'property'=x->>'property') then return false; end if;
       end loop;
     end if;
     if k='entries' and not exists(select from jsonb_array_elements(doc->'agreements') a where a->>'id'=x->>'agreement') then return false; end if;
   end loop;
 end loop;
 return true;
end $$;

-- Apply the same rules to direct portfolio updates and older clients.
create function public.guard_portfolio_records() returns trigger
language plpgsql set search_path = '' as $$
declare
  prior jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  doc jsonb := new.data;
  before_bin jsonb := coalesce(prior->'trash','[]');
  bin jsonb := coalesce(doc->'trash','[]');
  history jsonb := coalesce(prior->'activity','[]');
  events jsonb := coalesce(doc->'activity','[]');
  ms bigint := floor(extract(epoch from now()) * 1000);
  cutoff bigint := ms - 2592000000;
  day date := (now() at time zone coalesce(doc->>'calendarZone','UTC'))::date;
  k text; item jsonb; prev jsonb; cur jsonb; child jsonb; actor uuid := auth.uid();
  removed jsonb := '{}'; reserved jsonb := '{}';
begin
  if jsonb_typeof(bin) <> 'array' or jsonb_typeof(events) <> 'array'
     or jsonb_array_length(events) < jsonb_array_length(history)
     or exists(select from jsonb_array_elements(history) with ordinality h(v,n)
       where events->(n::int - 1) is distinct from v)
     or exists(select from jsonb_array_elements(events) with ordinality e(v,n)
       where n > jsonb_array_length(history) and
         (v->>'actor' is distinct from actor::text or jsonb_typeof(v->'at') is distinct from 'number'
          or jsonb_typeof(v->'action') is distinct from 'string' or jsonb_typeof(v->'id') is distinct from 'string'
          or coalesce(v->>'table','') not in ('properties','rooms','tenants','agreements','bills','entries')))
  then raise exception 'Invalid record history'; end if;

  -- A removal must preserve the complete original snapshot, including all rooms.
  for item in select value from jsonb_array_elements(bin) loop
    k := item->>'table';
    cur := item->'record';
    if coalesce(k,'') not in ('properties','rooms','tenants') or cur->>'id' is null
       or jsonb_typeof(item->'rooms') is distinct from 'array'
       or jsonb_typeof(item->'deletedAt') is distinct from 'number'
       or reserved ? (cur->>'id') then raise exception 'Invalid recycle bin'; end if;
    reserved := reserved || jsonb_build_object(cur->>'id',true);
    for child in select value from jsonb_array_elements(item->'rooms') loop
      if reserved ? (child->>'id') then raise exception 'Invalid recycle bin'; end if;
      reserved := reserved || jsonb_build_object(child->>'id',true);
    end loop;
    if exists(select from jsonb_array_elements(before_bin) b where b=item) then continue; end if;
    if actor is distinct from new.owner or abs((item->>'deletedAt')::bigint - ms) > 300000
       or exists(select from jsonb_array_elements(before_bin) b where b->'record'->>'id'=cur->>'id')
    then raise exception 'Only owners can delete unused records.'; end if;
    select value into prev from jsonb_array_elements(prior->k) where value->>'id'=cur->>'id';
    -- Legacy USD portfolios materialize their currency on the first normal save.
    if k='properties' and not prev ? 'currency' then prev := prev || '{"currency":"USD"}'; end if;
    if prev is distinct from cur or item->'rooms' is distinct from (
      select coalesce(jsonb_agg(r order by n),'[]') from jsonb_array_elements(prior->'rooms') with ordinality x(r,n)
        where k='properties' and r->>'property'=cur->>'id')
    then raise exception 'Invalid recycle bin'; end if;
    removed := removed || jsonb_build_object(cur->>'id',true);
    for child in select value from jsonb_array_elements(item->'rooms') loop
      removed := removed || jsonb_build_object(child->>'id',true);
    end loop;
  end loop;

  for item in select value from jsonb_array_elements(before_bin) loop
    if exists(select from jsonb_array_elements(bin) b where b=item) then continue; end if;
    if (item->>'deletedAt')::bigint <= cutoff then
      reserved := reserved || jsonb_build_object(item->'record'->>'id',true);
      continue;
    end if;
    if actor is distinct from new.owner or not exists(
      select from jsonb_array_elements(doc->(item->>'table')) x where x=item->'record')
      or exists(select from jsonb_array_elements(item->'rooms') r
        where not exists(select from jsonb_array_elements(doc->'rooms') x where x=r))
    then raise exception 'Invalid recycle bin restoration'; end if;
  end loop;

  foreach k in array array['properties','rooms','tenants','agreements','bills','entries'] loop
    if exists(select from jsonb_array_elements(doc->k) x where reserved ? (x->>'id'))
    then raise exception 'Record is in the recycle bin'; end if;
    for prev in select value from jsonb_array_elements(prior->k) loop
      select value into cur from jsonb_array_elements(doc->k) where value->>'id'=prev->>'id';
      if cur is null then
        if k not in ('properties','rooms','tenants') or not removed ? (prev->>'id')
        then raise exception 'Only owners can delete unused records.'; end if;
        continue;
      end if;
      if (k in ('rooms','bills') and prev->>'property' is distinct from cur->>'property')
        or (k='agreements' and (prev->>'room' is distinct from cur->>'room'
          or prev->>'tenant' is distinct from cur->>'tenant' or prev->>'start' is distinct from cur->>'start'))
        or (k='entries' and prev->>'agreement' is distinct from cur->>'agreement')
      then raise exception 'Rental links cannot be changed'; end if;
      if k in ('agreements','bills') and prev->>'cancelled' is not null
        and (prev->>'cancelled' is distinct from cur->>'cancelled' or prev->>'cancelReason' is distinct from cur->>'cancelReason')
      then raise exception 'Cancellation cannot be reversed'; end if;
      if k='entries' and prev->>'voided' is not null and prev->>'voided' is distinct from cur->>'voided'
      then raise exception 'Voids cannot be reversed'; end if;
    end loop;
  end loop;

  for cur in select value from jsonb_array_elements(doc->'agreements') loop
    select value into prev from jsonb_array_elements(prior->'agreements') where value->>'id'=cur->>'id';
    if cur->>'cancelled' is not null then
      if nullif(trim(cur->>'cancelReason'),'') is null or nullif(cur->>'cancelled','') is null
        or (prev->>'cancelled' is null and (prev is null or (cur->>'start')::date <= day))
        or exists(select from jsonb_array_elements(doc->'entries') e
          where e->>'agreement'=cur->>'id' and nullif(e->>'voided','') is null)
        or exists(select from jsonb_array_elements(doc->'bills') b, jsonb_array_elements(b->'shares') s
          where s->>'agreement'=cur->>'id' and nullif(b->>'cancelled','') is null)
      then raise exception 'Invalid agreement cancellation'; end if;
    elsif coalesce(nullif(cur->>'end','')::date,'infinity'::date) >= day and exists(
      select from jsonb_array_elements(doc->'rooms') r
        join jsonb_array_elements(doc->'properties') p on p->>'id'=r->>'property'
        cross join jsonb_array_elements(doc->'tenants') t
      where r->>'id'=cur->>'room' and t->>'id'=cur->>'tenant'
        and exists(select from (values ('rooms',r),('properties',p),('tenants',t)) link(kind,x)
          where (x->>'archived')::boolean and
            (prev is null or prev->>'end' is distinct from cur->>'end' or not exists(
              select from jsonb_array_elements(prior->kind) o where o->>'id'=x->>'id' and (o->>'archived')::boolean)))
    ) then raise exception 'Restore the property, room and tenant before activating this agreement.'; end if;
  end loop;
  return new;
end $$;
revoke all on function public.guard_portfolio_records() from public, anon, authenticated;
create trigger guard_portfolio_records before insert or update of data on public.portfolios
for each row execute function public.guard_portfolio_records();

-- Increment the revision so a stale browser cannot write expired snapshots back.
create function public.purge_recycle_bin() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  cutoff bigint := floor(extract(epoch from now()) * 1000) - 2592000000;
  affected integer;
begin
  update public.portfolios p set revision = revision + 1,
    data = jsonb_set(data, '{trash}', (select coalesce(jsonb_agg(x order by n),'[]')
      from jsonb_array_elements(p.data->'trash') with ordinality s(x,n)
      where (x->>'deletedAt')::bigint > cutoff))
    where exists(select from jsonb_array_elements(p.data->'trash') x
      where (x->>'deletedAt')::bigint <= cutoff);
  get diagnostics affected = row_count;
  return affected;
end $$;
revoke all on function public.purge_recycle_bin() from public, anon, authenticated;
grant execute on function public.purge_recycle_bin() to service_role;
commit;
