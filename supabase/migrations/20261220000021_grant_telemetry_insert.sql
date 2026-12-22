-- Grant client telemetry writes.
--
-- The RLS policies in 20261029000003_rls_policies.sql already allow anon/authenticated inserts
-- with check (user_id is null or user_id = auth.uid()), but these tables were created WITHOUT a
-- table-level GRANT to the anon role. PostgREST therefore rejects the analytics insert with
-- PostgreSQL error 42501 ("permission denied for table analytics_events"), surfaced as HTTP 401 —
-- the "Failed to load resource: 401" seen on app boot. Granting INSERT closes that gap so the
-- auth-free telemetryClient (and authenticated users) can record events.
do $$
declare
  t text;
begin
  foreach t in array array['analytics_events', 'analytics_logs', 'app_errors', 'app_performance_metrics']
  loop
    -- Skip tables that do not exist in this project (analytics_logs is optional).
    if to_regclass('public.' || t) is not null then
      execute format('grant insert on public.%I to anon, authenticated', t);
    end if;
  end loop;
end;
$$;
