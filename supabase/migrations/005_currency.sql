-- USD is the pivot. Only the server can fill or query this shared cache.
create table public.exchange_rates (
  date date not null,
  quote text not null check (quote ~ '^[A-Z]{3}$' and quote <> 'USD'),
  rate numeric not null check (rate > 0 and rate < 'Infinity'::numeric),
  source text not null default 'Frankfurter',
  fetched_at timestamptz not null default now(),
  primary key (date, quote)
);
alter table public.exchange_rates enable row level security;
revoke all on public.exchange_rates from public, anon, authenticated, service_role;
grant select, insert on public.exchange_rates to service_role;

-- Missing codes in pre-migration portfolios mean USD, including snapshots
-- that a pre-upgrade client might submit. Do not rewrite existing revisions.
create function public.check_portfolio_currency() returns trigger
language plpgsql set search_path = '' as $$
declare
  p jsonb; x jsonb; code text;
  units jsonb := '{}';
  prior jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
begin
  for p in select * from jsonb_array_elements(new.data->'properties') loop
    code := coalesce(p->>'currency', 'USD');
    if code !~ '^[A-Z]{3}$' then raise exception 'Invalid currency'; end if;
    if exists (
      select from jsonb_array_elements(prior->'properties') prev
      where prev->>'id' = p->>'id' and coalesce(prev->>'currency','USD') <> code
      and (exists (select from jsonb_array_elements(prior->'rooms') r
                   join jsonb_array_elements(prior->'agreements') a on a->>'room' = r->>'id'
                   where r->>'property' = p->>'id')
        or exists (select from jsonb_array_elements(prior->'bills') b where b->>'property' = p->>'id'))
    ) then raise exception 'Property currency is locked'; end if;
    units := units || jsonb_build_object(p->>'id', code);
  end loop;
  for x in select * from jsonb_array_elements(new.data->'rooms') loop
    units := units || jsonb_build_object(x->>'id', units->(x->>'property'));
  end loop;
  for x in select * from jsonb_array_elements(new.data->'agreements') loop
    code := coalesce(x->>'currency','USD');
    if code <> units->>(x->>'room') then raise exception 'Agreement currency mismatch'; end if;
    units := units || jsonb_build_object(x->>'id', code);
  end loop;
  for x in select * from jsonb_array_elements(new.data->'bills') loop
    if coalesce(x->>'currency','USD') <> units->>(x->>'property') then raise exception 'Bill currency mismatch'; end if;
  end loop;
  for x in select * from jsonb_array_elements(new.data->'entries') loop
    if coalesce(x->>'currency','USD') <> units->>(x->>'agreement') then raise exception 'Entry currency mismatch'; end if;
    if x ? 'fx' and not coalesce(
      x->'fx'->>'currency' ~ '^[A-Z]{3}$' and x->'fx'->>'currency' <> coalesce(x->>'currency','USD')
      and ((jsonb_typeof(x->'fx'->'actual') = 'number' and (x->'fx'->>'actual') ~ '^[1-9][0-9]{0,14}$')
        or (jsonb_typeof(x->'fx'->'rate') = 'number' and (x->'fx'->>'rate')::numeric > 0)), false)
      then raise exception 'Invalid conversion'; end if;
  end loop;
  return new;
end $$;
revoke all on function public.check_portfolio_currency() from public, anon, authenticated;
create trigger check_portfolio_currency before insert or update of data on public.portfolios
for each row execute function public.check_portfolio_currency();
