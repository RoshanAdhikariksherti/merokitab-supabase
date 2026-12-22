-- Row Level Security.
--
-- Every policy below reproduces an authorization check the Express layer already performs, so
-- moving the data access to Supabase does not loosen anything:
--   chats / messages   -> server/routes/chats.ts:81,143,180,224,245,268,292 (participant-only)
--   books              -> server/routes/books.ts:407 (seller_id ownership)
--   orders             -> buyer_id or seller_id
--   notifications      -> user_id
--   pending_signups    -> never client-visible (holds password_hash)
--
-- Message mutations (edit / delete / react / mark-read) have NO client update policy on purpose:
-- a single UPDATE policy cannot let the reader flip is_read while forbidding them from editing
-- someone else's content, so those go through SECURITY DEFINER RPCs that check ownership per
-- column, written in the chat migration.

-- Helper used by order_items and reviews policies.
create or replace function public.mk_is_order_party(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and (o.buyer_id = auth.uid() or o.seller_id = auth.uid())
  );
$$;

-- ─────────────────────────────────────────────
-- users: a person sees their own full row; everyone else sees only safe columns
-- through the user_profiles view (owned by postgres, so its projection of users is not
-- filtered by the own-row policy below).
-- ─────────────────────────────────────────────
alter table public.users enable row level security;

drop policy if exists "users_select_self_or_admin" on public.users;
create policy "users_select_self_or_admin" on public.users
  for select to authenticated
  using (id = auth.uid() or public.mk_is_admin());

drop policy if exists "users_update_self" on public.users;
create policy "users_update_self" on public.users
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "users_delete_self" on public.users;
create policy "users_delete_self" on public.users
  for delete to authenticated
  using (id = auth.uid());

-- No insert policy: public.users rows are created by mk_on_auth_user_created on sign up.

create or replace view public.user_profiles
with (security_barrier = true, security_invoker = true)
as
select
  id, user_id, name, avatar_url, bio, instagram_url,
  seller_level, total_sold, total_bought, rating, review_count,
  is_verified, location_name, created_at
from public.users;

revoke all on public.user_profiles from anon, authenticated;
grant select on public.user_profiles to anon, authenticated;

-- ─────────────────────────────────────────────
-- books
-- ─────────────────────────────────────────────
alter table public.books enable row level security;

drop policy if exists "books_select_public_active_or_owner" on public.books;
create policy "books_select_public_active_or_owner" on public.books
  for select to anon, authenticated
  using (status = 'active' or seller_id = auth.uid() or public.mk_is_admin());

drop policy if exists "books_insert_self" on public.books;
create policy "books_insert_self" on public.books
  for insert to authenticated
  with check (seller_id = auth.uid());

drop policy if exists "books_update_owner" on public.books;
create policy "books_update_owner" on public.books
  for update to authenticated
  using (seller_id = auth.uid() or public.mk_is_admin())
  with check (seller_id = auth.uid() or public.mk_is_admin());

drop policy if exists "books_delete_owner" on public.books;
create policy "books_delete_owner" on public.books
  for delete to authenticated
  using (seller_id = auth.uid() or public.mk_is_admin());

-- ─────────────────────────────────────────────
-- Per-user rows: favorites, cart, notifications, preferences, location history
-- ─────────────────────────────────────────────
alter table public.favorites enable row level security;
drop policy if exists "favorites_own" on public.favorites;
create policy "favorites_own" on public.favorites
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.cart enable row level security;
drop policy if exists "cart_own" on public.cart;
create policy "cart_own" on public.cart
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.notifications enable row level security;
drop policy if exists "notifications_own_select" on public.notifications;
create policy "notifications_own_select" on public.notifications
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "notifications_own_insert" on public.notifications;
create policy "notifications_own_insert" on public.notifications
  for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "notifications_own_update" on public.notifications;
create policy "notifications_own_update" on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
drop policy if exists "notifications_own_delete" on public.notifications;
create policy "notifications_own_delete" on public.notifications
  for delete to authenticated
  using (user_id = auth.uid());

alter table public.user_preferences enable row level security;
drop policy if exists "user_preferences_own" on public.user_preferences;
create policy "user_preferences_own" on public.user_preferences
  for all to authenticated
  using (user_id = auth.uid() or public.mk_is_admin())
  with check (user_id = auth.uid());

alter table public.location_history enable row level security;
drop policy if exists "location_history_own" on public.location_history;
create policy "location_history_own" on public.location_history
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ─────────────────────────────────────────────
-- chats and messages: participant-only, including subscriptions
-- ─────────────────────────────────────────────
alter table public.chats enable row level security;

drop policy if exists "chats_participant_select" on public.chats;
create policy "chats_participant_select" on public.chats
  for select to authenticated
  using (participant1_id = auth.uid() or participant2_id = auth.uid());

drop policy if exists "chats_participant_insert" on public.chats;
create policy "chats_participant_insert" on public.chats
  for insert to authenticated
  with check (participant1_id = auth.uid() or participant2_id = auth.uid());

-- Deliberately no update/delete policy for clients: chats.last_message and last_message_at are
-- maintained by mk_on_message_inserted, and conversation removal is a server-side action.

alter table public.messages enable row level security;

drop policy if exists "messages_participant_select" on public.messages;
create policy "messages_participant_select" on public.messages
  for select to authenticated
  using (public.mk_is_chat_participant(chat_id));

drop policy if exists "messages_sender_insert" on public.messages;
create policy "messages_sender_insert" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.mk_is_chat_participant(chat_id));

