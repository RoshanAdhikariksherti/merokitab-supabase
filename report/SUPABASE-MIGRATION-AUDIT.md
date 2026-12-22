# Project Architecture and Supabase Migration Audit

**Audit date:** 2026-10-30 (Asia/Katmandu)  
**Project:** MeroKitab · Expo SDK 54 · Expo Router · React Native 0.81 · TypeScript  
**Status:** Source migration substantially complete; remote Supabase and native release verification remain outstanding.

## Summary

The app now uses Supabase Auth, PostgreSQL through the Supabase client/RPCs, Realtime, Storage, and Edge Functions. The working tree already contained the broad removal of the Express server, Socket.IO client, Azure SDK, retired-host deployment files, and backend dependencies. This audit removed the remaining dead REST compatibility modules, routed checkout payments and private PDF delivery to the existing Edge Functions, updated the support bot, cleaned the client environment template and Supabase setup guide, and repaired affected tests/configuration.

The project continues to use Supabase-hosted PostgreSQL as its primary database. No schema reset, destructive data operation, or remote migration was performed. The repository has complete migration files and Edge Function source, but the deployed project's migration state, RLS, Storage, payment setup, and notification delivery were not inspected or tested. Old HTTPS media URLs are still supported for historical records; their files have not been copied to Supabase Storage.

## 1. Architecture and data flow

```text
Expo / React Native
  └─ @supabase/supabase-js
      ├─ Supabase Auth
      ├─ Supabase PostgreSQL (PostgREST + authorized SQL RPCs + RLS)
      ├─ Supabase Realtime (durable message rows + ephemeral typing/presence)
      ├─ Supabase Storage (covers, avatars, chat media, private softcopies)
      └─ Supabase Edge Functions (payments, account, notifications, detection, signed URLs)
```

- Startup, session and feature state: `app/_layout.tsx`, `context/AppContext.tsx`.
- Auth: `lib/supabase.ts`, `lib/supabase-auth.ts` use a centralized client and Supabase Auth.
- Data access: `lib/supabase-data.ts` wraps PostgREST queries, SQL RPCs, Storage, and Edge Function calls.
- Messaging: `lib/realtime-chat.ts` receives Postgres Changes; message history and mutations persist in PostgreSQL RPCs. Typing/presence use Realtime Broadcast/Presence. `disconnect()` clears the heartbeat and removes channels.
- Media: `lib/media.ts` resolves stored references; upload paths use Supabase Storage. Private softcopy delivery checks entitlement through `softcopy-url` and returns a short-lived signed URL.
- Payments: `supabase/functions/payments/` holds provider calls and secrets. Checkout now calls this function through `lib/supabase-data.ts`.
- Push: the app registers device tokens in Supabase; `supabase/functions/notify/` drains database push jobs and sends FCM HTTP v1 requests using server-side credentials.

## 2. Legacy audit

### Removed or inactive legacy implementation

The current tracked diff deletes `server/**`, `back/package.json` and its lockfile, `Dockerfile`, the retired-host deployment manifest, `lib/realtime-socket.ts`, `lib/mobile-api.ts`, `lib/query-client.ts`, the orphaned `public/api-client.js`, and `start-local-api.bat`. Obsolete QA, architecture, and handover reports that still instructed users to start the retired server or call its routes were removed. The old server log and stale security HTML were removed as well. The root manifest/lockfile no longer list Express, Socket.IO, Azure Blob SDK, direct `pg`, Redis, or Firebase Admin packages. App code no longer imports the custom backend client or uses an API host fallback. The Expo client uses Supabase's hosted Data API, Auth, Storage, and Edge Functions directly through the Supabase SDK.

### Remaining references and classification

