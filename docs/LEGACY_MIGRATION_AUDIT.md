# MeroKitab — Legacy Migration Audit

## 1. Migration Background

MeroKitab originally existed as a dual-tier monolith comprising a Node.js/Express server (`server/index.ts`) paired with an Expo mobile client. The backend relied on:
- Custom Express routes for authentication, books, orders, and chats.
- Azure Blob Storage SDK (`@azure/storage-blob`) for cover photo storage.
- Socket.io for realtime buyer-seller chat.
- Standalone Redis for token revocation and rate limiting.

### Migration Objective
Migrate the application backend onto **Supabase BaaS** (PostgreSQL, Supabase Auth, Supabase Realtime, and Edge Functions), with Cloudinary handling media files.

---

## 2. Migration Audit Findings

| Component | Legacy Implementation | Current Supabase Replacement | Status | Evidence / Verification |
|---|---|---|---|---|
| **Database** | Custom PostgreSQL via `pg` pool | Supabase PostgreSQL + PostgREST | 100% Migrated | All DB access runs via `supabase-js` or RPCs. No `server/database.ts` dependencies remain. |
| **Authentication**| Custom bcrypt + JWT in Express | Supabase Auth (GoTrue) | 100% Migrated | Replaced in `lib/supabase-auth.ts`. Passwords and OAuth tokens handled by Supabase. |
| **File Storage** | Azure Blob Storage | Cloudinary (`book-covers`, `avatars`, `softcopies`, `chat-media`) | Migrated in app code | Uploads use short-lived signatures from Supabase Edge Functions. Existing files transfer with `scripts/migrate-supabase-storage-to-cloudinary.mjs`. |
| **Realtime Chat** | Socket.io Node server | Supabase Realtime Channels | 100% Migrated | Replaced with PostgreSQL WAL replication in `lib/realtime-chat.ts`. |
| **Search Engine** | In-memory JavaScript filtering | `mk_search_books` PostgreSQL FTS + RPC | 100% Migrated | Database-driven indexing and pagination. |
| **Dead Files** | `server/` directory, `back/` | Deleted | Verified Clean | All unreferenced legacy server files removed from repository. |

---

## 3. Dependency Cleanup

1. Removed legacy packages:
   - `socket.io`, `socket.io-client`
   - `@azure/storage-blob`
   - `express`, `cors`, `cookie-parser`
   - `ioredis`
2. All client communication strictly routes to:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
3. Zero zombie network calls to `localhost:3000` or legacy backend API endpoints.
