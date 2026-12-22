-- ─────────────────────────────────────────────
-- mk_place_order_for_seller — per-seller checkout that PRESERVES other sellers' cart rows
--
-- Motivation: mk_place_order intentionally rejects a multi-seller cart and, on success,
-- deletes the buyer's ENTIRE cart. That forces the cart screen to drop a shopper's other
-- sellers' items just to order from one of them. This function is the additive fix: it
-- places an order for exactly ONE seller's cart rows and leaves every other seller's rows
-- untouched, so a multi-seller cart can be checked out seller-by-seller without data loss.
--
-- It mirrors the hardened mk_place_order (see 20261029000016_security_hardening.sql) —
-- same commission rate, order-number format, pending-order cap, unpaid-order expiry,
-- book reservation semantics (function body = one transaction) and push/notification side
-- effects — differing only in that every cart/books read is scoped to p_seller_id and the
-- final cart delete is limited to that seller's rows.
--
-- DRAFT: not applied. Apply with `supabase db push` only after explicit go-ahead, then wire
-- the client (lib/supabase-data.ts wrapper + AppContext.placeOrderForSeller + cart.tsx
-- "Checkout this seller") to call it instead of the destructive remove-others workaround.
-- ─────────────────────────────────────────────
create or replace function public.mk_place_order_for_seller(
  p_payment_method text,
  p_seller_id uuid,
  p_delivery_address text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
  v_method text;
  v_seller uuid := p_seller_id;
  v_cart_rows integer;
  v_unavailable integer;
  v_pending integer;
  v_subtotal numeric := 0;
  v_commission numeric := 0;
  v_total numeric := 0;
  v_order_id uuid := gen_random_uuid();
  v_order_number text;
  v_reference text := '';
  v_item record;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_method := lower(btrim(coalesce(p_payment_method, '')));
  if v_method not in ('esewa', 'khalti') then
    raise exception 'Unsupported payment method';
  end if;

  if v_seller is null then
    raise exception 'A seller id is required';
  end if;

  select * into v_user from public.users where id = v_uid;
  if not found then
    raise exception 'User not found';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_place_order_for_seller', true);

  if not exists (select 1 from public.cart c where c.user_id = v_uid) then
    raise exception 'Cart is empty';
  end if;

  -- Only the targeted seller's rows matter here. Fail early if this seller has nothing in the cart.
  select count(*) into v_cart_rows
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid and b.seller_id = v_seller;

  if coalesce(v_cart_rows, 0) = 0 then
    raise exception 'No items from this seller are in your cart';
  end if;

  -- Release whatever this buyer left unpaid before taking new reservations (same guard as mk_place_order).
  perform public.mk_expire_pending_orders(60, v_uid);

  select count(*) into v_pending
  from public.orders o
  where o.buyer_id = v_uid
    and o.payment_status = 'pending'
    and coalesce(o.delivery_status, 'pending') <> 'cancelled';

  if coalesce(v_pending, 0) >= 3 then
    raise exception 'You already have 3 unpaid orders. Complete or cancel one before checking out again.';
  end if;

  -- Availability is checked only across this seller's rows; other sellers' items are irrelevant here.
  select count(*) filter (where b.status <> 'active')
    into v_unavailable
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid and b.seller_id = v_seller;

  if coalesce(v_unavailable, 0) > 0 then
    raise exception 'One or more books from this seller are no longer available';
  end if;

  -- Subtotal over this seller's cart rows only.
  select coalesce(sum(
    case when b.is_softcopy = 1 and b.price <= 1 then 0 else b.price end
    * greatest(1, c.quantity)
  ), 0)
    into v_subtotal
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid and b.seller_id = v_seller;

  v_commission := round(v_subtotal * public.mk_commission_rate());
  v_total := v_subtotal + v_commission;
  v_order_number := ((extract(epoch from clock_timestamp()) * 1000)::bigint)::text
    || '-' || (floor(random() * 10000)::int)::text || '-1';
  if v_method = 'esewa' then
    v_reference := v_order_id::text;
  end if;

  insert into public.orders (
    id, order_number, buyer_id, seller_id, total_amount, commission, payment_method,
    payment_status, payment_reference, payment_provider_data, delivery_address,
    buyer_latitude, buyer_longitude
  )
  values (
    v_order_id, v_order_number, v_uid, v_seller, v_total, v_commission, v_method,
    'pending', v_reference,
    jsonb_build_object('initiatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text,
    coalesce(nullif(btrim(p_delivery_address), ''), v_user.address, ''),
    v_user.latitude, v_user.longitude
  );

  -- Reserve + snapshot only this seller's cart rows into the order.
  for v_item in
    select c.book_id, c.quantity, b.price, b.title
    from public.cart c
    join public.books b on b.id = c.book_id
    where c.user_id = v_uid and b.seller_id = v_seller
  loop
    insert into public.order_items (order_id, book_id, price, quantity)
    values (v_order_id, v_item.book_id, v_item.price, greatest(1, coalesce(v_item.quantity, 1)));

    update public.books
    set status = 'reserved', updated_at = now()
    where id = v_item.book_id and status = 'active';

    if not found then
      raise exception 'Book "%" is no longer available', v_item.title;
    end if;
  end loop;

  insert into public.notifications (user_id, icon, title, message, type, reference_id)
  values (v_uid, E'\u23F3', 'Payment Pending',
          'Complete payment for order #' || v_order_number || ' to confirm.',
          'payment', v_order_id::text);

  -- KEY DIFFERENCE: delete only this seller's cart rows. Every other seller's rows stay in the cart.
  delete from public.cart c
  using public.books b
  where c.user_id = v_uid
    and c.book_id = b.id
    and b.seller_id = v_seller;

  perform public.mk_queue_push('order_placed', jsonb_build_object('orderId', v_order_id));

  return jsonb_build_object(
    'orders', jsonb_build_array(jsonb_build_object(
      'id', v_order_id,
      'orderNumber', v_order_number,
      'paymentReference', v_reference
    )),
    'sellerId', v_seller,
    'total', v_total,
    'paymentRequired', true,
    'message', 'Order created for this seller. Complete payment to confirm.'
  );
end;
$$;

revoke all on function public.mk_place_order_for_seller(text, uuid, text) from public, anon;
grant execute on function public.mk_place_order_for_seller(text, uuid, text) to authenticated;