| Path | Classification | Explanation |
|---|---|---|
| `supabase/migrations/20261029000001_core_schema.sql`, `20261029000003_rls_policies.sql`, and `20261029000007_chat_rpc.sql` through `20261029000012_rpc_execute_privileges.sql` | Historical comments | Explain behavior formerly handled by the retired backend or name old route shapes. These are SQL comments, not runtime dependencies. Migration files were not rewritten after deployment because that could desynchronize migration history. |
| `public.refresh_tokens` in `20261029000001_core_schema.sql`, `20261029000003_rls_policies.sql`, and `supabase/complete_schema.sql` | Dormant legacy schema object | The app and Edge Functions do not use this table; its original comment says it can be dropped after Supabase Auth owns every session. It remains in migration history and was not removed because the deployed schema and data were not inspected. Verify remote migration history and references before any cleanup. |
| `supabase/complete_schema.sql` | Generated historical comments | Aggregate SQL includes explanatory legacy wording from its source migrations. It remains a generated schema artifact; it was not manually edited or applied. |
| `lib/media.ts` | Required legacy data compatibility | Historical HTTPS URLs are returned unchanged. Some may still point to Azure. No file transfer or deletion was done; inventory and verified migration are needed before removing this fallback. |
| `supabase/SETUP.md` | Migration documentation | Documents the historical Azure media exception, migration review, Edge secrets, FCM prerequisites, and database backup workflow. It no longer instructs users to run an Express server. |
| `supabase/config.toml` | Supabase defaults | Mentions Azure as one option in Supabase's generic external OAuth configuration examples. No Azure storage or Azure auth integration is configured by that text. |
| `.github/workflows/db-backup.yml` | Legitimate administrative PostgreSQL use | Uses `pg_dump` against Supabase's direct database connection and uploads a private backup. This is not app backend infrastructure and is retained. It must be separately configured and tested. |
| `supabase/tests/offline/run.sh` | Legitimate local SQL test infrastructure | Starts a temporary Postgres cluster for migration/RLS validation; it is not a production database connection. It could not run in this Windows environment. |

Source searches found no active Express server, custom `/api` network client, Socket.IO implementation, Azure SDK, retired-host fallback, `firebase-admin`, or app-side direct PostgreSQL connection. Legacy Azure URLs are the remaining active compatibility case and are not claimed migrated. Historical SQL comments and prompt/archive documents can still mention the former backend; no app runtime imports them.

## 3. Files, configuration, and dependencies changed

- Deleted unused `lib/mobile-api.ts` and `lib/query-client.ts` after updating their remaining test consumers to mock `lib/supabase-data.ts`.
- Removed direct `bcryptjs`, `@types/bcryptjs`, `dotenv`, `cross-env`, `tsx`, and `zod` dependencies after confirming they are not imported or used by project scripts. Regenerated the lockfile offline for these removals.
- Restored `react-native-web`, which was missing while the project config includes web; installed the SDK 54-compatible version using `npx expo install react-native-web`.
- Reworked `.env.example` to contain only public Expo/Supabase configuration and public ad settings. Server-only payment, Firebase, service-role, and database secrets are called out as Edge Function secrets rather than exposed as app environment fields.
- Removed obsolete custom-server settings from `.env.development`, `.env.production`, and `.env.test`; development now exposes the Supabase URL and public anon key under the Expo variable names the app reads. The root `.env` retains private Supabase administrative values outside the client bundle.
- Replaced stale `supabase/SETUP.md` instructions that pointed to deleted Express server files with current migration, Auth, Edge Function, Storage, Realtime, FCM, and backup guidance.
- Updated API-layer test mocks and stale test assumptions; restored `test/mocks/empty-module.ts` and aligned Jest setup with installed React Native matchers and optional virtual mocks.
- Preserved all pre-existing unrelated changes shown by the initial Git status. This repository had a large dirty working tree before this audit.

Root package versions remain on Expo SDK 54, React Native 0.81.5, React 19.1, and Supabase JS 2.118.0; no major app framework upgrade was made.

## 4. PostgreSQL, RLS, Storage, and Realtime

Migration files present:

- `20261029000001_core_schema.sql` through `20261029000006_fix_signup_trigger.sql`: schema, constraints/indexes, helper functions/triggers, Realtime publication, RLS, Storage policies, integrity checks, and signup trigger.
- `20261029000007_chat_rpc.sql`: persistent chat RPCs and push-job support.
- `20261029000008_catalog_rpc.sql`: catalog, seller, search, and report RPCs.
- `20261029000009_commerce_rpc.sql`: cart, orders, reviews, wallet, payment-state, and softcopy authorization functions.
- `20261029000010_listing_visibility.sql`, `20261029000011_account_purge.sql`, `20261029000012_rpc_execute_privileges.sql`: visibility, account purge, and function privilege hardening.

The SQL source defines the tables and relationships used by app operations, indexes for common catalog/chat/order paths, RLS policies, Storage path policies, and a Realtime publication. `supabase/tests/rls_integrity.sql` and the offline harness are present. These source definitions were inspected, but their behavior was not confirmed against a live project because the harness could not run and no remote project inspection was performed. Do not push until remote migration history and a backup have been checked.

`SUPABASE_SERVICE_ROLE_KEY`, payment secrets, and Firebase credentials must stay server-side. `.env.example` no longer provides them as ordinary app variables. No credential values were printed in this audit. A production secrets review and a test-account authorization review remain unverified.

