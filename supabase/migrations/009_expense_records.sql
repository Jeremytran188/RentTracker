begin;

-- Voided expenses are final and each expense keeps its own history, as 007 does for payments.
-- Release the app version that records expense history first. Older versions don't send it.
create function public.guard_expenses() returns trigger
language plpgsql set search_path = '' as $$
declare
  prior jsonb := case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
  void_keys text[] := array['voided','voidDate','history'];
  cur jsonb; prev jsonb; history jsonb; events jsonb;
begin
  -- guard_work rejects malformed lists and removed expenses.
  if jsonb_typeof(new.data->'expenses') is distinct from 'array' then return new; end if;
  for cur, prev in
    select c, p from jsonb_array_elements(new.data->'expenses') c
      left join jsonb_array_elements(prior->'expenses') p on p->>'id'=c->>'id'
  loop
    if nullif(prev->>'voided','') is not null and cur is distinct from prev
      then raise exception 'Voids cannot be reversed'; end if;

    -- A void needs a reason and can't change anything else at the same time.
    if cur ? 'voided' and (jsonb_typeof(cur->'voided') <> 'string'
        or nullif(trim(cur->>'voided'),'') is null or nullif(cur->>'voidDate','') is null
        or (prev is not null and cur - void_keys is distinct from prev - void_keys))
      then raise exception 'Invalid expense void'; end if;
    if cur ? 'voided' and exists(select from jsonb_array_elements(new.data->'bills') b
        where b->>'expense'=cur->>'id' and nullif(b->>'cancelled','') is null)
      then raise exception 'Cancel the linked bill before voiding this expense.'; end if;

    history := coalesce(prev->'history','[]');
    events := coalesce(cur->'history','[]');
    if jsonb_typeof(events) <> 'array' then raise exception 'Invalid expense history'; end if;
    if exists(select from jsonb_array_elements(history) with ordinality h(v,n)
        where events->(n::int - 1) is distinct from v)
      or exists(select from jsonb_array_elements(events) with ordinality e(v,n)
        where n > jsonb_array_length(history) and
          (v->>'actor' is distinct from auth.uid()::text or jsonb_typeof(v->'at') is distinct from 'number'
           or jsonb_typeof(v->'action') is distinct from 'string'))
      -- Anything that changes a total must add an event.
      or (prev is not null and jsonb_array_length(events) = jsonb_array_length(history)
        and exists(select from unnest(array['amount','share','currency','paid','direct','property','voided']) k
          where cur->>k is distinct from prev->>k))
      then raise exception 'Invalid expense history'; end if;
  end loop;
  return new;
end $$;
revoke all on function public.guard_expenses() from public, anon, authenticated;
create trigger guard_expenses before insert or update of data on public.portfolios
for each row execute function public.guard_expenses();
commit;
