-- ─────────────────────────────────────────────────────────────────────────────
-- MeroKitab — Fix Security Definer View on public.user_profiles
--
-- Why this migration exists
-- -------------------------
-- Supabase Security Advisor flags views defined without security_invoker = true
-- as a Critical issue (security_definer_view lint).
-- By default in Postgres, views execute with the creator's permissions and bypass RLS.
-- Adding security_invoker = true instructs PostgreSQL 15+ to enforce row-level
-- security (RLS) policies and permissions of the querying user instead.
-- ─────────────────────────────────────────────────────────────────────────────

alter view if exists public.user_profiles set (security_invoker = true);
