-- One revision per landlord. References are local to the document.
create function public.valid_portfolio(doc jsonb) returns boolean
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
create table public.portfolios (
 owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 revision bigint not null default 1,
 data jsonb not null check(public.valid_portfolio(data))
);
alter table public.portfolios enable row level security;
revoke all on public.portfolios from public, anon, authenticated;
grant select, insert, update(data, revision) on public.portfolios to authenticated;
create policy own_portfolio on public.portfolios for all to authenticated
 using(owner=auth.uid()) with check(owner=auth.uid());
