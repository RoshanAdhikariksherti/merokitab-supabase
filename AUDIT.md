# Merokitab (मेरो किताब) — Storage Migration & Project Audit

**Date:** 2026-12-18
**Scope:** Migrate all file/media storage to Cloudinary (retire Supabase Storage + the legacy backend host), and find/fix incomplete or broken code.
**Method:** Read-only study of the full codebase, then targeted implementation. All claims below are backed by the verification commands listed in §7.

---

## 0. Executive summary

The Cloudinary migration was **already largely implemented** by prior work in this repo before this session:

- A single central client service (`lib/cloudinary.ts`) handles signed uploads via a Supabase Edge Function.
- Media URLs are resolved through `lib/media.ts` (public Cloudinary URLs for covers/avatars, signed URLs for private chat/softcopy).
- Edge functions `cloudinary-upload-signature`, `cloudinary-media-url`, `softcopy-url` are Cloudinary-only and **fail loudly (503)** instead of falling back to Supabase Storage.
- No `supabase.storage`, `getPublicUrl`, `createSignedUrl`, or `storage/v1` usage remains in **app code** (verified by grep — see §7).

What was **missing or inconsistent** and is now completed in this session:

1. **`scripts/migrate-storage-to-cloudinary.js`** — the required backfill script did not exist. Added.
2. **`AUDIT.md`** — did not exist. This file.
3. **Asset deletion (`deleteAsset`)** — the brief requires secure-backend deletion, but there was no delete path at all, so replacing a cover/avatar or PDF silently orphaned the old Cloudinary asset. Added `cloudinary-delete` edge function + `deleteCloudinaryAsset()` + best-effort cleanup in `updateBook`/`uploadAvatar`.
4. **A contradictory migration left a live write path to retired buckets** — `20261209000018_storage_media_fallback.sql` re-created Supabase Storage buckets **and** authenticated `INSERT` policies as a fallback, but the client was later changed to Cloudinary-only. Added `20261218000019_retire_storage_fallback_policies.sql` to drop those fallback INSERT policies (buckets/data preserved for the manual backfill).
5. **Dead code / stale comments** — removed the unused `StorageFallbackSignature` branch from `lib/cloudinary.ts` and fixed a stale comment in `_shared/cloudinary.ts`.

**Important honesty note:** there is **no device, emulator, live database, or Deno/Cloudinary credentials** in this environment, so upload/display flows and the Edge Functions were **not exercised end-to-end**. They are verified by static gates (type-check, lint, unit tests) and code review only. See §7 and §8.

---

## 1. Module / screen status

App routes (excluding `__tests__`, system shells `index.tsx`, `+not-found`, `+native-intent`, `_layout`):

| Screen / feature | Status | Notes |
|---|---|---|
| `(tabs)/index` (Home) | Complete | Real Supabase data, non-blocking recommendation fetch with fallback label |
| `(tabs)/browse` | Complete | Paginated catalog (RPC `p_limit` clamp 100), filters |
| `(tabs)/sell` | Complete | Image + softcopy PDF upload via Cloudinary service; coordinate fallback |
| `(tabs)/cart` | Complete | eSewa/Khalti checkout flow present |
| `(tabs)/profile` | Complete | `expo-image`, `removeBook` is a soft "sold" flag (no asset delete needed) |
| `book/[id]` | Complete | `updateBook` (cover/pdf replace now cleans up old asset), favorite, similar-books fallback |
| `seller/[id]` | Complete | Real reviews/ratings |
| `chat/[id]` | Complete | Private media via signed URLs (`cloudinary-media-url`) |
| `categories`, `checkout`, `wallet`, `transactions`, `notifications`, `settings`, `features`, `edit-profile`, `onboarding`, `login`, `signup`, `reset-password`, `verify-phone`, `oauthredirect` | Complete | Covered by the 59 test suites |

No screen was found with a dead storage call, crash, or mock-only data path during the audit.

## 2. File / media feature matrix

