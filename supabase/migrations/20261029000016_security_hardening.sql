-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000016_security_hardening.sql
--
-- Closes the findings of the full security audit (Sunfire Review run
-- 20261206-122448), each one listed with the issue it fixes. Every statement is
-- re-runnable.
--
--   1. Price tampering: the client INSERT policies on orders / order_items let a
--      buyer write their own amounts and payment state. Orders are created only
--      by mk_place_order (SECURITY DEFINER), so both policies are dropped.
--   2. Reputation manipulation: reviews_own_insert allowed a self-review and a
--      review of any account. It now requires a counterparty order, like the
--      mk_submit_review RPC always did.
--   3. Private phone disclosure: mk_chat_peer_profile released the peer's phone
--      to anyone who could open a chat. The phone is now returned only to a
--      party of a completed order.
--   4. Account enumeration: mk_resolve_user_id matched phone numbers and was
--      granted to anon. The phone branch is removed and anon loses the grant.
--   5. Reservation exhaustion: a pending order reserved its listings forever, so
--      one account could freeze the catalog without paying. Pending orders now
--      expire (releasing their reservations) on a lazy sweep, and a buyer may
--      hold only a few pending orders at once.
--   6. Unthrottled chat forwarding / WhatsApp / paid OCR / password re-entry:
--      one shared server-side rate-limit helper, mk_rate_limit_allow.
--   7. Chat content policy enforced only in the app: a trigger on messages now
--      applies the same link / OTP / spam rule to what actually gets stored.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- 0. Shared rate limiter
--
-- One row per bucket. The edge functions call it with the service role, so no
-- client role gets a grant: a caller must not be able to reset its own bucket.
-- ─────────────────────────────────────────────
create table if not exists public.rate_limits (
  bucket text primary key,
  hits integer not null default 0,
  window_started_at timestamptz not null default now()
);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.mk_rate_limit_allow(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bucket text := left(btrim(coalesce(p_bucket, '')), 200);
  v_hits integer;
begin
  if v_bucket = '' or p_limit is null or p_limit < 1
     or p_window_seconds is null or p_window_seconds < 1
  then
    return false;
  end if;

  insert into public.rate_limits as rl (bucket, hits, window_started_at)
  values (v_bucket, 1, now())
  on conflict (bucket) do update
    set hits = case
                 when rl.window_started_at < now() - make_interval(secs => p_window_seconds) then 1
                 else rl.hits + 1
               end,
        window_started_at = case
                 when rl.window_started_at < now() - make_interval(secs => p_window_seconds) then now()
                 else rl.window_started_at
               end
  returning hits into v_hits;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.mk_rate_limit_allow(text, integer, integer) from public, anon, authenticated;
grant execute on function public.mk_rate_limit_allow(text, integer, integer) to service_role;

-- ─────────────────────────────────────────────
-- 1. Orders are written only by mk_place_order
--
-- The INSERT policies validated nothing but ownership, so a buyer could POST a
-- row with total_amount = 1 (payments signs the stored amount) or with
-- payment_status = 'completed' and payment_verified_at set (a paid order no
-- provider ever confirmed). Nothing in the app inserts these rows directly:
-- lib/supabase-data.ts calls mk_place_order for both.
-- ─────────────────────────────────────────────
drop policy if exists "orders_buyer_insert" on public.orders;
drop policy if exists "order_items_buyer_insert" on public.order_items;

-- ─────────────────────────────────────────────
-- 2. A review needs a counterparty order and cannot be a self-review
--
-- mk_submit_review already refused a self-review; the policy did not, and the
-- rating aggregate is recomputed from every review row by mk_refresh_seller_rating.
-- ─────────────────────────────────────────────
drop policy if exists "reviews_own_insert" on public.reviews;
create policy "reviews_own_insert" on public.reviews
  for insert to authenticated
  with check (
    reviewer_id = auth.uid()
    and reviewed_user_id is not null
    and reviewed_user_id <> auth.uid()
    and exists (
      select 1
      from public.orders o
      where (o.buyer_id = auth.uid() and o.seller_id = reviews.reviewed_user_id)
         or (o.seller_id = auth.uid() and o.buyer_id = reviews.reviewed_user_id)
    )
  );

-- The RPC is SECURITY DEFINER, so the policy above does not constrain it: without the same
-- check here, review bombing simply moves from a table insert to an RPC call.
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

  if not exists (
    select 1
    from public.orders o
    where (o.buyer_id = v_uid and o.seller_id = v_target)
       or (o.seller_id = v_uid and o.buyer_id = v_target)
  ) then
    raise exception 'You can only review someone you have traded with.';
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

revoke all on function public.mk_submit_review(text, numeric, text, uuid) from public, anon;
grant execute on function public.mk_submit_review(text, numeric, text, uuid) to authenticated;

-- ─────────────────────────────────────────────
-- 3. The peer's phone is released only after a completed order
--
-- public.users hides phone from every other row and user_profiles omits it, so
-- this definer function was the only cross-user path to it. mk_create_chat lets
-- any signed-in user open a chat with any seller, so chat membership alone was
-- not a gate.
-- ─────────────────────────────────────────────
create or replace function public.mk_chat_peer_profile(p_chat_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', u.id,
    'user_id', u.user_id,
    'name', u.name,
    'avatar_url', u.avatar_url,
    'phone', case when peer.has_completed_order then u.phone else '' end,
    'rating', u.rating,
    'review_count', u.review_count,
    'seller_level', u.seller_level,
    'is_verified', u.is_verified
  )
  from public.chats c
  join public.users u
    on u.id = case when c.participant1_id = auth.uid() then c.participant2_id else c.participant1_id end
  cross join lateral (
    select exists (
      select 1
      from public.orders o
      where o.payment_status = 'completed'
        and (
          (o.buyer_id = auth.uid() and o.seller_id = u.id)
          or (o.seller_id = auth.uid() and o.buyer_id = u.id)
        )
    ) as has_completed_order
  ) as peer
  where c.id = p_chat_id
    and (c.participant1_id = auth.uid() or c.participant2_id = auth.uid());
$$;

-- ─────────────────────────────────────────────
-- 4. mk_resolve_user_id stops answering "does this phone have an account?"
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
         or u.user_id = btrim(p_identifier))
  order by u.created_at
  limit 1;
