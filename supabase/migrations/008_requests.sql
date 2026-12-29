begin;

-- Optional arrays keep existing documents readable. Reject dangling links and
-- stale clients that would discard a request or expense.
create function public.guard_work() returns trigger
language plpgsql set search_path = '' as $$
declare
  doc jsonb := new.data;
  prior jsonb := case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
  kind text; x jsonb; r jsonb; previous jsonb; ids text[] := '{}';
begin
  foreach kind in array array['requests','expenses'] loop
    if jsonb_typeof(coalesce(doc->kind, '[]')) <> 'array' then raise exception 'Invalid records'; end if;
    for previous in select value from jsonb_array_elements(prior->kind) loop
      select value into x from jsonb_array_elements(doc->kind) where value->>'id'=previous->>'id';
      if x is null or (previous ? 'source' and
         (x->'source' is distinct from previous->'source' or x->'agreement' is distinct from previous->'agreement'))
        then raise exception 'Invalid work history'; end if;
    end loop;
    for x in select value from jsonb_array_elements(doc->kind) loop
      if nullif(x->>'id','') is null or x->>'id'=any(ids) or nullif(trim(x->>'title'),'') is null
        or not exists(select from jsonb_array_elements(doc->'properties') p where p->>'id'=x->>'property'
          and coalesce(p->>'currency','USD')=x->>'currency')
        or (nullif(x->>'room','') is not null and not exists(select from jsonb_array_elements(doc->'rooms') u
          where u->>'id'=x->>'room' and u->>'property'=x->>'property'))
        or (nullif(x->>'tenant','') is not null and not exists(select from jsonb_array_elements(doc->'tenants') t
          where t->>'id'=x->>'tenant'))
        or (nullif(x->>'agreement','') is not null and not exists(select from jsonb_array_elements(doc->'agreements') a
          join jsonb_array_elements(doc->'rooms') u on a->>'room'=u->>'id'
          where a->>'id'=x->>'agreement' and a->>'tenant'=x->>'tenant' and u->>'property'=x->>'property'
            and (nullif(x->>'room','') is null or a->>'room'=x->>'room')))
        then raise exception 'Invalid work links'; end if;
      ids := array_append(ids,x->>'id');
      if kind='requests' then
        if coalesce(x->>'status','') not in ('New','Approved','In progress','Completed','Declined','Cancelled')
          or jsonb_typeof(x->'timeline') is distinct from 'array' then raise exception 'Invalid request'; end if;
      else
        if jsonb_typeof(x->'amount') is distinct from 'number' or jsonb_typeof(x->'share') is distinct from 'number'
          or x->>'amount' !~ '^[1-9][0-9]{0,14}$' or x->>'share' !~ '^[0-9]{1,15}$'
          or (x->>'amount')::bigint < (x->>'share')::bigint then raise exception 'Invalid expense'; end if;
        if nullif(x->>'request','') is not null and not exists(select from jsonb_array_elements(doc->'requests') q
          where q->>'id'=x->>'request' and q->>'property'=x->>'property' and q->>'room'=x->>'room')
          then raise exception 'Invalid expense request'; end if;
      end if;
    end loop;
  end loop;
  ids := '{}';
  for r in select value from jsonb_array_elements(doc->'bills') where value ? 'expense' and value->>'cancelled' is null loop
    if r->>'expense'=any(ids) or jsonb_array_length(r->'shares') is distinct from 1
      or not exists(select from jsonb_array_elements(doc->'expenses') e where e->>'id'=r->>'expense'
        and e->>'property'=r->>'property' and e->>'agreement'=r#>>'{shares,0,agreement}'
        and e->>'share'=r#>>'{shares,0,amount}' and e->>'share'=r->>'amount'
        and e->>'direct'='false' and (e->>'share')::bigint>0)
      then raise exception 'Invalid expense reimbursement'; end if;
    ids := array_append(ids,r->>'expense');
  end loop;
  return new;
end $$;
revoke all on function public.guard_work() from public, anon, authenticated;
create trigger guard_work before insert or update of data on public.portfolios
for each row execute function public.guard_work();

-- Service-only RPC. Never return the document, landlord edits, notes or other tenants' requests.
create function public.tenant_requests(account_id uuid, link_hash text, submission jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  doc jsonb; lease jsonb; prop jsonb; requests jsonb; item jsonb;
  ms bigint := floor(extract(epoch from now())*1000);
begin
  if submission is null then
    select data into doc from public.portfolios where owner=account_id;
  else
    select data into doc from public.portfolios where owner=account_id for update;
  end if;
  select value into lease from jsonb_array_elements(doc->'agreements')
    where value#>>'{portal,hash}'=link_hash and link_hash ~ '^[a-f0-9]{64}$'
      and (value#>>'{portal,expires}')::bigint>ms and value->>'cancelled' is null
      and coalesce(nullif(value->>'end','')::date,'infinity'::date)>=(now() at time zone coalesce(doc->>'calendarZone','UTC'))::date;
  if lease is null then return null; end if;
  select p into prop from jsonb_array_elements(doc->'rooms') u join jsonb_array_elements(doc->'properties') p
    on p->>'id'=u->>'property' where u->>'id'=lease->>'room';
  requests := coalesce(doc->'requests','[]');
  if submission is not null and not exists(select from jsonb_array_elements(requests) q
    where q#>>'{source,hash}'=link_hash and q#>>'{source,key}'=submission->>'key') then
    if (select count(*) from jsonb_array_elements(requests) q where q->>'agreement'=lease->>'id'
        and q ? 'source' and (q->>'created')::bigint>ms-86400000)>=10 then return '{"limited":true}'; end if;
    item := jsonb_build_object('id',gen_random_uuid(),'created',ms,'agreement',lease->>'id',
      'property',prop->>'id','room',lease->>'room','tenant',lease->>'tenant','currency',coalesce(prop->>'currency','USD'),
      'source',jsonb_build_object('hash',link_hash,'key',submission->>'key','title',submission->>'title'),
      'title',submission->>'title','description',submission->>'description','category',submission->>'category',
      'stage','During tenancy','priority','Normal','responsibility','Landlord','status','New',
      'timeline',jsonb_build_array(jsonb_build_object('at',ms,'status','New','action','Submitted by tenant')));
    requests := requests || jsonb_build_array(item);
    update public.portfolios set data=jsonb_set(doc,'{requests}',requests),revision=revision+1 where owner=account_id;
  end if;
  return jsonb_build_object('requests',coalesce((select jsonb_agg(jsonb_build_object(
    'title',q#>>'{source,title}','status',q->>'status','created',q->'created') order by (q->>'created')::bigint desc)
    from jsonb_array_elements(requests) q where q#>>'{source,hash}'=link_hash and q->>'agreement'=lease->>'id'),'[]'));
end $$;
revoke all on function public.tenant_requests(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tenant_requests(uuid,text,jsonb) to service_role;
commit;
