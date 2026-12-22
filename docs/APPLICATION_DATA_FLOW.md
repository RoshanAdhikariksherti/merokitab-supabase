# MeroKitab — Application Data Flow

This document maps the real execution and data flows across the mobile client, Supabase database, Cloudinary media, and push notifications.

---

## 1. Authentication Lifecycle Flow

```
[User submits Login]
        │
        ▼
[supabase.auth.signInWithPassword]
        │
        ├──> [Supabase Auth Server verifies hash]
        │           │
        │           ├── (Success) ──> Returns JWT Access Token + Refresh Token
        │           │                         │
        │           │                         ▼
        │           │              [expo-secure-store]
        │           │              (Stores tokens encrypted)
        │           │                         │
        │           │                         ▼
        │           │              [AppContext sets session & profile]
        │           │                         │
        │           │                         ▼
        │           │              [Root Navigator redirects to (tabs)]
        │           │
        │           └── (Failure) ──> Displays error alert on screen
```

---

## 2. Book Discovery & Catalog Paging Flow

```
[User opens Browse Screen]
        │
        ▼
[Check Local Catalog Cache (catalog-cache.ts)]
        │
   (Cache Hit) ──> Render instant catalog preview (cold start < 100ms)
        │
        ▼
[lib/supabase-data.ts: getBooks(page=1, limit=100, filters)]
        │
        ▼
[Supabase RPC: mk_search_books]
        │
        ├── Executes PostgreSQL search across title, author, category
        ├── Applies spatial distance ordering if GPS provided
        │
        ▼
[Returns rows + total_count]
        │
        ▼
[lib/catalog-pagination.ts: mergeCatalogPages]
        │
        ├── Deduplicates listings by unique id
        ├── Preserves card identity (prevents re-renders)
        └── Writes to local cache (12-hour TTL)
        │
        ▼
[Render FlatList with onEndReached paging trigger]
```

---

## 3. Book Listing Creation & Media Upload Flow

```
[User completes Sell Form & taps "Publish Listing"]
        │
        ▼
[submitInFlightRef.current Lock Checked] (Stops double-tap submissions)
        │
        ▼
[lib/media-optimizer.ts: optimizeImageForUpload]
        │
        ├── Scales down to max 1200x1200px
        └── Compresses to JPEG quality 0.8
        │
        ▼
[Supabase Edge Function signs the Cloudinary upload]
        │
        ▼
[Upload directly to Cloudinary; keep the stable media path in PostgreSQL]
        │
        ▼
[Supabase RPC / Query: insert into public.books]
        │
        ├── Validates required fields & seller ID
        ├── Triggers audit log and timestamp update
        └── PostgreSQL WAL fires Realtime event
        │
        ▼
[All active client apps receive Realtime broadcast (coalesced 8s refetch)]
```

---

## 4. Order Checkout & Transaction Flow

```
[Buyer taps "Place Order" on Checkout Screen]
        │
        ▼
[paymentInFlightRef Lock Checked]
        │
        ▼
[Supabase RPC: mk_create_order]
        │
        ├── BEGIN TRANSACTION (Serializable isolation)
        ├── Check book status: WHERE id = book_id AND status = 'available' FOR UPDATE
        │     │
        │     ├── (Already Sold) ──> ROLLBACK, Return "Book no longer available"
        │     │
        │     └── (Available)
        │           ├── UPDATE books SET status = 'reserved' / 'sold'
        │           ├── INSERT INTO orders (...)
        │           ├── INSERT INTO order_items (...)
        │           └── Deduct wallet points / log payment record
        ├── COMMIT TRANSACTION
        │
        ▼
[Order Success Modal] ──> Buyer can view receipt or track delivery
        │
        ▼
[Push Notification sent to Seller Device via FCM]
```

---

## 5. Realtime Chat & Negotiation Flow

```
[Buyer types message & taps Send]
        │
        ▼
[Optimistic Message added to screen FlatList immediately]
        │
        ▼
[supabase.from('messages').insert]
        │
        ▼
[PostgreSQL RLS verifies sender_id = auth.uid() AND user is participant]
        │
        ▼
[PostgreSQL WAL streams INSERT to Supabase Realtime Channel]
        │
        ▼
[Seller's app receives Realtime payload in background/foreground]
        │
        ▼
[Seller chat UI appends message, plays incoming chime, fires FCM push]
```
