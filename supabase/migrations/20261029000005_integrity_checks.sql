-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000005_integrity_checks.sql
--
-- Closes the two classes of hole that RLS alone cannot cover:
--
--   1. COLUMN-LEVEL WRITE ESCALATION.  RLS answers "may this row be touched",
--      never "which column of it".  With an own-row UPDATE policy in place and
--      no column restriction, a signed-in user could run
--          update users set is_admin = 1, wallet_balance = 999999 where id = auth.uid()
--      and the policy would happily allow it.  mk_is_admin() reads that column,
--      so this is full privilege escalation, not a cosmetic bug.
--      Fix: BEFORE UPDATE guards that restore server-owned columns to their old
--      value for every non-service connection.  Reverting silently (instead of
--      raising) keeps existing clients working while making the write inert.
--
--   2. DOMAIN VALIDITY.  The legacy schema had almost no CHECK constraints, so
--      the database accepted negative prices, rating 99, a chat with yourself
--      and a negative wallet.  Server code trusted its own validation; a direct
--      PostgREST write did not have that guarantee.
--      Fix: CHECK constraints, which also protect Realtime subscribers from
--      rendering junk that a buggy client inserted.
--
-- Every statement is re-runnable.  Functions and triggers use create or replace /
-- drop if exists, and each CHECK is dropped-if-exists before it is re-added, so the
-- file converges on a project whose tables already carry some of these constraints
-- from an earlier install instead of failing with 42710.  No data is modified and
-- no table is dropped.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- Helper: is this connection the trusted backend?
--
-- Requests from PostgREST / Realtime / the app carry a JWT whose "role" claim is
-- anon | authenticated | service_role.  A direct connection (psql, pg_dump, the
-- SQL editor, a migration) carries no claims at all and is treated as trusted,
-- otherwise routine admin work would silently rewrite itself back.
-- ─────────────────────────────────────────────
create or replace function public.mk_is_service_role()
returns boolean
language sql
stable
as $$
  select coalesce(
    nullif(
      case
        when coalesce(current_setting('request.jwt.claims', true), '') ~ '^\s*\{'
          then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
      end, ''),
    'service_role'
  ) = 'service_role';
$$;

comment on function public.mk_is_service_role() is
  'true for the service key and for trusted direct connections; false for anon/authenticated JWT requests';

-- ─────────────────────────────────────────────
-- 1a. users — identity, verification, money and counters are server-owned
-- ─────────────────────────────────────────────
create or replace function public.mk_guard_users_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role() then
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

drop trigger if exists mk_users_update_guard on public.users;
create trigger mk_users_update_guard
  before update on public.users
  for each row execute function public.mk_guard_users_update();

-- ─────────────────────────────────────────────
-- 1b. books — a listing cannot be re-assigned to another seller, and view /
--     ML counters only move from server code.
-- ─────────────────────────────────────────────
create or replace function public.mk_guard_books_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role() then
    return new;
  end if;

  new.id            := old.id;
  new.seller_id     := old.seller_id;
  new.views         := old.views;
  new.ml_confidence := old.ml_confidence;
  new.created_at    := old.created_at;

  return new;
end;
$$;

drop trigger if exists mk_books_update_guard on public.books;
create trigger mk_books_update_guard
  before update on public.books
  for each row execute function public.mk_guard_books_update();

-- ─────────────────────────────────────────────
-- 1c. orders — money and payment state are set by the payment flow and its
--     webhooks, never by the buyer's or seller's own session.  delivery_status
--     stays client-writable for the party (buyer-initiated cancel).
-- ─────────────────────────────────────────────
create or replace function public.mk_guard_orders_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role() then
    return new;
  end if;

  new.id                   := old.id;
  new.order_number         := old.order_number;
  new.buyer_id             := old.buyer_id;
  new.seller_id            := old.seller_id;
  new.total_amount         := old.total_amount;
  new.commission           := old.commission;
  new.payment_method       := old.payment_method;
  new.payment_status       := old.payment_status;
  new.payment_reference    := old.payment_reference;
  new.payment_provider_data := old.payment_provider_data;
  new.payment_verified_at  := old.payment_verified_at;
  new.created_at           := old.created_at;

  return new;
end;
$$;

drop trigger if exists mk_orders_update_guard on public.orders;
create trigger mk_orders_update_guard
  before update on public.orders
  for each row execute function public.mk_guard_orders_update();

-- ─────────────────────────────────────────────
-- 2. Domain CHECK constraints.
--    ge/le helpers are spelled out so the constraint text stays readable in
--    \d output.  NULL inputs pass a CHECK by design, which matches the
--    nullable columns (latitude, original_price, sizes).
-- ─────────────────────────────────────────────

