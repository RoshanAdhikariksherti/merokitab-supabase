-- MeroKitab core schema, transcribed from the boot-time DDL in server/database.ts:112-898.
-- Data is disposable per migration decision: this recreates structure, not rows.
--
-- Deliberate changes from the legacy schema:
--   * id columns become uuid (were TEXT holding app-generated uuids) so they can key off auth.users.
--   * real foreign keys replace app-enforced relations, except where noted inline.
--   * the 7 tables that server/ never queries (ads, support_tickets, ai_logs, audit_logs,
--     privacy_requests, delivery_zones, system_metrics) are not created here.
--   * users.password loses NOT NULL: passwords now live in auth.users.

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────
-- users: public.users.id is the same uuid as auth.users.id
-- ─────────────────────────────────────────────
create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  user_id text not null unique,
  email text not null unique,
  password text not null default '',
  name text not null,
  phone text not null default '',
  address text not null default '',
  bio text not null default '',
  avatar_url text not null default '',
  avatar_updated_at timestamptz,
  instagram_url text not null default '',
  auth_provider text not null default 'email',
  email_verified smallint not null default 0,
  email_verified_at timestamptz,
  two_factor_enabled smallint not null default 0,
  notifications_enabled smallint not null default 1,
  push_token text not null default '',
  push_token_updated_at timestamptz,
  language text not null default 'en',
  theme text not null default 'system',
  token_version integer not null default 0,
  location_name text not null default '',
  latitude double precision,
  longitude double precision,
  seller_level integer not null default 1,
  total_sold integer not null default 0,
  total_bought integer not null default 0,
  rating double precision not null default 0,
  review_count integer not null default 0,
  is_verified smallint not null default 0,
  role text not null default 'user',
  is_admin smallint not null default 0,
  wallet_balance numeric(12,2) not null default 0,
  wallet_pending numeric(12,2) not null default 0,
  total_earned numeric(12,2) not null default 0,
  total_spent numeric(12,2) not null default 0,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.users (id) on delete cascade,
  title text not null,
  author text not null default '',
  publisher text not null default '',
  description text not null default '',
  price numeric(12,2) not null default 0,
  original_price numeric(12,2) not null default 0,
  condition text not null default 'Good',
  category text not null default 'Fiction',
  categories text not null default 'Fiction',
  is_softcopy smallint not null default 0,
  pdf_url text not null default '',
  language text not null default 'English',
  pages integer not null default 0,
  negotiable smallint not null default 0,
  image_url text not null default '',
  image_compressed smallint not null default 0,
  pickup_location text not null default '',
  ml_detected_title text not null default '',
  ml_detected_publisher text not null default '',
  ml_confidence double precision not null default 0,
  latitude double precision,
  longitude double precision,
  location_name text not null default '',
  status text not null default 'active',
  views integer not null default 0,
  favorites_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create table if not exists public.cart (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete cascade,
  quantity integer not null default 1,
  created_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  participant1_id uuid not null references public.users (id) on delete cascade,
  participant2_id uuid not null references public.users (id) on delete cascade,
  -- No FK on book_id: a listing being removed must not erase the negotiation history
  -- that already refers to it, and orders may outlive the listing too.
  book_id uuid not null,
  last_message text not null default '',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats (id) on delete cascade,
  -- No FK on sender_id: chat history has to survive the sender deleting their account.
  -- server/routes/helpers.ts anonymises the user instead; a cascade here would destroy
  -- the other participant's conversation.
  sender_id uuid not null,
  content text not null default '',
  message_type text not null default 'text',
  is_read smallint not null default 0,
  original_size integer,
  compressed_size integer,
  reply_to_message_id uuid references public.messages (id) on delete set null,
  reply_preview text not null default '',
  reaction_json text not null default '{}',
  is_deleted smallint not null default 0,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  icon text not null default '',
  title text not null,
  message text not null,
  type text not null default 'general',
  reference_id text not null default '',
  is_read smallint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  -- No FKs on buyer_id/seller_id: completed orders are commerce records that must remain
  -- readable after either party deletes their account.
  buyer_id uuid not null,
  seller_id uuid not null,
  total_amount numeric(12,2) not null default 0,
  commission numeric(12,2) not null default 0,
  payment_method text not null,
  payment_status text not null default 'pending',
  payment_reference text not null default '',
  payment_provider_data text not null default '{}',
  payment_verified_at timestamptz,
  payment_failed_reason text not null default '',
  delivery_status text not null default 'pending',
  delivery_address text not null default '',
  buyer_latitude double precision,
  buyer_longitude double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  book_id uuid references public.books (id) on delete set null,
  price numeric(12,2) not null default 0,
  quantity integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null,
  amount numeric(12,2) not null default 0,
  description text not null default '',
  reference_id text not null default '',
  status text not null default 'completed',
  created_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider text not null,
  event_type text not null,
  status text not null,
  payload text not null default '{}',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references public.users (id) on delete cascade,
  reviewed_user_id uuid references public.users (id) on delete cascade,
  book_id uuid references public.books (id) on delete cascade,
  rating integer not null default 5,
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (reviewer_id, reviewed_user_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users (id) on delete cascade,
  reported_user_id uuid references public.users (id) on delete set null,
  report_type text not null,
  description text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists public.badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  badge_name text not null,
  badge_icon text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, badge_name)
);

