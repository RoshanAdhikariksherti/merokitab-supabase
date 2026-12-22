-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000009_commerce_rpc.sql
--
-- Commerce data plane: cart, checkout, orders, coupons, reviews, wallet, the payment
-- state machine, softcopy download authorisation and the push payloads that
-- server/routes/orders.ts, reviews.ts, wallet.ts, payments.ts and
-- server/services/payments.ts used to own.
--
-- Why these are functions and not PostgREST calls:
--   * checkout is a multi-row transaction with a reservation race (a book that stopped
--     being 'active' between browse and buy must fail the whole order);
--   * rating, wallet, seller counters, order totals and every payment_* column are
--     guarded columns (migration 5) so a client cannot forge them;
--   * money-moving transitions must be idempotent - eSewa and Khalti retry.
--
-- The payment provider calls themselves (HMAC signatures, status lookups, webhook
-- verification) live in the `payments` Edge Function: their secrets are service-side.
-- That function is the only caller of the *_payment_* RPCs below, which refuse any
-- token that is not the service role.
--
-- Dev-only AUTO_CONFIRM_PAYMENTS_IN_DEV is deliberately not ported: a client-reachable
-- path that marks an order paid without a provider confirmation is not something the
-- app bundle may ever offer.
--
-- Every statement is re-runnable. No rows are modified.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- 1. Identifier resolution (resolveUserId, server/routes/helpers.ts:989)
-- ─────────────────────────────────────────────
create or replace function public.mk_resolve_user_id(p_identifier text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id
  from public.users u
  where btrim(coalesce(p_identifier, '')) <> ''
    and (u.id::text = btrim(p_identifier)
         or u.user_id = btrim(p_identifier)
         or u.phone = btrim(p_identifier))
  order by u.created_at
  limit 1;
$$;

-- ─────────────────────────────────────────────
-- 2. Cart (GET/POST/PUT/DELETE /api/cart)
--
-- The cart rows themselves are RLS-owned by the buyer, but the totals need the
-- commission rate, which is server configuration the app must not read.
-- ─────────────────────────────────────────────
create or replace function public.mk_cart_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_items jsonb := '[]'::jsonb;
  v_subtotal numeric := 0;
  v_commission numeric := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'user_id', c.user_id,
      'book_id', c.book_id,
      'quantity', c.quantity,
      'created_at', to_jsonb(c.created_at),
      'title', b.title,
      'author', b.author,
      'price', b.price,
      'original_price', b.original_price,
      'condition', b.condition,
      'image_url', b.image_url,
      'is_softcopy', b.is_softcopy,
      'seller_id', b.seller_id,
      'status', b.status,
      'seller_name', u.name
    ) order by c.created_at
  ), '[]'::jsonb)
    into v_items
  from public.cart c
  join public.books b on b.id = c.book_id
  join public.users u on u.id = b.seller_id
  where c.user_id = v_uid;

  -- A free softcopy (price 1 = "Free") contributes nothing, as in the Express route.
  select coalesce(sum(
    case when b.is_softcopy = 1 and b.price <= 1 then 0 else b.price end
    * greatest(1, c.quantity)
  ), 0)
    into v_subtotal
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid;

  v_commission := round(v_subtotal * public.mk_commission_rate());

  return jsonb_build_object(
    'items', v_items,
    'subtotal', v_subtotal,
    'commission', v_commission,
    'total', v_subtotal + v_commission
  );
end;
$$;

