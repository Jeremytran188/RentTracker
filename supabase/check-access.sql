-- Run as postgres after migration 010. Missing objects also fail the check.
do $$
declare
  target regclass;
  expected text[];
  actual text[];
begin
  if exists (select from pg_roles where rolname in ('anon','authenticated')
             and (rolsuper or rolbypassrls)) then
    raise exception 'Client role bypasses RLS';
  end if;
  for target, expected in values
    ('public.portfolios'::regclass, array['manager_edit','manager_read','own_portfolio']),
    ('public.portfolio_managers'::regclass, array['invite_manager','remove_access','see_access']),
    ('public.email_reminders'::regclass, array['own_reminders'])
  loop
    if not exists (select from pg_class where oid = target and relrowsecurity
                   and pg_get_userbyid(relowner) not in ('anon','authenticated')) then
      raise exception 'Check RLS and ownership for %', target;
    end if;
    select array_agg(polname::text order by polname) into actual
      from pg_policy where polrelid = target;
    if actual is distinct from expected or exists (
      select from pg_policy where polrelid = target
        and polroles <> array['authenticated'::regrole::oid]
    ) then raise exception 'Unexpected policies for %', target; end if;
    if has_any_column_privilege('anon', target, 'SELECT, INSERT, UPDATE, REFERENCES')
       or has_table_privilege('anon', target, 'DELETE, TRUNCATE, TRIGGER')
       or has_table_privilege('authenticated', target, 'TRUNCATE, TRIGGER')
       or not has_table_privilege('authenticated', target, 'SELECT') then
      raise exception 'Check client grants on %', target;
    end if;
  end loop;
  if not exists (select from pg_trigger where tgrelid='public.portfolios'::regclass
      and tgname='guard_portfolio_records' and tgenabled in ('O','A'))
    or has_function_privilege('authenticated','public.purge_recycle_bin()','EXECUTE')
    or has_function_privilege('anon','public.purge_recycle_bin()','EXECUTE')
    or not has_function_privilege('service_role','public.purge_recycle_bin()','EXECUTE')
  then raise exception 'Check record protection and recycle bin grants'; end if;
  if not exists (select from pg_trigger where tgrelid='public.portfolios'::regclass
      and tgname='guard_work' and tgenabled in ('O','A'))
    or has_function_privilege('anon','public.tenant_requests(uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.tenant_requests(uuid,text,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.tenant_requests(uuid,text,jsonb)','EXECUTE')
  then raise exception 'Check request protection and tenant link grants'; end if;
  if not exists (select from pg_trigger where tgrelid='public.portfolios'::regclass
      and tgname='guard_expenses' and tgenabled in ('O','A'))
  then raise exception 'Check expense protection'; end if;
  if not (select relrowsecurity from pg_class where oid='public.push_devices'::regclass)
    or exists (select from pg_policy where polrelid='public.push_devices'::regclass)
    or has_any_column_privilege('anon','public.push_devices','SELECT, INSERT, UPDATE, REFERENCES')
    or has_any_column_privilege('authenticated','public.push_devices','SELECT, INSERT, UPDATE, REFERENCES')
    or not exists (select from pg_constraint where conname='push_devices_access'
      and conrelid='public.push_devices'::regclass and confdeltype='c')
    or not exists (select from pg_trigger where tgrelid='public.portfolios'::regclass
      and tgname='queue_changes' and tgenabled in ('O','A'))
    or has_function_privilege('anon','public.push_recipients(text,uuid,timestamptz)','EXECUTE')
    or has_function_privilege('authenticated','public.push_recipients(text,uuid,timestamptz)','EXECUTE')
  then raise exception 'Check push devices and their access to shared portfolios'; end if;
  if has_function_privilege('anon','public.shared_portfolios()','EXECUTE')
     or has_function_privilege('anon','public.accept_portfolio(uuid)','EXECUTE')
     or has_function_privilege('anon','public.reminder_recipients(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.reminder_recipients(uuid)','EXECUTE')
     or has_column_privilege('authenticated','public.portfolio_managers','manager','INSERT, UPDATE')
     or has_column_privilege('authenticated','public.email_reminders','last_sent_on','INSERT, UPDATE')
  then raise exception 'Unexpected client access to privileged operations'; end if;
end $$;
