-- The auth.users -> public.users trigger from migration 2 read new.provider, but Supabase's
-- auth.users has no provider column (the provider lives in raw_app_meta_data). Every hosted
-- signup therefore failed with `record "new" has no field "provider"` and GoTrue reported
-- "Database error creating new user". Local validation missed it because the offline auth.users
-- stub carried a provider column; that stub now mirrors the hosted schema.
--
-- This migration installs the corrected trigger and removes the temporary probe objects that
-- were used to find the failure on the hosted project.

create or replace function public.mk_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (
    id, user_id, email, name, password, auth_provider,
    email_verified, email_verified_at, role
  )
  values (
    new.id,
    public.mk_generate_display_user_id(),
    coalesce(nullif(new.email, ''), new.id || '@unverified.merokitab.invalid'),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Member'
    ),
    '',
    coalesce(nullif(new.raw_app_meta_data ->> 'provider', ''), 'email'),
    case when new.email_confirmed_at is not null then 1 else 0 end,
    new.email_confirmed_at,
    'user'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- GoTrue inserts the auth user first and writes email_confirmed_at in a later UPDATE (email
-- link, admin confirmation), so the INSERT trigger alone would leave public.users.email_verified
-- at 0 forever. Mirror the confirmation onto the profile.
create or replace function public.mk_sync_email_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is distinct from old.email_confirmed_at then
    update public.users
       set email_verified = case when new.email_confirmed_at is not null then 1 else 0 end,
           email_verified_at = new.email_confirmed_at
     where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists mk_on_auth_user_confirmed on auth.users;
create trigger mk_on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.mk_sync_email_verified();

drop function if exists public.mk_probe_profile_insert_definer(uuid);
drop function if exists public.mk_probe_profile_insert_invoker(uuid);
drop function if exists public.mk_probe_trigger_insert(uuid);
drop function if exists public.mk_probe_handler();
drop function if exists public.mk_debug_auth_user_columns();
drop function if exists public.mk_debug_auth_triggers();
drop function if exists public.mk_debug_objects();
drop table if exists public.mk_signup_diagnostics;