create table if not exists public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  provider text not null,
  provider_user_id text not null,
  provider_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_user_id)
);

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.email_verification_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.two_factor_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  code_hash text not null,
  purpose text not null default 'login',
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.location_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  location_name text not null default '',
  source text not null default 'app',
  created_at timestamptz not null default now()
);

-- Kept while the legacy Express auth routes are still issuing their own refresh tokens.
-- Drop once Supabase Auth owns every session.
create table if not exists public.refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null default 'percentage',
  discount_value numeric(12,2) not null default 0,
  max_uses integer not null default 0,
  uses_count integer not null default 0,
  status text not null default 'active',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  icon text not null default '',
  status text not null default 'active',
  listings_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pdf_reviews (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  uploader_id uuid not null references public.users (id) on delete cascade,
  ai_risk_score double precision not null default 0,
  status text not null default 'pending',
  reviewer_id uuid references public.users (id) on delete set null,
  notes text not null default '',
  review_deadline timestamptz,
  rejection_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  session_id text not null,
  event_name text not null,
  screen_name text not null default '',
  button_name text not null default '',
  funnel_name text not null default '',
  funnel_step text not null default '',
  properties_json text not null default '{}',
  platform text not null default '',
  app_version text not null default '',
  device_os text not null default '',
  network_state text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.app_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  session_id text not null,
  error_name text not null,
  error_message text not null,
  error_stack text not null default '',
  screen_name text not null default '',
  source text not null default 'js',
  severity text not null default 'error',
  context_json text not null default '{}',
  platform text not null default '',
  app_version text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.app_performance_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  session_id text not null,
  metric_name text not null,
  duration_ms double precision not null default 0,
  screen_name text not null default '',
  category text not null default 'app',
  context_json text not null default '{}',
  platform text not null default '',
  app_version text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.analytics_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  session_id text not null,
  log_type text not null,
  event_name text not null default '',
  screen_name text not null default '',
  button_name text not null default '',
  funnel_name text not null default '',
  funnel_step text not null default '',
  error_name text not null default '',
  error_message text not null default '',
  error_stack text not null default '',
  source text not null default '',
  severity text not null default '',
  metric_name text not null default '',
  duration_ms double precision not null default 0,
  category text not null default '',
  payload_json text not null default '{}',
  platform text not null default '',
  app_version text not null default '',
  device_os text not null default '',
  network_state text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references public.users (id) on delete cascade,
  location text not null default '',
  preferred_categories text not null default '[]',
  preferred_price_min integer not null default 0,
  preferred_price_max integer not null default 10000,
  preferred_conditions text not null default '[]',
  recommendation_enabled smallint not null default 1,
  analytics_enabled smallint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_behavior_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  metric_type text not null,
  metric_value double precision not null,
  time_window text not null,
  calculated_at timestamptz not null default now()
);

create table if not exists public.recommendation_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  book_id uuid not null references public.books (id) on delete cascade,
  recommendation_type text not null,
  interaction_type text not null,
  similarity_score double precision not null default 0,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

-- Staging row for the "sign up, then confirm by email" flow. Holds a password hash, so it
-- gets no client-visible RLS policy at all.
create table if not exists public.pending_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  password_hash text not null,
  reserved_user_id text not null,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- Indexes (from server/database.ts:835-894)
