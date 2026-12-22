# MeroKitab — System Architecture

```
                  +-------------------------------------------------------+
                  |                  MeroKitab Mobile App                 |
                  |         (React Native 0.86 + Expo SDK 57 + TS)        |
                  +-------------------------------------------------------+
                                              |
                     +------------------------+------------------------+
                     |                        |                        |
             HTTPS / REST (RPC)      WebSocket (Realtime)    Signed HTTPS upload
                     |                        |                        |
                     v                        v                        v
         +-----------------------+ +-----------------------+ +-----------------------+
         |     PostgREST API     | |   Supabase Realtime   | |     Cloudinary        |
         | (Schema & RPC Engine) | | (Postgres WAL stream) | | (Public/Private Media)|
         +-----------------------+ +-----------------------+ +-----------------------+
                     \                        |                        /
                      \                       |                       /
                       v                      v                      v
                  +-------------------------------------------------------+
                  |                 PostgreSQL Database                   |
                  |  - Row Level Security (RLS) on all tables             |
                  |  - SECURITY DEFINER RPCs for business transactions    |
                  |  - Triggers for timestamps, search, and badges        |
                  +-------------------------------------------------------+
```

---

## 1. Architectural Principles

1. **Client-Thick, Server-Authoritative:**
   - The React Native mobile app handles rich UI, offline caching, media compression, form validation, and animations.
   - All critical business invariants (e.g., wallet point deductions, order creation, listing state transitions, single-copy purchase guarantee) execute inside PostgreSQL `SECURITY DEFINER` functions or Edge Functions to eliminate client spoofing.
2. **Zero Insecure Endpoints:**
   - Obsolete Express backend routes have been fully retired and replaced by native Supabase PostgREST endpoints and RPCs.
   - Every single table enforces PostgreSQL Row Level Security (RLS). Anonymous queries cannot access private user data or unauthorized chat messages.
3. **Optimistic UI with Background Synchronization:**
   - Chat messages and cart actions reflect instantaneously on device with optimistic updates.
   - Failed operations automatically roll back with user-facing alerts.

---

## 2. Component Boundaries

### Mobile Client Layer
- **Expo Router (`app/`):** File-based routing providing tab navigation, nested dynamic routes (`/book/[id]`, `/chat/[id]`, `/seller/[id]`), and deep linking.
- **Application Context (`context/AppContext.tsx`):** Single source of truth for user session, active cart, unread notifications, live chat rosters, and theme settings.
- **Service & Utility Modules (`lib/`):** Encapsulated, decoupled helpers for:
  - `supabase-data.ts`: PostgREST and RPC abstraction with standard 20-second timeout racing.
  - `catalog-pagination.ts`: Paging merge rules, deduplication, and page window bounding.
  - `catalog-cache.ts`: 12-hour offline LRU disk cache for instantaneous cold start.
  - `wallet-points.ts`: Promise-serialized wallet operations preventing race conditions.
  - `media-optimizer.ts`: Client-side image/PDF compression before Cloudinary uploads.
  - `cloudinary.ts`: Authenticated upload signatures and media upload requests.

### Backend Layer (Supabase and Cloudinary)
- **Supabase Auth:** Handles JWT generation, refresh tokens, session invalidation, and password hashing.
- **Supabase PostgreSQL:**
  - 106 indexed fields across all relational queries.
  - Full-Text Search (FTS) indices using `to_tsvector('simple', ...)` for Nepali and English book titles.
- **Cloudinary:**
  - Public delivery for book covers and user avatars.
  - Authenticated delivery for chat images and PDFs.
  - Supabase Edge Functions authorize uploads and issue expiring private download URLs.
- **Supabase Realtime:**
  - PostgreSQL Logical Replication streaming `INSERT` and `UPDATE` events to client channels.