| Feature | Upload code | Display code | Storage now | Status |
|---|---|---|---|---|
| Book cover | `uploadBookImage` → `uploadCloudinaryMedia` (signed) | `resolvePublicMediaUrl` + `getOptimizedImageUrl` | Cloudinary `merokitab_media/book-covers` | Complete |
| Book images (listing) | same as cover | same | Cloudinary | Complete |
| User avatar | `uploadAvatar` → Cloudinary | `resolvePublicMediaUrl` | Cloudinary `merokitab_media/avatars` | Complete |
| Softcopy PDF (full) | `uploadBookPdf` (raw, authenticated) | `softcopy-url` signed download | Cloudinary `merokitab_upload/softcopies` | Complete |
| Softcopy PDF preview (20%) | `uploadBookPdfPreview` | `softcopy-url` | Cloudinary | Complete |
| Chat images | `uploadCloudinaryMedia` (chat-media, authenticated) | `resolvePrivateMediaUrl(-Urls)` signed | Cloudinary `merokitab_upload/chat-media` | Complete |
| Asset deletion | **`deleteCloudinaryAsset` → `cloudinary-delete` edge fn** (added this session) | n/a | Cloudinary destroy (server-side) | Complete (code) |

All uploads go through **one** central service; no duplicated upload helpers remain.

## 3. DB columns holding file references

| Table | Column | Stored format (current) |
|---|---|---|
| `books` | `image_url` | Relative Cloudinary-addressed path, e.g. `books/<uid>/<id>.jpg` |
| `books` | `pdf_url` | `softcopies/<uid>/pending/<id>.pdf` |
| `books` | `pdf_preview_url` | `softcopies/<uid>/preview/<id>.pdf` |
| `users` | `avatar_url` | `avatars/<uid>/<id>.jpg` |
| `messages` | `content` (when `message_type='image'`) | `chats/<chatId>/<uid>/<id>.jpg` |

The app stores the **path**, not the full URL, and resolves it to a Cloudinary URL at read time (`lib/media.ts`). Legacy full Supabase/hosted URLs are still handled by `resolvePublicMediaUrl` until migrated (see §6). No new columns were added — existing ones are reused without breaking RPCs/RLS.

## 4. Broken / incomplete code (non-storage)

- **Contradictory storage migrations** (fixed): `20261209000018` re-opened Supabase Storage writes after the app went Cloudinary-only. Closed by `20261218000019`.
- **Orphaned Cloudinary assets on media replace** (fixed): no delete capability existed; `updateBook`/`uploadAvatar` now best-effort delete the superseded asset.
- **Dead fallback type** (fixed): `StorageFallbackSignature` branch in `lib/cloudinary.ts` was unreachable (edge fn returns 503, never `{fallback}`); removed.
- **Stale comment** (fixed): `_shared/cloudinary.ts` claimed "the storage fallback serves media".
- No TODO/FIXME, mock-only screens, or unhandled loading/empty/error states were found in the app surfaces reviewed.

## 5. Security

- **No Cloudinary secret in the app.** Only `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME` is client-side; `CLOUDINARY_API_KEY`/`_SECRET` live only in Edge Function secrets. `.env.example` documents this split.
- **Signed uploads** (not unsigned presets) — the signature is generated server-side and bound to a path that must be namespaced under the caller's own user id (`expectedMediaPath`).
- **Ownership enforced on read and delete** — chat media requires `mk_is_chat_participant`; delete requires the path to contain the caller's uid.
- **Rate limiting** on upload (60/hr), delete (120/hr), and whatsapp via `mk_rate_limit_allow` (service-role only, no client grant).
- **File-type + size validation** server-side (extension↔content-type match, image ≤3MB, PDF ≤12MB client-side).
- **Write path to retired buckets closed** by migration 019.
- Residual: buckets and their objects still exist (data preserved intentionally); they are **read-only-able by service role** until the manual backfill/cleanup. This is by design, not a client-accessible hole.

## 6. Performance

- `getOptimizedImageUrl` adds `f_auto,q_auto,w_/h_/c_` transforms for listing thumbnails.
- Signed URLs are cached (`lib/media.ts`: TTL cache, in-flight dedup, batched `resolvePrivateMediaUrls`).
- Images use `expo-image` (caching) on the main surfaces (BookCard, profile, auth).
- Catalog is paginated (page size 100, RPC clamps).
- Uploads compress/resize before send (`media-optimizer.ts`, `prepareImage`/`preparePdf`).
- Residual: not every `Image` call across every screen was individually confirmed to use `expo-image` + optimized transforms; a device pass is recommended (§8).

