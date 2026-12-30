begin;

-- RentTracker is for landlords and their managers, so tenants can no longer send requests through a link.
-- Release the app version without the tenant page first. Requests already sent stay, and guard_work still protects them.
drop function public.tenant_requests(uuid,text,jsonb);
commit;