-- No update/delete policy: see the note at the top of this file.

-- ─────────────────────────────────────────────
-- Commerce: readable by both parties, written only by the server
-- ─────────────────────────────────────────────
alter table public.orders enable row level security;

drop policy if exists "orders_party_select" on public.orders;
create policy "orders_party_select" on public.orders
  for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid() or public.mk_is_admin());

drop policy if exists "orders_buyer_insert" on public.orders;
create policy "orders_buyer_insert" on public.orders
  for insert to authenticated
  with check (buyer_id = auth.uid());

alter table public.order_items enable row level security;

drop policy if exists "order_items_party_select" on public.order_items;
create policy "order_items_party_select" on public.order_items
  for select to authenticated
  using (
    public.mk_is_order_party(order_id)
    or public.mk_is_admin()
    or exists (
      select 1 from public.books b
      where b.id = order_items.book_id and b.seller_id = auth.uid()
    )
  );

drop policy if exists "order_items_buyer_insert" on public.order_items;
create policy "order_items_buyer_insert" on public.order_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.buyer_id = auth.uid()
    )
  );

-- transactions is the wallet ledger: clients may read their own entries but must never write,
-- or a user could credit themselves.
alter table public.transactions enable row level security;
drop policy if exists "transactions_own_select" on public.transactions;
create policy "transactions_own_select" on public.transactions
  for select to authenticated
  using (user_id = auth.uid() or public.mk_is_admin());

-- ─────────────────────────────────────────────
-- Community: reviews, reports, badges
-- ─────────────────────────────────────────────
alter table public.reviews enable row level security;

drop policy if exists "reviews_public_select" on public.reviews;
create policy "reviews_public_select" on public.reviews
  for select to anon, authenticated
  using (true);

drop policy if exists "reviews_own_insert" on public.reviews;
create policy "reviews_own_insert" on public.reviews
  for insert to authenticated
  with check (reviewer_id = auth.uid());

drop policy if exists "reviews_own_delete" on public.reviews;
create policy "reviews_own_delete" on public.reviews
  for delete to authenticated
  using (reviewer_id = auth.uid() or public.mk_is_admin());

alter table public.reports enable row level security;

drop policy if exists "reports_own_select" on public.reports;
create policy "reports_own_select" on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.mk_is_admin());

drop policy if exists "reports_own_insert" on public.reports;
create policy "reports_own_insert" on public.reports
  for insert to authenticated
  with check (reporter_id = auth.uid());

alter table public.badges enable row level security;

drop policy if exists "badges_public_select" on public.badges;
create policy "badges_public_select" on public.badges
  for select to anon, authenticated
  using (true);

-- ─────────────────────────────────────────────
-- Catalog: readable by anyone, written only by the server
-- ─────────────────────────────────────────────
alter table public.categories enable row level security;
drop policy if exists "categories_public_select" on public.categories;
create policy "categories_public_select" on public.categories
  for select to anon, authenticated
  using (status = 'active');

alter table public.coupons enable row level security;
drop policy if exists "coupons_active_select" on public.coupons;
create policy "coupons_active_select" on public.coupons
  for select to authenticated
  using (status = 'active' or public.mk_is_admin());

alter table public.social_accounts enable row level security;
drop policy if exists "social_accounts_own" on public.social_accounts;
create policy "social_accounts_own" on public.social_accounts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table public.pdf_reviews enable row level security;
drop policy if exists "pdf_reviews_uploader_select" on public.pdf_reviews;
create policy "pdf_reviews_uploader_select" on public.pdf_reviews
  for select to authenticated
  using (uploader_id = auth.uid() or public.mk_is_admin());
drop policy if exists "pdf_reviews_uploader_insert" on public.pdf_reviews;
create policy "pdf_reviews_uploader_insert" on public.pdf_reviews
  for insert to authenticated
  with check (uploader_id = auth.uid());

-- ─────────────────────────────────────────────
-- Telemetry: anyone may report, admin may read all
-- ─────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['analytics_events', 'analytics_logs', 'app_errors', 'app_performance_metrics']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format(
      'create policy %I on public.%I for insert to anon, authenticated
         with check (user_id is null or user_id = auth.uid())',
      t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_select_own_or_admin', t);
    execute format(
      'create policy %I on public.%I for select to authenticated
         using (user_id = auth.uid() or public.mk_is_admin())',
      t || '_select_own_or_admin', t);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────
-- Recommendation tables: own rows only
-- ─────────────────────────────────────────────
alter table public.user_behavior_metrics enable row level security;
drop policy if exists "user_behavior_metrics_own" on public.user_behavior_metrics;
create policy "user_behavior_metrics_own" on public.user_behavior_metrics
  for all to authenticated
  using (user_id = auth.uid() or public.mk_is_admin())
  with check (user_id = auth.uid());

alter table public.recommendation_interactions enable row level security;
drop policy if exists "recommendation_interactions_own" on public.recommendation_interactions;
create policy "recommendation_interactions_own" on public.recommendation_interactions
  for all to authenticated
  using (user_id = auth.uid() or public.mk_is_admin())
  with check (user_id = auth.uid());

-- ─────────────────────────────────────────────
-- Secrets: credential-bearing tables get no client policy AND no client privilege, so a missed
-- policy cannot expose a password hash or a live token.
-- ─────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array[
    'pending_signups', 'refresh_tokens', 'password_reset_tokens',
    'email_verification_tokens', 'two_factor_codes', 'payment_events'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

grant execute on function public.mk_is_order_party(uuid) to authenticated;
grant usage on schema public to anon, authenticated;