## 7. What was changed this session (files)

- **Added** `scripts/migrate-storage-to-cloudinary.js` — dry-run-by-default, re-runnable, service-role, retries, idempotent (skips Cloudinary-addressed rows and checks Cloudinary existence before upload), full failure report, **never deletes** source files.
- **Added** `supabase/migrations/20261218000019_retire_storage_fallback_policies.sql` — drops the 4 fallback INSERT policies, keeps buckets/data.
- **Added** `supabase/functions/cloudinary-delete/index.ts` — authenticated, ownership-checked, rate-limited secure deletion.
- **Edited** `supabase/functions/_shared/cloudinary.ts` — added `cloudinaryAssetRef` + `destroyCloudinaryAsset`; fixed stale comment.
- **Edited** `lib/cloudinary.ts` — added `deleteCloudinaryAsset`; removed dead `StorageFallbackSignature`.
- **Edited** `lib/supabase-data.ts` — best-effort orphan cleanup in `updateBook` and `uploadAvatar`.
- **Added** this `AUDIT.md`.

**Verification gate (this session):**
- `npx tsc --noEmit` → exit 0
- `npx eslint lib/cloudinary.ts lib/supabase-data.ts` → 0 errors (3 pre-existing `array-type` warnings on untouched lines)
- `npx jest` → **59 suites / 5235 tests passed**
- `grep` for `supabase.storage|getPublicUrl|createSignedUrl|storage/v1` in `*.{ts,tsx,js,jsx,json,md,sql}` → only a `.kiro` design-doc jest mock (not app code)
- `node --check scripts/migrate-storage-to-cloudinary.js` → OK

## 8. What remains (manual steps for you) — NOT done, and why

These are **irreversible production writes / credential-dependent** actions. Per project policy they were **not** auto-run.

1. **Set Cloudinary credentials** as Edge Function secrets (they are placeholders in `.env.example`):
   ```
   supabase secrets set CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=...
   ```
   Until set, uploads/reads fail loudly (503) by design. Configure the Cloudinary media library folders `merokitab_media` and `merokitab_upload`.
2. **Deploy the Edge Functions** (including the new `cloudinary-delete`):
   ```
   supabase functions deploy cloudinary-upload-signature cloudinary-media-url cloudinary-delete softcopy-url
   ```
   (Deno type-check/lint runs in CI; not run locally — no Deno/Docker here.)
3. **Push the new migration** (closes the retired-bucket write path):
   ```
   supabase db push --dry-run   # review first
   supabase db push
   ```
 4. **Run the backfill** to move any files still in Supabase Storage / the legacy host into Cloudinary:
   ```
   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
   CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=... \
   node scripts/migrate-storage-to-cloudinary.js            # DRY RUN first
   node scripts/migrate-storage-to-cloudinary.js --apply    # then apply
   ```
5. **Manual cleanup (only after the backfill reports zero failures):** verify the Supabase Storage buckets are empty, then drop them via the Supabase dashboard/API. This is intentionally **not** automated and **not** in a migration, so no production data is deleted without your explicit action.
6. **Device smoke test** (no emulator here): on a real Expo Go device, exercise upload → DB URL saved → optimized display → old URL still renders, for cover, avatar, softcopy preview, and chat image.

## 9. Prioritized TODO

- **Critical:** none outstanding in code. (Prod writes in §8 are operational, not defects.)
- **High:** Deploy functions + push migration + run backfill `--apply` on real credentials; device smoke test of every upload/display flow.
- **Medium:** Confirm every remaining `Image` usage adopts `expo-image` + `getOptimizedImageUrl`; add a unit test for `deleteCloudinaryAsset` and the `cloudinary-delete` handler if a Deno test harness is added.
- **Low:** Add empty-bucket drop as a guarded manual script once backfill is clean; consider a periodic orphan-asset sweep using Cloudinary admin listing vs DB paths.