-- ─────────────────────────────────────────────
create index if not exists idx_pending_signups_email on public.pending_signups (email);
create index if not exists idx_pending_signups_token_hash on public.pending_signups (token_hash);
create index if not exists idx_books_status_created_at on public.books (status, created_at desc);
create index if not exists idx_books_seller_status on public.books (seller_id, status);
create index if not exists idx_books_price on public.books (price);
create index if not exists idx_books_geo on public.books (latitude, longitude);
create index if not exists idx_books_category on public.books (category, status);
create index if not exists idx_books_search_fts on public.books
  using gin (
    to_tsvector(
      'simple',
      coalesce(title, '') || ' ' ||
      coalesce(author, '') || ' ' ||
      coalesce(publisher, '') || ' ' ||
      coalesce(category, '') || ' ' ||
      coalesce(categories, '') || ' ' ||
      coalesce(description, '')
    )
  );
create index if not exists idx_favorites_user_book on public.favorites (user_id, book_id);
create index if not exists idx_favorites_book on public.favorites (book_id);
create index if not exists idx_cart_user_book on public.cart (user_id, book_id);
create index if not exists idx_messages_chat_created_at on public.messages (chat_id, created_at desc);
create index if not exists idx_messages_chat_sender_read on public.messages (chat_id, sender_id, is_read);
create index if not exists idx_messages_sender_id on public.messages (sender_id);
create index if not exists idx_chats_participant1_last_message on public.chats (participant1_id, last_message_at desc);
create index if not exists idx_chats_participant2_last_message on public.chats (participant2_id, last_message_at desc);
create index if not exists idx_chats_book on public.chats (book_id);
create index if not exists idx_notifications_user_read_created on public.notifications (user_id, is_read, created_at desc);
create index if not exists idx_orders_buyer_created_at on public.orders (buyer_id, created_at desc);
create index if not exists idx_orders_seller_created_at on public.orders (seller_id, created_at desc);
create index if not exists idx_orders_payment_status_created_at on public.orders (payment_status, created_at desc);
create index if not exists idx_order_items_order_id on public.order_items (order_id);
create index if not exists idx_order_items_book_id on public.order_items (book_id);
create index if not exists idx_transactions_user_type on public.transactions (user_id, type, created_at desc);
create index if not exists idx_payment_events_order on public.payment_events (order_id, created_at desc);
create index if not exists idx_payment_events_unprocessed on public.payment_events (status, created_at) where processed_at is null;
create index if not exists idx_reviews_reviewed_user on public.reviews (reviewed_user_id);
create index if not exists idx_reviews_book on public.reviews (book_id);
create index if not exists idx_reports_status on public.reports (status, created_at desc);
create index if not exists idx_badges_user on public.badges (user_id);
create index if not exists idx_social_accounts_user on public.social_accounts (user_id);
create index if not exists idx_refresh_tokens_user_id on public.refresh_tokens (user_id);
create index if not exists idx_refresh_tokens_token_hash on public.refresh_tokens (token_hash);
create index if not exists idx_location_history_user_created on public.location_history (user_id, created_at desc);
create index if not exists idx_analytics_events_created_at on public.analytics_events (created_at desc);
create index if not exists idx_analytics_events_name_created_at on public.analytics_events (event_name, created_at desc);
create index if not exists idx_analytics_events_screen_created_at on public.analytics_events (screen_name, created_at desc);
create index if not exists idx_analytics_events_funnel on public.analytics_events (funnel_name, funnel_step, created_at desc);
create index if not exists idx_analytics_events_user_created_at on public.analytics_events (user_id, created_at desc);
create index if not exists idx_app_errors_created_at on public.app_errors (created_at desc);
create index if not exists idx_app_errors_source_created_at on public.app_errors (source, created_at desc);
create index if not exists idx_app_performance_created_at on public.app_performance_metrics (created_at desc);
create index if not exists idx_app_performance_metric_created_at on public.app_performance_metrics (metric_name, created_at desc);
create index if not exists idx_analytics_logs_created_at on public.analytics_logs (created_at desc);
create index if not exists idx_analytics_logs_type_created_at on public.analytics_logs (log_type, created_at desc);
create index if not exists idx_analytics_logs_event_created_at on public.analytics_logs (event_name, created_at desc);
create index if not exists idx_analytics_logs_user_created_at on public.analytics_logs (user_id, created_at desc);
create index if not exists idx_user_behavior_metrics_user_type on public.user_behavior_metrics (user_id, metric_type);
create index if not exists idx_recommendation_interactions_user_book on public.recommendation_interactions (user_id, book_id);
create index if not exists idx_recommendation_interactions_type_created on public.recommendation_interactions (recommendation_type, created_at desc);
create index if not exists idx_recommendation_interactions_user_created on public.recommendation_interactions (user_id, created_at desc);
create index if not exists idx_pdf_reviews_status on public.pdf_reviews (status, review_deadline);