create or replace function public.mk_add_to_cart(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_book from public.books where id = p_book_id and status = 'active';
  if not found then
    raise exception 'Book not available';
  end if;
  if v_book.seller_id = v_uid then
    raise exception 'You cannot add your own listing to cart';
  end if;
  if exists (select 1 from public.cart c where c.user_id = v_uid and c.book_id = p_book_id) then
    raise exception 'Already in cart';
  end if;

  insert into public.cart (user_id, book_id) values (v_uid, p_book_id);
  return jsonb_build_object('message', 'Added to cart');
end;
$$;

create or replace function public.mk_set_cart_quantity(p_book_id uuid, p_quantity integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  update public.cart
  set quantity = least(10, greatest(1, coalesce(floor(p_quantity)::int, 1)))
  where user_id = auth.uid() and book_id = p_book_id;

  return jsonb_build_object('message', 'Quantity updated');
end;
$$;

create or replace function public.mk_remove_from_cart(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.cart where user_id = auth.uid() and book_id = p_book_id;
  return jsonb_build_object('message', 'Removed from cart');
end;
$$;

create or replace function public.mk_clear_cart()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.cart where user_id = auth.uid();
  return jsonb_build_object('message', 'Cart cleared');
end;
$$;

-- ─────────────────────────────────────────────
-- 3. Checkout (POST /api/orders)
--
-- A function body is one transaction, so the reservation either holds for every line
-- or the order does not exist - the same guarantee db.transaction() gave.
-- ─────────────────────────────────────────────
create or replace function public.mk_place_order(
  p_payment_method text,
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
  v_seller uuid;
  v_unavailable integer;
  v_seller_count integer;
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

  select * into v_user from public.users where id = v_uid;
  if not found then
    raise exception 'User not found';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_place_order', true);

  if not exists (select 1 from public.cart c where c.user_id = v_uid) then
    raise exception 'Cart is empty';
  end if;

  select count(*) filter (where b.status <> 'active')
    into v_unavailable
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid;

  if coalesce(v_unavailable, 0) > 0 then
    raise exception 'One or more books are no longer available';
  end if;

  select count(distinct b.seller_id) into v_seller_count
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid;

  if coalesce(v_seller_count, 0) > 1 then
    raise exception 'Checkout currently supports one seller at a time. Please place separate orders per seller.';
  end if;

  -- max(uuid) is not a Postgres aggregate; the cart is already known to be
  -- single-seller here, so any row yields the seller.
  select b.seller_id into v_seller
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid
  limit 1;

  select coalesce(sum(
    case when b.is_softcopy = 1 and b.price <= 1 then 0 else b.price end
    * greatest(1, c.quantity)
  ), 0)
    into v_subtotal
  from public.cart c
  join public.books b on b.id = c.book_id
  where c.user_id = v_uid;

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

  for v_item in
    select c.book_id, c.quantity, b.price, b.title
    from public.cart c
    join public.books b on b.id = c.book_id
    where c.user_id = v_uid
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

  delete from public.cart where user_id = v_uid;

  perform public.mk_queue_push('order_placed', jsonb_build_object('orderId', v_order_id));

  return jsonb_build_object(
    'orders', jsonb_build_array(jsonb_build_object(
      'id', v_order_id,
      'orderNumber', v_order_number,
      'paymentReference', v_reference
    )),
    'total', v_total,
    'paymentRequired', true,
    'message', 'Order created. Complete payment to confirm.'
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 4. Order reads and cancellation
-- ─────────────────────────────────────────────
create or replace function public.mk_my_orders(p_type text default 'bought', p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_sold boolean;
  v_orders jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_sold := p_type = 'sold';

  select coalesce(jsonb_agg(
    to_jsonb(o) || jsonb_build_object(
      case when v_sold then 'buyer_name' else 'seller_name' end,
      (select u.name from public.users u
        where u.id = case when v_sold then o.buyer_id else o.seller_id end),
      'items', coalesce((
        select jsonb_agg(to_jsonb(oi) || jsonb_build_object(
          'title', b.title,
          'author', b.author,
          'image_url', b.image_url,
          'condition', b.condition
        ) order by oi.created_at)
        from public.order_items oi
        join public.books b on b.id = oi.book_id
        where oi.order_id = o.id
      ), '[]'::jsonb)
    ) order by o.created_at desc
  ), '[]'::jsonb)
    into v_orders
  from public.orders o
  where (v_sold and o.seller_id = v_uid or not v_sold and o.buyer_id = v_uid)
    and (p_status is null or p_status = 'all' or o.delivery_status = p_status);

  return jsonb_build_object('orders', v_orders);
end;
$$;

create or replace function public.mk_order_detail(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found';
  end if;
  -- orders_select_party, restated: a definer function would otherwise read any order.
  if v_order.buyer_id <> v_uid and v_order.seller_id <> v_uid and not public.mk_is_admin() then
    raise exception 'Order not found' using errcode = '42501';
  end if;

  return to_jsonb(v_order) || jsonb_build_object(
    'buyer_name', (select u.name from public.users u where u.id = v_order.buyer_id),
    'seller_name', (select u.name from public.users u where u.id = v_order.seller_id),
    'items', coalesce((
      select jsonb_agg(to_jsonb(oi) || jsonb_build_object(
        'title', b.title, 'author', b.author, 'image_url', b.image_url
      ) order by oi.created_at)
      from public.order_items oi
      join public.books b on b.id = oi.book_id
      where oi.order_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.mk_cancel_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_cancel_order', true);

  update public.orders
  set delivery_status = 'cancelled', updated_at = now()
  where id = p_order_id and buyer_id = v_uid and delivery_status = 'pending';

  if not found then
    raise exception 'Order not found or cannot be cancelled';
  end if;

  -- A cancelled order releases its reservations; anything already sold stays sold.
  update public.books
  set status = 'active', updated_at = now()
  where id in (select oi.book_id from public.order_items oi where oi.order_id = p_order_id)
    and status = 'reserved';

  return jsonb_build_object('message', 'Order cancelled successfully');
end;
$$;

-- ─────────────────────────────────────────────
-- 5. Coupons (POST /api/coupons/validate)
-- ─────────────────────────────────────────────
create or replace function public.mk_validate_coupon(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_coupon public.coupons;
begin
  if btrim(coalesce(p_code, '')) = '' then
    raise exception 'Code is required';
  end if;

  select * into v_coupon
  from public.coupons
  where code = upper(btrim(p_code)) and status = 'active';

  if not found then
    raise exception 'Invalid promo code';
  end if;
  if v_coupon.max_uses > 0 and v_coupon.uses_count >= v_coupon.max_uses then
    raise exception 'Promo code limit reached';
  end if;
  if v_coupon.expires_at is not null and v_coupon.expires_at < now() then
    raise exception 'Promo code has expired';
  end if;

  return to_jsonb(v_coupon);
end;
$$;

-- ─────────────────────────────────────────────
-- 6. Reviews (POST/PUT/DELETE /api/reviews, GET /api/reviews/:userId)
--
-- rating and review_count are guarded columns, so the aggregate refresh runs here and
-- the app cannot vote for itself by writing users directly.
-- ─────────────────────────────────────────────
create or replace function public.mk_refresh_seller_rating(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rating numeric;
  v_count integer;
begin
  select coalesce(round(avg(r.rating)::numeric, 1), 0), count(*)::int
    into v_rating, v_count
  from public.reviews r
  where r.reviewed_user_id = p_user_id;

  update public.users
  set rating = v_rating, review_count = v_count
  where id = p_user_id;
end;
$$;

create or replace function public.mk_submit_review(
  p_user_id text,
  p_rating numeric,
  p_comment text default '',
  p_book_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
  v_rating integer;
  v_existing uuid;
  v_created boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5 stars';
  end if;
  v_rating := floor(p_rating)::int;

  if btrim(coalesce(p_user_id, '')) = v_uid::text then
    raise exception 'You cannot review yourself.';
  end if;

  v_target := public.mk_resolve_user_id(p_user_id);
  if v_target is null then
    raise exception 'User not found';
  end if;
  if v_target = v_uid then
    raise exception 'You cannot review yourself.';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_submit_review', true);

  select id into v_existing
  from public.reviews
  where reviewer_id = v_uid and reviewed_user_id = v_target
  limit 1;

  if v_existing is not null then
    update public.reviews
    set rating = v_rating,
        comment = left(coalesce(p_comment, ''), 2000),
        book_id = coalesce(p_book_id, book_id)
    where id = v_existing and reviewer_id = v_uid;
  else
    insert into public.reviews (reviewer_id, reviewed_user_id, book_id, rating, comment)
    values (v_uid, v_target, p_book_id, v_rating, left(coalesce(p_comment, ''), 2000));
    v_created := true;
  end if;

  perform public.mk_refresh_seller_rating(v_target);

  return jsonb_build_object(
    'message', case when v_created then 'Review posted!' else 'Review updated!' end,
    'created', v_created
  );
end;
$$;

create or replace function public.mk_update_review(
  p_review_id uuid,
  p_rating numeric,
  p_comment text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5 stars';
  end if;

  select reviewed_user_id into v_target
  from public.reviews
  where id = p_review_id and reviewer_id = v_uid;

  if not found then
    raise exception 'Review not found';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_update_review', true);

  update public.reviews
  set rating = floor(p_rating)::int,
      comment = left(coalesce(p_comment, ''), 2000)
  where id = p_review_id and reviewer_id = v_uid;

  perform public.mk_refresh_seller_rating(v_target);
  return jsonb_build_object('message', 'Review updated!');
end;
$$;

create or replace function public.mk_delete_review(p_review_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select reviewed_user_id into v_target
  from public.reviews
  where id = p_review_id and reviewer_id = v_uid;

  if not found then
    raise exception 'Review not found';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_delete_review', true);

  delete from public.reviews where id = p_review_id and reviewer_id = v_uid;
  perform public.mk_refresh_seller_rating(v_target);
  return jsonb_build_object('message', 'Review removed');
end;
$$;

create or replace function public.mk_reviews_for_user(p_user_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_target uuid;
  v_reviews jsonb := '[]'::jsonb;
begin
  v_target := public.mk_resolve_user_id(p_user_id);
  if v_target is null then
    return jsonb_build_object('reviews', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'reviewer_id', r.reviewer_id,
    'reviewed_user_id', r.reviewed_user_id,
    'book_id', r.book_id,
    'rating', r.rating,
    'comment', r.comment,
    'created_at', to_jsonb(r.created_at),
    'reviewer_name', u.name,
    'reviewer_avatar', u.avatar_url
  ) order by r.created_at desc), '[]'::jsonb)
    into v_reviews
  from public.reviews r
  join public.users u on u.id = r.reviewer_id
  where r.reviewed_user_id = v_target;

  return jsonb_build_object('reviews', v_reviews);
end;
$$;

-- ─────────────────────────────────────────────
-- 7. Wallet (GET /api/wallet, POST /api/wallet/withdraw)
-- ─────────────────────────────────────────────
create or replace function public.mk_wallet_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_user from public.users where id = v_uid;
  if not found then
    raise exception 'User not found';
  end if;

  return jsonb_build_object(
    'wallet_balance', v_user.wallet_balance,
    'wallet_pending', v_user.wallet_pending,
    'total_earned', v_user.total_earned,
    'total_spent', v_user.total_spent,
    'transactions', coalesce((
      select jsonb_agg(to_jsonb(x.t) order by x.seq)
      from (
        select t, row_number() over (order by t.created_at desc) as seq
        from public.transactions t
        where t.user_id = v_uid
      ) x
      where x.seq <= 20
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.mk_withdraw_wallet(p_amount numeric, p_method text default 'esewa')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_amount numeric;
  v_method text;
  v_balance numeric;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_amount is null then
    raise exception 'Invalid withdrawal amount.';
  end if;

  v_amount := round(p_amount * 100) / 100;
  if v_amount < 100 then
    raise exception 'Minimum withdrawal is Rs. 100.';
  end if;

  v_method := lower(btrim(coalesce(p_method, 'esewa')));
  if v_method not in ('esewa', 'khalti', 'bank') then
    raise exception 'Unsupported withdrawal method. Allowed: esewa, khalti, bank.';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_withdraw_wallet', true);

  -- The balance predicate is the lock: two concurrent withdrawals cannot both debit.
  update public.users
  set wallet_balance = wallet_balance - v_amount
  where id = v_uid and wallet_balance >= v_amount
  returning wallet_balance into v_balance;

  if v_balance is null then
    raise exception 'Insufficient balance';
  end if;

  insert into public.transactions (user_id, type, amount, description, status)
  values (v_uid, 'debit', v_amount, 'Withdrawal to ' || v_method, 'completed');

  return jsonb_build_object(
    'message', 'Rs. ' || trim_scale(v_amount)::text || ' withdrawal to ' || v_method || ' initiated!',
    'balance', v_balance
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 8. Payment state machine (markOrderPaymentCompleted / markOrderPaymentFailed)
--
-- Service role only: the `payments` Edge Function is the sole caller because it is the
-- only place that has seen a provider response. Both are idempotent on
-- payment_status = 'completed', which is what makes provider retries harmless.
-- ─────────────────────────────────────────────
create or replace function public.mk_json_object(p_raw text)
returns jsonb
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  return coalesce(p_raw, '')::jsonb;
exception
  when others then
    -- parseJsonSafe(): unreadable payloads become {} instead of failing the request.
    return '{}'::jsonb;
end;
$$;

create or replace function public.mk_provider_data(p_raw text)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when jsonb_typeof(public.mk_json_object(p_raw)) = 'object' then public.mk_json_object(p_raw)
    else '{}'::jsonb
  end;
$$;

create or replace function public.mk_mark_payment_completed(
  p_order_id uuid,
  p_provider text,
  p_reference text default '',
  p_payload jsonb default '{}'::jsonb,
  p_event_type text default 'verification'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_titles text := '';
  v_sold integer := 0;
  v_earnings numeric;
  v_already boolean := false;
  v_buyer_bought integer;
begin
  if not public.mk_is_service_role() then
    raise exception 'Payment completion requires the service role' using errcode = '42501';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_mark_payment_completed', true);

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.payment_status = 'completed' then
    v_already := true;
  else
    select coalesce(string_agg(b.title, ', '), ''),
           coalesce(sum(greatest(1, coalesce(oi.quantity, 1))), 0)::int
      into v_titles, v_sold
    from public.order_items oi
    join public.books b on b.id = oi.book_id
    where oi.order_id = p_order_id;

    v_earnings := v_order.total_amount - v_order.commission;

    update public.orders
    set payment_status = 'completed',
        delivery_status = case when delivery_status = 'pending' then 'confirmed' else delivery_status end,
        payment_verified_at = now(),
        payment_failed_reason = '',
        payment_reference = coalesce(nullif(btrim(p_reference), ''), payment_reference),
        payment_provider_data = (public.mk_provider_data(payment_provider_data)
          || jsonb_build_object('lastSuccess', coalesce(p_payload, '{}'::jsonb)))::text,
        updated_at = now()
    where id = p_order_id
    returning * into v_order;

    update public.books
    set status = 'sold', updated_at = now()
    where id in (select oi.book_id from public.order_items oi where oi.order_id = p_order_id);

    update public.users
    set wallet_pending = wallet_pending + v_earnings,
        total_earned = total_earned + v_earnings,
        total_sold = total_sold + v_sold
    where id = v_order.seller_id;

    update public.users
    set total_spent = total_spent + v_order.total_amount,
        total_bought = total_bought + v_sold
    where id = v_order.buyer_id;

    if not exists (
      select 1 from public.transactions t
      where t.user_id = v_order.buyer_id and t.type = 'debit' and t.reference_id = p_order_id::text
    ) then
      insert into public.transactions (user_id, type, amount, description, reference_id, status)
      values (v_order.buyer_id, 'debit', v_order.total_amount, 'Bought: ' || v_titles, p_order_id::text, 'completed');
    end if;

    if not exists (
      select 1 from public.transactions t
      where t.user_id = v_order.seller_id and t.type = 'credit' and t.reference_id = p_order_id::text
    ) then
      insert into public.transactions (user_id, type, amount, description, reference_id, status)
      values (v_order.seller_id, 'credit', v_earnings, 'Sold: ' || v_titles, p_order_id::text, 'completed');
    end if;

    if not exists (
      select 1 from public.notifications n
      where n.user_id = v_order.seller_id and n.type = 'payment' and n.reference_id = p_order_id::text
    ) then
      insert into public.notifications (user_id, icon, title, message, type, reference_id)
      values (v_order.seller_id, E'\U0001F4B0', 'Payment Received',
              'Payment completed for order #' || v_order.order_number || '.', 'payment', p_order_id::text);
    end if;

    if not exists (
      select 1 from public.notifications n
      where n.user_id = v_order.buyer_id and n.type = 'order' and n.reference_id = p_order_id::text
    ) then
      insert into public.notifications (user_id, icon, title, message, type, reference_id)
      values (v_order.buyer_id, E'\u2705', 'Order Confirmed',
              'Your order #' || v_order.order_number || ' is confirmed.', 'order', p_order_id::text);
    end if;

    select total_bought into v_buyer_bought from public.users where id = v_order.buyer_id;
    if v_buyer_bought = 1 then
      insert into public.badges (user_id, badge_name, badge_icon)
      values (v_order.buyer_id, 'First Purchase', E'\U0001F6CD\FE0F')
      on conflict do nothing;
    end if;

    insert into public.payment_events (order_id, provider, event_type, status, payload, created_at, processed_at)
    values (p_order_id, p_provider, coalesce(nullif(p_event_type, ''), 'verification'), 'completed',
            coalesce(p_payload, '{}'::jsonb)::text, now(), now());
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'alreadyProcessed', v_already,
    'buyerId', v_order.buyer_id,
    'sellerId', v_order.seller_id
  );
end;
$$;

create or replace function public.mk_mark_payment_failed(
  p_order_id uuid,
  p_provider text,
  p_reason text default 'Payment failed',
  p_payload jsonb default '{}'::jsonb,
  p_event_type text default 'verification'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_already boolean := false;
begin
  if not public.mk_is_service_role() then
    raise exception 'Payment failure marking requires the service role' using errcode = '42501';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_mark_payment_failed', true);

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.payment_status = 'completed' then
    v_already := true;
  else
    update public.orders
    set payment_status = 'failed',
        payment_failed_reason = left(coalesce(p_reason, 'Payment failed'), 255),
        payment_provider_data = (public.mk_provider_data(payment_provider_data)
          || jsonb_build_object('lastFailure', coalesce(p_payload, '{}'::jsonb)))::text,
        updated_at = now()
    where id = p_order_id
    returning * into v_order;

    update public.books
    set status = 'active', updated_at = now()
    where id in (select oi.book_id from public.order_items oi where oi.order_id = p_order_id)
      and status = 'reserved';

    if not exists (
      select 1 from public.notifications n
      where n.user_id = v_order.buyer_id and n.type = 'payment' and n.reference_id = p_order_id::text
    ) then
      insert into public.notifications (user_id, icon, title, message, type, reference_id)
      values (v_order.buyer_id, E'\u274C', 'Payment Failed',
              'Payment failed for order #' || v_order.order_number || '.', 'payment', p_order_id::text);
    end if;

    insert into public.payment_events (order_id, provider, event_type, status, payload, created_at, processed_at)
    values (p_order_id, p_provider, coalesce(nullif(p_event_type, ''), 'verification'), 'failed',
            coalesce(p_payload, '{}'::jsonb)::text, now(), now());
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'alreadyProcessed', v_already,
    'buyerId', v_order.buyer_id,
    'sellerId', v_order.seller_id
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 9. Payment history (GET /api/orders/:id/payment-events, /api/payments/audit)
-- ─────────────────────────────────────────────
create or replace function public.mk_payment_event_summary(p_events jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'total', jsonb_array_length(p_events),
    'completed', (select count(*) from jsonb_array_elements(p_events) e where e->>'status' = 'completed')::int,
    'failed', (select count(*) from jsonb_array_elements(p_events) e where e->>'status' = 'failed')::int,
    'pending', (select count(*) from jsonb_array_elements(p_events) e where e->>'status' = 'pending')::int
  );
$$;

create or replace function public.mk_payment_event_json(pe public.payment_events)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', pe.id,
    'order_id', pe.order_id,
    'provider', pe.provider,
    'event_type', pe.event_type,
    'status', pe.status,
    'payload', case when jsonb_typeof(public.mk_json_object(pe.payload)) = 'object'
                    then public.mk_json_object(pe.payload)
                    else '{}'::jsonb end,
    'created_at', to_jsonb(pe.created_at),
    'processed_at', to_jsonb(pe.processed_at)
  );
$$;

create or replace function public.mk_payment_events(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders;
  v_events jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found or (v_order.buyer_id <> v_uid and v_order.seller_id <> v_uid and not public.mk_is_admin()) then
    raise exception 'Order not found';
  end if;

  select coalesce(jsonb_agg(
    public.mk_payment_event_json(x.pe) order by x.seq
  ), '[]'::jsonb)
    into v_events
  from (
    select pe, row_number() over (order by pe.created_at desc) as seq
    from public.payment_events pe
    where pe.order_id = p_order_id
  ) x
  where x.seq <= 100;

  return jsonb_build_object(
    'orderId', p_order_id,
    'summary', public.mk_payment_event_summary(v_events),
    'events', v_events
  );
end;
$$;

create or replace function public.mk_payment_audit(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(500, greatest(1, coalesce(p_limit, 100)));
  v_events jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(
    public.mk_payment_event_json(x.pe)
      || jsonb_build_object(
        'order_number', x.order_number,
        'buyer_id', x.buyer_id,
        'seller_id', x.seller_id
      )
    order by x.seq
  ), '[]'::jsonb)
    into v_events
  from (
    select pe, o.order_number, o.buyer_id, o.seller_id,
           row_number() over (order by pe.created_at desc) as seq
    from public.payment_events pe
    join public.orders o on o.id = pe.order_id
    where o.buyer_id = v_uid or o.seller_id = v_uid
  ) x
  where x.seq <= v_limit;

  return jsonb_build_object(
    'summary', public.mk_payment_event_summary(v_events),
    'events', v_events
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 10. Softcopy download authorisation
--
-- The bucket is private and buyers have no select policy, so authorisation is decided
-- here: a completed order for this exact book, the seller themself, or an admin. The
-- `softcopy-url` Edge Function turns the returned path into a short-lived signed URL.
-- ─────────────────────────────────────────────
create or replace function public.mk_softcopy_grant(p_book_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
  v_allowed boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_book from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;
  if coalesce(v_book.is_softcopy, 0) <> 1 or btrim(coalesce(v_book.pdf_url, '')) = '' then
    raise exception 'This listing has no downloadable copy';
  end if;

  select v_book.seller_id = v_uid
      or public.mk_is_admin()
      or exists (
        select 1
        from public.orders o
        join public.order_items oi on oi.order_id = o.id
        where oi.book_id = p_book_id and o.buyer_id = v_uid and o.payment_status = 'completed'
      )
    into v_allowed;

  if not coalesce(v_allowed, false) then
    raise exception 'Purchase this listing to download the PDF' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'path', v_book.pdf_url,
    'bookId', v_book.id,
    'title', v_book.title,
    'sellerId', v_book.seller_id,
    'expiresIn', 600
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 11. Push payload hydration for the `notify` Edge Function
--
-- The queued job carries only row ids, so a client that could insert its own job could
-- not smuggle a message body into someone else's notification bar: everything is
-- re-read from the database here. Recipients who look online (last_seen_at within the
-- presence window) are skipped, matching the isUserOnline() guard the Socket.IO layer
-- used before calling FCM.
-- ─────────────────────────────────────────────
create or replace function public.mk_push_payload(p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_msg record;
  v_order public.orders;
  v_book_id uuid;
  v_seller_id uuid;
  v_book_title text;
  v_seller_name text;
  v_seller_location text;
  v_lat double precision;
  v_lng double precision;
  v_title text := '';
  v_body text := '';
  v_data jsonb := '{}'::jsonb;
  v_tokens jsonb := '[]'::jsonb;
  v_recipients integer := 0;
  v_text text;
begin
  if not public.mk_is_service_role() then
    raise exception 'Push hydration requires the service role' using errcode = '42501';
  end if;

  if p_kind = 'chat_message' then
    select m.id, m.chat_id, m.message_type, m.content, m.sender_id,
           c.participant1_id, c.participant2_id, su.name as sender_name
      into v_msg
    from public.messages m
    join public.chats c on c.id = m.chat_id
    join public.users su on su.id = m.sender_id
    where m.id = p_id;

    if found then
      v_text := case
        when v_msg.message_type = 'image' then 'Photo'
        else left(coalesce(v_msg.content, ''), 200)
      end;
      select coalesce(jsonb_agg(json_build_object('token', u.push_token, 'userId', u.id)), '[]'::jsonb),
             count(*)
        into v_tokens, v_recipients
      from public.users u
      where u.id in (v_msg.participant1_id, v_msg.participant2_id)
        and u.id <> v_msg.sender_id
        and coalesce(u.notifications_enabled, 0) = 1
        and coalesce(u.push_token, '') <> ''
        and (u.last_seen_at is null or u.last_seen_at < now() - interval '3 minutes');

      v_title := 'New message from ' || coalesce(v_msg.sender_name, 'User');
      v_body := v_text;
      v_data := jsonb_build_object('type', 'chat', 'chatId', v_msg.chat_id);
    end if;

  elsif p_kind = 'order_placed' then
    select * into v_order from public.orders where id = p_id;
    if found then
      select coalesce(jsonb_agg(json_build_object('token', u.push_token, 'userId', u.id)), '[]'::jsonb),
             count(*)
        into v_tokens, v_recipients
      from public.users u
      where u.id = v_order.seller_id
        and coalesce(u.notifications_enabled, 0) = 1
        and coalesce(u.push_token, '') <> ''
        and (u.last_seen_at is null or u.last_seen_at < now() - interval '3 minutes');

      v_title := 'New Order Received! ' || E'\U0001F389';
      v_body := 'Order #' || v_order.order_number || ' — Rs '
        || trim_scale(v_order.total_amount)::text || '. Check your seller dashboard.';
      v_data := jsonb_build_object('type', 'new_order', 'orderId', v_order.id);
    end if;

  elsif p_kind = 'nearby_books' then
    select b.id, b.seller_id, b.title, u.name, u.location_name, b.latitude, b.longitude
      into v_book_id, v_seller_id, v_book_title, v_seller_name, v_seller_location, v_lat, v_lng
    from public.books b
    join public.users u on u.id = b.seller_id
    where b.id = p_id;

    if found and public.mk_has_coordinates(v_lat, v_lng) then
      v_body := coalesce(nullif(v_seller_name, ''), 'A seller') || ' listed "'
        || coalesce(nullif(v_book_title, ''), 'a book') || '" near '
        || coalesce(nullif(v_seller_location, ''), 'you') || '.';

      -- One statement: the rows notified and the tokens pushed are the same 500 people.
      with inserted as (
        insert into public.notifications (user_id, icon, title, message, type, reference_id)
        select t.id, E'\U0001F4D1', 'New Book Near You', v_body, 'promo', p_id::text
        from (
          select u.id
          from public.users u
          where u.id <> v_seller_id
            and coalesce(u.notifications_enabled, 0) = 1
            and public.mk_has_coordinates(u.latitude, u.longitude)
            and public.mk_distance_km(v_lat, v_lng, u.latitude, u.longitude) <= 8
          limit 500
        ) t
        returning user_id
      )
      select coalesce(jsonb_agg(
        json_build_object('token', u.push_token, 'userId', inserted.user_id)
      ), '[]'::jsonb), count(*)::int
        into v_tokens, v_recipients
      from inserted
      join public.users u on u.id = inserted.user_id
      where coalesce(u.push_token, '') <> '';

      v_title := 'New Book Near You';
      v_data := jsonb_build_object('type', 'nearby_book', 'bookId', p_id);
    end if;

  else
    -- payment_status and any future kind: Realtime already delivers these in-app.
    return jsonb_build_object('tokens', '[]'::jsonb, 'skip', true);
  end if;

  return jsonb_build_object(
    'tokens', coalesce(v_tokens, '[]'::jsonb),
    'title', v_title,
    'body', v_body,
    'data', v_data,
    'recipients', coalesce(v_recipients, 0)
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 12. Grants
-- ─────────────────────────────────────────────
grant execute on function public.mk_resolve_user_id(text) to anon, authenticated;
grant execute on function public.mk_json_object(text) to service_role;
grant execute on function public.mk_provider_data(text) to service_role;
grant execute on function public.mk_payment_event_json(public.payment_events) to service_role;

grant execute on function public.mk_cart_snapshot() to authenticated;
grant execute on function public.mk_add_to_cart(uuid) to authenticated;
grant execute on function public.mk_set_cart_quantity(uuid, integer) to authenticated;
grant execute on function public.mk_remove_from_cart(uuid) to authenticated;
grant execute on function public.mk_clear_cart() to authenticated;
grant execute on function public.mk_place_order(text, text) to authenticated;
grant execute on function public.mk_my_orders(text, text) to authenticated;
grant execute on function public.mk_order_detail(uuid) to authenticated;
grant execute on function public.mk_cancel_order(uuid) to authenticated;
grant execute on function public.mk_validate_coupon(text) to authenticated;
grant execute on function public.mk_refresh_seller_rating(uuid) to authenticated;
grant execute on function public.mk_submit_review(text, numeric, text, uuid) to authenticated;
grant execute on function public.mk_update_review(uuid, numeric, text) to authenticated;
grant execute on function public.mk_delete_review(uuid) to authenticated;
grant execute on function public.mk_reviews_for_user(text) to anon, authenticated;
grant execute on function public.mk_wallet_snapshot() to authenticated;
grant execute on function public.mk_withdraw_wallet(numeric, text) to authenticated;
grant execute on function public.mk_payment_events(uuid) to authenticated;
grant execute on function public.mk_payment_audit(integer) to authenticated;
grant execute on function public.mk_softcopy_grant(uuid) to authenticated;

grant execute on function public.mk_mark_payment_completed(uuid, text, text, jsonb, text) to service_role;
grant execute on function public.mk_mark_payment_failed(uuid, text, text, jsonb, text) to service_role;
grant execute on function public.mk_push_payload(text, uuid) to service_role;

-- anon may resolve an id for a public review list, but may not buy, review or withdraw.
revoke all on function public.mk_place_order(text, text) from anon;
revoke all on function public.mk_submit_review(text, numeric, text, uuid) from anon;
revoke all on function public.mk_withdraw_wallet(numeric, text) from anon;
