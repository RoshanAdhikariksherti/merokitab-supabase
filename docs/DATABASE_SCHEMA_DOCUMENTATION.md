# MeroKitab — Database Schema Documentation

The MeroKitab database runs on PostgreSQL managed by Supabase. Every table has Row Level Security (RLS) enabled. Critical transactions are encapsulated in `SECURITY DEFINER` functions with strict parameter typing.

---

## 1. Core Tables Summary

| Table Name | Primary Purpose | RLS Status | Primary Key | Key Foreign Keys |
|---|---|---|---|---|
| `public.profiles` / `users` | User profile data, contact, rating, avatar | Enabled | `id` (UUID) | References `auth.users(id)` |
| `public.books` | Book listings, condition, pricing, softcopy metadata | Enabled | `id` (UUID) | `seller_id -> profiles(id)` |
| `public.book_images` | Additional photos for a single book listing | Enabled | `id` (UUID) | `book_id -> books(id)` |
| `public.categories` | Academic, entrance, and literature categories | Enabled | `id` (INT/TEXT) | Self-contained lookup table |
| `public.cart_items` | Server-synced active shopping cart entries | Enabled | `id` (UUID) | `user_id`, `book_id` |
| `public.orders` | Placed orders, delivery status, total amount | Enabled | `id` (UUID) | `buyer_id`, `seller_id` |
| `public.order_items` | Individual book items within an order | Enabled | `id` (UUID) | `order_id`, `book_id` |
| `public.payments` | Payment transaction records (eSewa, Khalti, COD) | Enabled | `id` (UUID) | `order_id`, `user_id` |
| `public.chats` / `threads` | Buyer-seller chat channels tied to listings | Enabled | `id` (UUID) | `buyer_id`, `seller_id`, `book_id` |
| `public.messages` | Individual chat messages, offers, attachments | Enabled | `id` (UUID) | `chat_id -> chats(id)` |
| `public.notifications` | In-app user notifications | Enabled | `id` (UUID) | `user_id -> profiles(id)` |
| `public.reviews` | 1 to 5 star ratings and feedback | Enabled | `id` (UUID) | `reviewer_id`, `seller_id`, `book_id` |
| `public.reports` | Flagged listings and abusive user reports | Enabled | `id` (UUID) | `reporter_id`, `reported_user_id` |
| `public.user_blocks` | User-to-user blocking roster | Enabled | `id` (UUID) | `blocker_id`, `blocked_id` |
| `public.wallet_ledger` | Points and credit balance audit trail | Enabled | `id` (UUID) | `user_id -> profiles(id)` |

---

## 2. Table Schemas & Column Details

### `public.books`
```sql
CREATE TABLE public.books (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    isbn TEXT,
    category TEXT NOT NULL,
    subject TEXT,
    edition TEXT,
    publisher TEXT,
    publication_year INT,
    condition TEXT NOT NULL CHECK (condition IN ('Brand New', 'Like New', 'Good', 'Acceptable', 'Poor')),
    original_price NUMERIC(10, 2),
    price NUMERIC(10, 2) NOT NULL,
    is_negotiable BOOLEAN DEFAULT FALSE,
    description TEXT,
    image_url TEXT NOT NULL,
    images TEXT[] DEFAULT '{}',
    is_softcopy BOOLEAN DEFAULT FALSE,
    softcopy_file_url TEXT,
    softcopy_preview_url TEXT,
    page_count INT,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold', 'archived')),
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    location_name TEXT,
    view_count INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### `public.orders`
```sql
CREATE TABLE public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT UNIQUE NOT NULL,
    buyer_id UUID NOT NULL REFERENCES public.profiles(id),
    seller_id UUID NOT NULL REFERENCES public.profiles(id),
    total_amount NUMERIC(10, 2) NOT NULL,
    discount_amount NUMERIC(10, 2) DEFAULT 0,
    shipping_fee NUMERIC(10, 2) DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cod', 'esewa', 'khalti', 'wallet')),
    payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'refunded', 'failed')),
    delivery_address TEXT NOT NULL,
    delivery_phone TEXT NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### `public.messages`
```sql
CREATE TABLE public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id),
    message TEXT NOT NULL,
    attachment_url TEXT,
    is_offer BOOLEAN DEFAULT FALSE,
    offer_amount NUMERIC(10, 2),
    offer_status TEXT CHECK (offer_status IN ('pending', 'accepted', 'rejected', 'countered')),
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## 3. Database Functions & Stored Procedures (RPCs)

1. **`mk_search_books(p_search, p_category, p_condition, p_softcopy_only, p_sort, p_lat, p_lng, p_page, p_limit)`**
   - Implements full-text search, multi-faceted filtering, spatial distance calculations using the Haversine formula, and paginated return with total record counts.
2. **`mk_create_order(p_buyer_id, p_seller_id, p_book_ids, p_payment_method, p_delivery_address, p_delivery_phone)`**
   - Locks selected book rows (`SELECT ... FOR UPDATE`), ensures books are currently `available`, writes order records, marks books as `sold`/`reserved`, and ensures atomic execution.
3. **`mk_purge_account(p_user_id)`**
   - Handles GDPR/privacy account deletion requests. Anonymizes user transactions, deletes active listings, clears private chat records, and removes storage assets.
4. **`mk_get_seller_stats(p_seller_id)`**
   - Returns aggregated book sales count, average customer star rating, and active listing count.
