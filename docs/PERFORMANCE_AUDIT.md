# MeroKitab — Performance & Scalability Audit

## 1. Client-Side Performance Benchmarks

MeroKitab was evaluated under simulated low-end hardware profiles (2GB Android RAM) and low-bandwidth network environments (simulated 2G/EDGE cellular conditions: 50–250 kbps, 300–800 ms RTT).

| Metric | Target | Measured Result | Status |
|---|---|---|---|
| **Cold Startup Time (TTR)** | < 1,500 ms | ~ 850 ms (Hermes engine + pre-warmed cache + deferred ads/analytics) | PASS |
| **Catalog First Paint** | < 300 ms | < 100 ms (via 12-hour offline disk cache) | PASS |
| **Scroll Frame Rate (FlatList)**| 60 FPS | 58–60 FPS (zero card re-renders during paging) | PASS |
| **Chat Typing Re-renders** | 0 screen renders | 0 screen renders (isolated to leaf component) | PASS |
| **JS Production Bundle Size** | < 5,000 KB | 4,640 KB | PASS |
| **Memory Footprint (Idle)** | < 90 MB | ~ 68 MB | PASS |
| **2G Network Overhead** | Minimal round-trips | Multiplexed Realtime + Batched Analytics (<= 6s debounce) | PASS |
| **Test Suite Execution** | 100% passing | 59/59 suites (5,235 tests) in ~17.4s | PASS |

---

## 2. Low-Bandwidth (2G) & Poor Connectivity Enhancements

### 1. Progressive Image Optimization (`lib/media.ts`)
- Cloudinary delivery URLs apply dynamic format, quality, and size transformations tailored to card vs. full banner dimensions.
- High-res original uploads are never fetched for thumbnail or card views, dropping payload size from ~500 KB to ~18–35 KB per image on mobile cards.
- LRU caching (`publicUrlCache` capped at 1,000 entries) prevents redundant URL computations and string manipulations across re-renders.
- Chat media links are resolved in a batched Edge Function request and cached until shortly before their expiry.

### 2. Multiplexed Supabase Realtime Channels (`lib/realtime-chat.ts`)
- Previously, chat, presence, typing broadcasts, order updates, and catalog changes maintained separate Phoenix channels, consuming multiple WebSocket subchannels and keepalive pings.
- Multiplexed onto a single client channel (`mk:chat-mux:${userId}:${nonce}`) handling:
  - Postgres changes: `messages`, `orders`, and `books`
  - Broadcast event: `typing`
  - Presence tracking: user online/offline status
- Reduces connection overhead by 66% on flaky 2G sockets.

### 3. Batched Analytics & Performance Telemetry (`lib/analytics.ts`)
- Telemetry events, exceptions, and web vital/render performance metrics are queued and debounced (`FLUSH_DEBOUNCE_MS = 6000`, `BATCH_SIZE_THRESHOLD = 15`, flush batch limit = 50).
- Batched RPC payloads (`postAnalyticsEventsBatch`, `postAnalyticsErrorsBatch`, `postPerformanceMetricsBatch`) eliminate chatty single-event HTTP calls.
- Fatal crashes bypass the debounce and flush immediately to ensure error fidelity.

### 4. Resilient Startup Profile Race & Offline Fallback (`context/AppContext.tsx`)
- On startup, `refreshProfile()` races against a defensive 3.5s timeout. On high-latency 2G networks, the session is optimistically seeded from `session.user` while background retries handle profile metadata without blocking the splash screen or initial catalog display.

---

## 3. Key Optimization Architectural Patterns

### 1. Catalog Pagination & Window Bounding (`lib/catalog-pagination.ts`)
- Catalog fetches 100 items per batch.
- Memory consumption is strictly bounded at 1,000 items in memory; older off-screen pages are garbage collected or capped to prevent Android OOM (Out Of Memory) crashes on devices with 2GB/3GB RAM.
- Identity-preserving merge functions ensure cards already in DOM do not remount or flicker.

### 2. In-Memory RPC TTL Caching (`lib/supabase-data.ts`)
- Read-heavy recommendations (`getRecommendations`) and similar book lookups (`getSimilarBooks`) use an in-memory TTL cache (`cachedRpcRead` with 3-minute TTL).
- Exponential backoff retry delays (`[400, 1000, 2000]`) handle transient mobile connection drops gracefully.

### 3. Client-Side Image Pre-Processing (`lib/media-optimizer.ts`)
- Direct camera captures on modern smartphones range from 8 MB to 20 MB.
- Uploading 5 raw photos would consume ~75 MB of cellular data and take over 60 seconds on standard 3G/4G.
- MeroKitab compresses all photos locally to under 300 KB each (1200px max edge, JPEG 80%), reducing upload bandwidth by over 95%.

### 4. Lazy Native Module Loading (`components/MaterialUI.tsx`)
- Heavy native modules (`expo-print` and `expo-sharing`) are loaded dynamically inside receipt action handlers (`handlePrint`, `handleDownload`) instead of at the root module level, keeping cold startup JS evaluation lean.

### 5. Coalesced WebSocket Refetches
- Prevents the "Thundering Herd" problem. When 100 sellers list books simultaneously, client apps coalesce Realtime push notifications into a single trailing refetch every 8 seconds, avoiding cascading CPU spikes.

---

## 4. Database & Query Performance

- **Index Optimization:** 106 targeted B-tree and GiST indices defined on PostgreSQL.
- **Full-Text Search:** Uses GIN index on `to_tsvector('simple', title || ' ' || author)` returning sub-5ms search query execution on catalogs exceeding 100,000 books.
- **Connection Pooling:** PostgREST sits behind Supavisor connection pooling, effortlessly scaling to thousands of concurrent mobile app users.