-- users
alter table public.users
  drop constraint if exists users_email_verified_flag,
  add constraint users_email_verified_flag          check (email_verified in (0, 1)),
  drop constraint if exists users_two_factor_flag,
  add constraint users_two_factor_flag              check (two_factor_enabled in (0, 1)),
  drop constraint if exists users_notifications_flag,
  add constraint users_notifications_flag           check (notifications_enabled in (0, 1)),
  drop constraint if exists users_is_verified_flag,
  add constraint users_is_verified_flag             check (is_verified in (0, 1)),
  drop constraint if exists users_is_admin_flag,
  add constraint users_is_admin_flag                check (is_admin in (0, 1)),
  drop constraint if exists users_rating_range,
  add constraint users_rating_range                 check (rating >= 0 and rating <= 5),
  drop constraint if exists users_review_count_nonneg,
  add constraint users_review_count_nonneg          check (review_count >= 0),
  drop constraint if exists users_seller_level_positive,
  add constraint users_seller_level_positive        check (seller_level >= 1),
  drop constraint if exists users_total_sold_nonneg,
  add constraint users_total_sold_nonneg            check (total_sold >= 0),
  drop constraint if exists users_total_bought_nonneg,
  add constraint users_total_bought_nonneg          check (total_bought >= 0),
  drop constraint if exists users_total_earned_nonneg,
  add constraint users_total_earned_nonneg          check (total_earned >= 0),
  drop constraint if exists users_total_spent_nonneg,
  add constraint users_total_spent_nonneg           check (total_spent >= 0),
  drop constraint if exists users_wallet_nonneg,
  add constraint users_wallet_nonneg                check (wallet_balance >= 0),
  drop constraint if exists users_wallet_pending_nonneg,
  add constraint users_wallet_pending_nonneg        check (wallet_pending >= 0),
  drop constraint if exists users_latitude_bounds,
  add constraint users_latitude_bounds              check (latitude is null or (latitude >= -90 and latitude <= 90)),
  drop constraint if exists users_longitude_bounds,
  add constraint users_longitude_bounds             check (longitude is null or (longitude >= -180 and longitude <= 180));

-- books
alter table public.books
  drop constraint if exists books_price_nonneg,
  add constraint books_price_nonneg          check (price >= 0),
  drop constraint if exists books_original_price_nonneg,
  add constraint books_original_price_nonneg check (original_price >= 0),
  drop constraint if exists books_pages_nonneg,
  add constraint books_pages_nonneg          check (pages >= 0),
  drop constraint if exists books_views_nonneg,
  add constraint books_views_nonneg          check (views >= 0),
  drop constraint if exists books_ml_confidence_range,
  add constraint books_ml_confidence_range   check (ml_confidence >= 0 and ml_confidence <= 1),
  drop constraint if exists books_is_softcopy_flag,
  add constraint books_is_softcopy_flag      check (is_softcopy in (0, 1)),
  drop constraint if exists books_negotiable_flag,
  add constraint books_negotiable_flag       check (negotiable in (0, 1)),
  drop constraint if exists books_image_compressed_flag,
  add constraint books_image_compressed_flag check (image_compressed in (0, 1)),
  drop constraint if exists books_latitude_bounds,
  add constraint books_latitude_bounds       check (latitude is null or (latitude >= -90 and latitude <= 90)),
  drop constraint if exists books_longitude_bounds,
  add constraint books_longitude_bounds      check (longitude is null or (longitude >= -180 and longitude <= 180));

-- cart / order items
alter table public.cart
  drop constraint if exists cart_quantity_positive,
  add constraint cart_quantity_positive check (quantity >= 1);

alter table public.order_items
  drop constraint if exists order_items_price_nonneg,
  add constraint order_items_price_nonneg     check (price >= 0),
  drop constraint if exists order_items_quantity_positive,
  add constraint order_items_quantity_positive check (quantity >= 1);

-- orders
alter table public.orders
  drop constraint if exists orders_total_nonneg,
  add constraint orders_total_nonneg     check (total_amount >= 0),
  drop constraint if exists orders_commission_nonneg,
  add constraint orders_commission_nonneg check (commission >= 0),
  drop constraint if exists orders_latitude_bounds,
  add constraint orders_latitude_bounds   check (buyer_latitude is null or (buyer_latitude >= -90 and buyer_latitude <= 90)),
  drop constraint if exists orders_longitude_bounds,
  add constraint orders_longitude_bounds  check (buyer_longitude is null or (buyer_longitude >= -180 and buyer_longitude <= 180));

