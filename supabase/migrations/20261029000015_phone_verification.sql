alter table public.users
  add column if not exists phone_verified_at timestamptz;

alter table public.users alter column phone_verified_at drop not null;

alter table public.two_factor_codes
  add column if not exists phone text,
  add column if not exists attempts integer not null default 0;

create index if not exists idx_two_factor_codes_phone_verification
  on public.two_factor_codes (user_id, purpose, phone, created_at desc)
  where used_at is null;

create or replace function public.mk_guard_users_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role()
     or public.mk_trusted_rpc() in (
       'mk_update_avatar', 'mk_submit_review', 'mk_update_review', 'mk_delete_review',
       'mk_place_order', 'mk_mark_payment_completed', 'mk_mark_payment_failed',
       'mk_withdraw_wallet'
     )
  then
    return new;
  end if;

  new.id                  := old.id;
  new.user_id             := old.user_id;
  new.email               := old.email;
  new.password            := old.password;
  new.auth_provider       := old.auth_provider;
  new.email_verified      := old.email_verified;
  new.email_verified_at   := old.email_verified_at;
  new.role                := old.role;
  new.is_admin            := old.is_admin;
  new.is_verified         := old.is_verified;
  new.phone_verified_at   := case when new.phone is distinct from old.phone then null else old.phone_verified_at end;
  new.seller_level        := old.seller_level;
  new.rating              := old.rating;
  new.review_count        := old.review_count;
  new.total_sold          := old.total_sold;
  new.total_bought        := old.total_bought;
  new.total_earned        := old.total_earned;
  new.total_spent         := old.total_spent;
  new.wallet_balance      := old.wallet_balance;
  new.wallet_pending      := old.wallet_pending;
  new.token_version       := old.token_version;
  new.created_at          := old.created_at;

  return new;
end;
$$;

create or replace function public.mk_whatsapp_otp_issue(
  p_user_id uuid,
  p_phone text,
  p_code_hash text,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_recent timestamptz;
begin
  if not public.mk_is_service_role()
     or not exists (select 1 from public.users where id = p_user_id)
     or p_phone is null
     or p_phone !~ '^[+][1-9][0-9]{7,14}$'
     or p_code_hash is null
     or p_code_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at is null
     or p_expires_at <= now()
     or p_expires_at > now() + interval '11 minutes'
  then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select created_at into v_recent
  from public.two_factor_codes
  where user_id = p_user_id and purpose = 'whatsapp_verification'
  order by created_at desc
  limit 1;

  if v_recent is not null and v_recent > now() - interval '60 seconds' then
    return false;
  end if;

  update public.two_factor_codes
  set used_at = now()
  where user_id = p_user_id and purpose = 'whatsapp_verification' and used_at is null;

  insert into public.two_factor_codes (user_id, code_hash, purpose, expires_at, phone, attempts)
  values (p_user_id, p_code_hash, 'whatsapp_verification', p_expires_at, p_phone, 0);
  return true;
end;
$$;

create or replace function public.mk_whatsapp_otp_cancel(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.mk_is_service_role()
     or not exists (select 1 from public.users where id = p_user_id)
  then
    return false;
  end if;
  update public.two_factor_codes
  set used_at = now()
  where user_id = p_user_id and purpose = 'whatsapp_verification' and used_at is null;
  return true;
end;
$$;

create or replace function public.mk_whatsapp_otp_verify(
  p_user_id uuid,
  p_phone text,
  p_code_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code public.two_factor_codes%rowtype;
begin
  if not public.mk_is_service_role()
     or not exists (select 1 from public.users where id = p_user_id)
     or p_phone is null
     or p_phone !~ '^[+][1-9][0-9]{7,14}$'
     or p_code_hash is null
     or p_code_hash !~ '^[0-9a-f]{64}$'
  then
    return false;
  end if;

  select * into v_code
  from public.two_factor_codes
  where user_id = p_user_id and purpose = 'whatsapp_verification'
    and phone = p_phone and used_at is null
  order by created_at desc
  limit 1
  for update;

  if not found or v_code.expires_at <= now() or v_code.attempts >= 5 then
    return false;
  end if;

  if v_code.code_hash <> p_code_hash then
    update public.two_factor_codes
    set attempts = attempts + 1,
        used_at = case when attempts + 1 >= 5 then now() else used_at end
    where id = v_code.id;
    return false;
  end if;

  update public.two_factor_codes set used_at = now() where id = v_code.id;
  update public.users
  set phone = p_phone, phone_verified_at = now(), updated_at = now()
  where id = p_user_id;
  return found;
end;
$$;

revoke all on function public.mk_whatsapp_otp_issue(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.mk_whatsapp_otp_cancel(uuid) from public, anon, authenticated;
revoke all on function public.mk_whatsapp_otp_verify(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mk_whatsapp_otp_issue(uuid, text, text, timestamptz) to service_role;
grant execute on function public.mk_whatsapp_otp_cancel(uuid) to service_role;
grant execute on function public.mk_whatsapp_otp_verify(uuid, text, text) to service_role;

notify pgrst, 'reload schema';