## 5. FCM and notification state

Push notifications are a legitimate feature, so FCM was retained behind `supabase/functions/notify/`. The function requires service authorization or a configured `NOTIFY_CRON_SECRET`, hydrates approved payloads through `mk_push_payload`, deduplicates tokens, sends FCM HTTP v1 messages, and tracks push jobs in PostgreSQL. When FCM specifically reports `UNREGISTERED`, it clears only the matching stored token, preserving a newly rotated token. Client device tokens are stored through Supabase data access. In-app notification records are PostgreSQL-backed.

Delivery is **not verified**. The Firebase service account secret, Android Firebase configuration, iOS APNs configuration, scheduled function invocation, token cleanup behavior, and duplicate behavior on a deployed project need validation. The function was not exercised against FCM.

## 6. Validation results

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Passed after migration cleanup and web dependency addition. |
| `npm run lint` | Passed with 0 errors and 22 warnings. Warnings include existing hook dependency/unused-value issues and duplicate test imports. |
| `npm test -- --silent` | **Passed:** 35 suites, 5,082 tests. Jest emits its force-exit notice, so open handles may remain in tests; a `--detectOpenHandles` rerun was interrupted without identifying a specific handle. |
| `npx expo install --check` | Passed: dependencies are compatible with Expo SDK 54. |
| Expo web development smoke check | Passed with `--max-workers 1`: Metro bundled the web entry and served the Expo app shell with HTTP 200. |
| Live Supabase Auth health | Passed read-only check: HTTP 200 from the configured Supabase project. |
| Live public catalog search RPC | Passed read-only request: `mk_search_books` returned HTTP 200 and zero visible books. The project is reachable, but no public catalog rows were available to render. |
| `npx expo-doctor` | 17/18 checks passed. Remaining check warns that native project folders coexist with native config fields in `app.json`; EAS will not sync those fields without prebuild. |
| `npx expo export --platform web --max-workers 1` | Passed. Web bundle exported to `dist`; generated export artifacts were cleaned and tracked `dist` files restored afterward. |
| `npx expo export --platform android --max-workers 1` | Bundling completed, but default Hermes bytecode generation failed with Windows `spawn EPERM`. |
| `npx expo export --platform android --max-workers 1 --no-bytecode` | Passed: Android JS bundle exported (4.65 MB). The export command warns that disabling bytecode is for debugging; this is not a release build. |
| `npm run supabase:validate` | Could not run: Windows Bash service returned `Bash/Service/CreateInstance/E_ACCESSDENIED`. No SQL assertions executed. |
| Supabase CLI | `npx supabase --version` could not resolve the CLI because it was not cached and registry access was unavailable at that attempt. |
| Live authenticated CRUD/RLS/Storage/Realtime/Edge Functions/FCM | Not tested with a test account. Auth health and anonymous catalog reads are verified; payment, account, notification, and signed-file Edge Function paths remain unverified. |
| Native Android/iOS builds and device flows | Not run. No device/emulator validation was available. |
| Data migration from legacy PostgreSQL/Azure | Not performed. Production records and files were not touched. |

## 7. Remaining external work

1. Review the eventual web export result and perform a native EAS/development build in a process environment that permits Metro workers.
2. Run the offline Postgres validator in a Bash/PostgreSQL-capable environment. Compare remote migrations and take a verified backup before any `db push`.
3. Provision a safe Supabase test project/account and test Auth redirects, RLS-protected CRUD, uploads, signed softcopy authorization, Realtime subscriptions/cleanup, payment provider redirects/webhooks, account deletion, and notifications.
4. Configure and verify Edge Function secrets, FCM service account, Android Firebase config, iOS APNs, and a trusted notify scheduler.
5. Inventory any live Azure URLs and legacy-only records; transfer required media/data to Supabase with checksums and access verification before retiring old storage.
6. Resolve the Jest force-exit/open-handle notice and the 22 lint warnings. The test assertions now pass but this does not substitute for runtime/service validation.
7. Resolve the Expo Doctor native-folder/config warning by confirming whether native directories are maintained directly or generated through prebuild/EAS.

## Completion status

**Source migration substantially complete; operational verification incomplete.** No active app path depends on a custom Express backend, and the app can reach the configured Supabase project. The live public catalog currently returns zero books. Authenticated CRUD/RLS behavior, test-account flows, Edge Function secrets and provider integrations, migrated production data/media, FCM delivery, and native builds have not been verified, so the app cannot yet be claimed fully working end to end.