$$;

revoke all on function public.mk_resolve_user_id(text) from public, anon;
grant execute on function public.mk_resolve_user_id(text) to authenticated;

-- ─────────────────────────────────────────────
-- 5. Pending orders expire, and a buyer may hold only a few at a time
--
-- mk_place_order reserves every cart book while the order is only 'pending', and
-- nothing released a reservation unless the buyer asked. The sweep below is the
-- missing reaper; mk_place_order runs it for the caller before taking anything
-- new, so a replayed order never piles up reservations.
-- ─────────────────────────────────────────────
create or replace function public.mk_expire_pending_orders(
  p_minutes integer default 60,
  p_buyer uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_minutes integer := greatest(5, coalesce(p_minutes, 60));
  v_order record;
  v_count integer := 0;
begin
  for v_order in
    select o.id
    from public.orders o
    where o.payment_status = 'pending'
      and coalesce(o.delivery_status, 'pending') <> 'cancelled'
      and o.created_at < now() - make_interval(mins => v_minutes)
      and (p_buyer is null or o.buyer_id = p_buyer)
    order by o.created_at
    limit 500
  loop
    update public.orders
    set payment_status = 'failed',
        payment_failed_reason = 'Payment window expired',
        updated_at = now()
    where id = v_order.id
      and payment_status = 'pending';

    if found then
      update public.books
      set status = 'active', updated_at = now()
      where id in (select oi.book_id from public.order_items oi where oi.order_id = v_order.id)
        and status = 'reserved';

      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.mk_expire_pending_orders(integer, uuid) from public, anon, authenticated;
grant execute on function public.mk_expire_pending_orders(integer, uuid) to service_role;

-- The sweep writes payment_status / payment_failed_reason, which the order guard
-- resets for anything but a service or trusted call, so the guard learns its name.
create or replace function public.mk_guard_orders_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role()
     or public.mk_trusted_rpc() in (
       'mk_place_order', 'mk_cancel_order', 'mk_mark_payment_completed', 'mk_mark_payment_failed',
       'mk_expire_pending_orders'
     )
  then
    return new;
  end if;

  new.id                    := old.id;
  new.order_number          := old.order_number;
  new.buyer_id              := old.buyer_id;
  new.seller_id             := old.seller_id;
  new.total_amount          := old.total_amount;
  new.commission            := old.commission;
  new.payment_method        := old.payment_method;
  new.payment_status        := old.payment_status;
  new.payment_reference     := old.payment_reference;
  new.payment_provider_data := old.payment_provider_data;
  new.payment_verified_at   := old.payment_verified_at;
  new.created_at            := old.created_at;

  return new;
end;
$$;

-- Same signature and body as migration 009, plus the sweep and the pending cap.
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

  select * into v_user from public.users where id = v_uid;
  if not found then
    raise exception 'User not found';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_place_order', true);

  if not exists (select 1 from public.cart c where c.user_id = v_uid) then
    raise exception 'Cart is empty';
  end if;

  -- Release whatever this buyer left unpaid before taking new reservations.
  perform public.mk_expire_pending_orders(60, v_uid);

  select count(*) into v_pending
  from public.orders o
  where o.buyer_id = v_uid
    and o.payment_status = 'pending'
    and coalesce(o.delivery_status, 'pending') <> 'cancelled';

  if coalesce(v_pending, 0) >= 3 then
    raise exception 'You already have 3 unpaid orders. Complete or cancel one before checking out again.';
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

revoke all on function public.mk_place_order(text, text) from public, anon;
grant execute on function public.mk_place_order(text, text) to authenticated;

-- ─────────────────────────────────────────────
-- 6. Forwarding gets the same throttle mk_send_chat_message already has
--
-- Every forward inserts a notification and queues a push for the peer, so one
-- account could flood another's device.
-- ─────────────────────────────────────────────
create or replace function public.mk_forward_chat_message(
  p_chat_id uuid,
  p_message_id uuid,
  p_target_chat_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target_peer uuid;
  v_source jsonb;
  v_content text;
  v_type text;
  v_new_id uuid;
  v_sender_name text;
  v_recent integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_target_peer
  from public.chats c
  where c.id = p_target_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_target_peer is null then
    raise exception 'Target chat not found';
  end if;

  if not exists (
    select 1 from public.chats c
    where c.id = p_chat_id
      and (c.participant1_id = v_uid or c.participant2_id = v_uid)
  ) then
    raise exception 'Source chat not found';
  end if;

  -- Same budget as mk_send_chat_message: 15 messages per 10 seconds per sender.
  select count(*) into v_recent
  from public.messages
  where sender_id = v_uid
    and created_at > now() - interval '10 seconds';

  if v_recent >= 15 then
    raise exception 'Too many chat messages. Please slow down.';
  end if;

  select jsonb_build_object(
           'content', m.content,
           'type', m.message_type,
           'deleted', m.is_deleted
         )
    into v_source
  from public.messages m
  where m.id = p_message_id and m.chat_id = p_chat_id;

  if v_source is null then
    raise exception 'Message not found';
  end if;
  if (v_source ->> 'deleted')::int = 1 then
    raise exception 'Deleted messages cannot be forwarded';
  end if;

  v_type := case when coalesce(v_source ->> 'type', 'text') = 'image' then 'image' else 'text' end;
  v_content := btrim(coalesce(v_source ->> 'content', ''));

  if v_content = '' then
    raise exception 'Message content unavailable for forwarding';
  end if;

  select name into v_sender_name from public.users where id = v_uid;

  insert into public.messages (chat_id, sender_id, content, message_type, reply_preview)
  values (p_target_chat_id, v_uid, v_content, v_type, 'Forwarded')
  returning id into v_new_id;

  insert into public.notifications (user_id, icon, title, message, type, reference_id)
  values (v_target_peer, 'MSG', 'New Message', v_sender_name || ': ' || left(v_content, 50),
          'chat', p_target_chat_id);

  perform public.mk_queue_push('chat_message', jsonb_build_object('messageId', v_new_id));

  return jsonb_build_object(
    'chatId', p_target_chat_id,
    'message', public.mk_message_json(v_new_id)
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 7. WhatsApp codes are throttled per recipient, not only per requester
--
-- The 60-second cooldown was keyed on the caller, so one account could post a
-- message to any number it liked, one minute at a time, forever.
-- ─────────────────────────────────────────────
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
  v_phone_hits integer;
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

  -- At most 3 codes to the same number in 30 minutes, whoever asks for them.
  if not public.mk_rate_limit_allow('whatsapp:phone:' || p_phone, 3, 1800) then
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

  select count(*) into v_phone_hits
  from public.two_factor_codes
  where phone = p_phone and purpose = 'whatsapp_verification';

  return v_phone_hits > 0;
end;
$$;

revoke all on function public.mk_whatsapp_otp_issue(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.mk_whatsapp_otp_issue(uuid, text, text, timestamptz) to service_role;

-- ─────────────────────────────────────────────
-- 8. The chat content policy is applied where the message is stored
--
-- lib/chat-policy.ts was the only gate, and it runs in the app. The rule below
-- mirrors it: links (plain, obfuscated and spaced-dot), 6-digit codes, 8+
-- repeated characters or words, and the bulk-message phrases.
-- ─────────────────────────────────────────────
create or replace function public.mk_chat_content_blocked(p_content text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_text text;
begin
  v_text := btrim(regexp_replace(
    coalesce(p_content, ''),
    '[' || chr(8203) || '-' || chr(8205) || chr(65279) || ']',
    '',
    'g'
  ));

  if v_text = '' then
    return false;
  end if;

  if v_text ~* '\y(https?://|www\.)' then
    return true;
  end if;

  if v_text ~* '\y[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.(com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link|in|uk|us|ru|cn|de|ai|dev|store|club|live|tv|biz|pro)\y(/|\y)'
  then
    return true;
  end if;

  if v_text ~* '\y[a-z0-9][a-z0-9-]*\s*(\[dot\]|\(dot\)|\[\.\]|\(\.\))\s*(com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link)\y'
  then
    return true;
  end if;

  if v_text ~* '\y[a-z0-9][a-z0-9-]*\s+\.\s+(com|net|org|io|np|co|me|ly|app|xyz|info|online|site|shop|link|in|uk|us|ru|cn|de|ai|dev|store|club|live|tv|biz|pro)\y'
  then
    return true;
  end if;

  if v_text ~ '(^|[^0-9])[0-9]{6}([^0-9]|$)' then
    return true;
  end if;

  if v_text ~ '(^|[^0-9])[0-9]{3}[\s-][0-9]{3}([^0-9]|$)' then
    return true;
  end if;

  if v_text ~ '(.)\1{7,}' then
    return true;
  end if;

  if v_text ~* '\y([a-z0-9]{2,})\y(\s+\1\y){7,}' then
    return true;
  end if;

  if v_text ~* '\y(click\s+here|free\s+recharge|earn\s+money\s+fast|work\s+from\s+home|buy\s+followers|guaranteed\s+profit|lottery\s+winner|loan\s+offer|join\s+my\s+channel|subscribe\s+my\s+channel|dm\s+me|whatsapp\s+me|telegram\s+me)\y'
  then
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.mk_guard_message_content()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Image rows carry a storage path in content and are covered by the upload rules.
  if coalesce(new.message_type, 'text') = 'text'
     and public.mk_chat_content_blocked(new.content)
  then
    raise exception 'That message breaks the MeroKitab chat policy and was not sent.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists mk_messages_content_guard on public.messages;
create trigger mk_messages_content_guard
  before insert or update of content, message_type on public.messages
  for each row execute function public.mk_guard_message_content();

-- ─────────────────────────────────────────────
-- 9. Hardening notes
-- ─────────────────────────────────────────────
comment on table public.rate_limits is
  'Server-side counters for mk_rate_limit_allow. No client grant: only the service role uses it.';
comment on function public.mk_expire_pending_orders(integer, uuid) is
  'Releases the reservations of unpaid orders older than p_minutes. Called by mk_place_order and by the payments reconcile.';

notify pgrst, 'reload schema';