-- chats: a one-person conversation is a data bug, not a feature.  Every legacy
-- entry point paired two distinct users; the constraint makes that invariant
-- hold for anything that writes straight to Postgres.
alter table public.chats
  drop constraint if exists chats_participants_distinct,
  add constraint chats_participants_distinct check (participant1_id <> participant2_id);

-- messages / notifications
alter table public.messages
  drop constraint if exists messages_is_read_flag,
  add constraint messages_is_read_flag          check (is_read in (0, 1)),
  drop constraint if exists messages_is_deleted_flag,
  add constraint messages_is_deleted_flag       check (is_deleted in (0, 1)),
  drop constraint if exists messages_original_size_nonneg,
  add constraint messages_original_size_nonneg  check (original_size is null or original_size >= 0),
  drop constraint if exists messages_compressed_size_nonneg,
  add constraint messages_compressed_size_nonneg check (compressed_size is null or compressed_size >= 0);

alter table public.notifications
  drop constraint if exists notifications_is_read_flag,
  add constraint notifications_is_read_flag check (is_read in (0, 1));

-- reviews: the UI only offers 1..5 stars
alter table public.reviews
  drop constraint if exists reviews_rating_range,
  add constraint reviews_rating_range check (rating >= 1 and rating <= 5);

-- transactions: legacy code stores a positive amount plus type = debit/credit,
-- so a negative amount is always a bug rather than a legitimate direction.
alter table public.transactions
  drop constraint if exists transactions_amount_nonneg,
  add constraint transactions_amount_nonneg check (amount >= 0);

-- coupons
alter table public.coupons
  drop constraint if exists coupons_discount_nonneg,
  add constraint coupons_discount_nonneg check (discount_value >= 0),
  drop constraint if exists coupons_max_uses_nonneg,
  add constraint coupons_max_uses_nonneg check (max_uses >= 0),
  drop constraint if exists coupons_uses_nonneg,
  add constraint coupons_uses_nonneg     check (uses_count >= 0),
  drop constraint if exists coupons_discount_type,
  add constraint coupons_discount_type   check (discount_type in ('percentage', 'fixed'));

-- preferences / telemetry
alter table public.user_preferences
  drop constraint if exists user_preferences_price_range,
  add constraint user_preferences_price_range   check (preferred_price_max >= preferred_price_min),
  drop constraint if exists user_preferences_price_nonneg,
  add constraint user_preferences_price_nonneg  check (preferred_price_min >= 0),
  drop constraint if exists user_preferences_reco_flag,
  add constraint user_preferences_reco_flag     check (recommendation_enabled in (0, 1)),
  drop constraint if exists user_preferences_analytics_flag,
  add constraint user_preferences_analytics_flag check (analytics_enabled in (0, 1));

alter table public.location_history
  drop constraint if exists location_history_latitude_bounds,
  add constraint location_history_latitude_bounds  check (latitude >= -90 and latitude <= 90),
  drop constraint if exists location_history_longitude_bounds,
  add constraint location_history_longitude_bounds check (longitude >= -180 and longitude <= 180);

alter table public.app_performance_metrics
  drop constraint if exists app_performance_duration_nonneg,
  add constraint app_performance_duration_nonneg check (duration_ms >= 0);

alter table public.analytics_logs
  drop constraint if exists analytics_logs_duration_nonneg,
  add constraint analytics_logs_duration_nonneg check (duration_ms >= 0);

alter table public.recommendation_interactions
  drop constraint if exists recommendation_interactions_position_nonneg,
  add constraint recommendation_interactions_position_nonneg check (position >= 0);

-- ─────────────────────────────────────────────
-- 3. The anonymous role may read public data and nothing else.
--    RLS already denies anon writes on the tables that have policies, but a
--    table added later without an insert/update/delete policy would fall back to
--    "no policy = no rows", which is row-level protection resting on an
--    assumption.  Removing the privilege makes it structural.
-- ─────────────────────────────────────────────
do $$
declare
  t record;
begin
  for t in
    select c.oid::regclass as rel
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relrowsecurity = true
  loop
    execute format('revoke insert, update, delete, truncate on %s from anon', t.rel);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────
-- 4. Grants on the new helpers.
--    The guard triggers are invoked by the executor, not by callers, so they keep
--    the default EXECUTE grant; restricting them would only risk breaking every
--    UPDATE on the table.
-- ─────────────────────────────────────────────
grant execute on function public.mk_is_service_role() to anon, authenticated, service_role;
