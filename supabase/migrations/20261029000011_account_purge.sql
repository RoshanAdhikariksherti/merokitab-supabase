-- ─────────────────────────────────────────────────────────────
-- 20261029000011 account purge
--
-- POST /api/privacy/delete used to run one big anonymisation transaction before
-- dropping the account. Almost every row cascades from public.users, but orders
-- deliberately have no FK to users (commerce records must outlive an account), and
-- reviews point at the reviewed user. Those two are handled here so the `account`
-- Edge Function can delete the auth user without leaving PII behind.
-- ─────────────────────────────────────────────────────────────

create or replace function public.mk_purge_account(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_orders integer := 0;
  v_reviews_unlinked integer := 0;
  v_reviews_deleted integer := 0;
  v_signups integer := 0;
begin
  if not public.mk_is_service_role() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'User id is required';
  end if;

  select email into v_email from public.users where id = p_user_id;

  update public.orders
    set delivery_address = '[REDACTED]',
        buyer_latitude = null,
        buyer_longitude = null,
        payment_reference = '[REDACTED]',
        payment_provider_data = '{}',
        updated_at = now()
    where buyer_id = p_user_id or seller_id = p_user_id;
  get diagnostics v_orders = row_count;

  update public.reviews
    set reviewed_user_id = null
    where reviewed_user_id = p_user_id;
  get diagnostics v_reviews_unlinked = row_count;

  delete from public.reviews where reviewer_id = p_user_id;
  get diagnostics v_reviews_deleted = row_count;

  update public.books
    set pickup_location = '',
        location_name = '[REDACTED]',
        latitude = null,
        longitude = null,
        updated_at = now()
    where seller_id = p_user_id;

  delete from public.pending_signups where email = v_email;
  get diagnostics v_signups = row_count;

  return jsonb_build_object(
    'ordersRedacted', v_orders,
    'reviewsUnlinked', v_reviews_unlinked,
    'reviewsDeleted', v_reviews_deleted,
    'pendingSignupsRemoved', v_signups
  );
end;
$$;

revoke all on function public.mk_purge_account(uuid) from public, anon, authenticated;
grant execute on function public.mk_purge_account(uuid) to service_role;

notify pgrst, 'reload schema';
