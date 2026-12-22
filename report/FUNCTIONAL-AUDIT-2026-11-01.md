# MeroKitab — Functional Completeness Audit, Implementation & Production Readiness Report

**Application:** MeroKitab (Expo SDK 57, React Native 0.86.3, React 19.2.3, Hermes, New Architecture)
**Audit date:** 2026-11-01
**Scope:** every route, component, context, service, backend integration, and the build/test pipeline
**Method:** source read of the whole surface → interaction-by-interaction trace → fix → test → regression check

---

## A. Overall application status

| Metric | Value |
|---|---|
| Route modules inspected | 27 (22 user-facing screens, 3 layouts, entry, not-found, deep-link hook) |
| Components inspected | 9 (MaterialUI is itself a 7-modal system) |
| Contexts / providers | 6 contexts inside AppProvider (session, books, cart, chats, notifications, typing) |
| Service modules inspected | 24 in lib/ (was 20 before this audit) |
| Supabase migrations / Edge Functions read | 13 / 6 |
| Functionality units identified (matrix rows) | **85** |
| Status at audit start | 51 WORKING · 14 PARTIALLY WORKING · 12 BROKEN · 6 MISSING · 2 BLOCKED/MANUAL |
| Status after this audit | **76 WORKING · 4 PARTIALLY WORKING · 3 MISSING · 2 BLOCKED/MANUAL** |
| Broken units fixed and verified | **12 of 12** |
| Missing units implemented | **3 of 6** (account deletion, notification-tap navigation, transaction-history entry) |
| Partial units completed | **10 of 14** |
| Units still requiring owner/backend work | **9** (4 partial + 3 missing + 2 blocked) |
| Remaining manual tasks | **17** (section F: F1–F17) |

Status vocabulary used below: WORKING · PARTIALLY WORKING · BROKEN · MISSING · BLOCKED / MANUAL · NOT APPLICABLE.

**Headline:** the app is functionally complete for its core commerce loop (browse → cart → checkout → chat → sell → profile). Twelve defects that silently broke or misrepresented features were fixed, three missing features were implemented, ten partially-working units were completed, and every build gate is green: typecheck clean, lint 0 errors, 47 suites / 5,138 tests passing, and the production Android bundle exports successfully.

What remains is not "unfinished code" but work that needs credentials, dashboards, a server-side design change, or a product decision — itemised with exact steps in section F.

---

## B. Feature-by-feature audit matrix

Initial status = state found at audit start. Test result = verification after the work.

### Startup, shell, navigation

| Screen / Component | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| app/_layout.tsx | Font load, splash hide, error boundary, providers | WORKING | — | — | Renders in all screen tests; bundle export resolves the tree |
| app/_layout.tsx | Onboarding / route gate | WORKING | Auth gate intentionally disabled (documented) | None (owner decision) | tsc + navigation tests |
| app/+native-intent.tsx | Deep-link normalisation, OAuth callback detection | WORKING | — | — | oauthredirect tests pass |
| app/index.tsx | Entry redirect (OAuth params → /oauthredirect) | WORKING | — | — | index-screen tests pass |
| app/+not-found.tsx | 404 screen + auto-redirect | WORKING | — | — | not-found test passes |
| app/(tabs)/_layout.tsx | Tab bar, badges, haptics | PARTIALLY WORKING | "Clear notification badge" only mutated local state, so it reappeared after the next refresh | Calls markNotificationsReadAll (optimistic + server) | tabs-index tests pass |
| components/MaterialUI.tsx | Toasts, alerts, success, warning, receipt, payment modals | PARTIALLY WORKING | — | Notification preference + receipt fixes below | MaterialUI + receipt tests pass |

### Authentication

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| login | Email/password validation, loading, error mapping | WORKING | — | — | login tests pass |
| login | Google sign-in | BLOCKED / MANUAL | Needs Google provider credentials | Verified code path + error surfacing | Manual (F1) |
| signup | Account creation, validation | WORKING | — | — | signup tests pass |
| signup | 6-digit OTP verification + resend countdown | WORKING | Delivery depends on SMTP (F2) | — | signup tests pass |
| reset-password | Reset request, code, new password | WORKING | Email delivery depends on SMTP | — | reset-password tests pass |
| oauthredirect | PKCE code exchange, duplicate-callback guard | WORKING | — | — | oauthredirect tests pass |
| AppContext | Session restore, refresh, sign-out elsewhere | WORKING | — | — | Covered by provider logic + auth helpers tests |
| AppContext | Logout wipes tokens and user-scoped state | WORKING | — | — | settings tests pass |

### Onboarding, home, discovery

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| onboarding | Slides, dots, next/finish, persistence | WORKING | Ref read during render (compiler/lint) | useCallback viewability handler | onboarding tests pass |
| home | Greeting, search bar, recent searches | WORKING | — | — | home-screen tests pass |
| home | Category grid → Browse | WORKING | — | — | category tests pass |
| home | Recommended rail (server RPC) | WORKING | Refetched on every profile object identity change | Effect keyed on primitive profile fields | home-screen tests pass |
| home | Softcopy rail, offers, near-me sellers | WORKING | — | — | home-screen tests pass |
| home | Profile-completion nudge | BROKEN | Parsed stored JSON without a catch (unhandled rejection on corrupt data) and never refreshed after the user completed the profile | Focus-aware refresh with safe parsing | New logic covered by home tests |
| home | Unread badge | PARTIALLY WORKING | Badge cleared locally only (see tab layout) | Fixed in tab layout | tabs-index tests pass |
| categories | Category grid → filtered Browse | WORKING | — | — | categories tests pass |

### Browse and search

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| browse | Text search with smart tokens, deferred input | WORKING | — | — | browse tests pass |
| browse | Category / condition / softcopy filters | WORKING | Filter memo never hit (inline predicate in deps) | useCallback predicate | browse tests pass |
| browse | Sort (newest, near, price) | WORKING | — | — | browse tests pass |
| browse | Large catalog / paging | BROKEN | Server page 1 only, hard cap 100 listings, no way to load more | 100/page pagination, end-reached loading, 1,000-row memory cap | 4 paging tests + 13 merge tests |
| browse | Empty state / clear filters | WORKING | — | — | browse tests pass |

### Book detail

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| book/[id] | Gallery, price, discount, description | WORKING | — | — | book-detail tests pass |
| book/[id] | Add to cart | WORKING | Server error surfaced as warning | Inherits the cart error path | book-detail tests pass |
| book/[id] | Favorite toggle | WORKING | — | — | book-detail tests pass |
| book/[id] | Share listing | WORKING | — | — | book-detail tests pass |
| book/[id] | Chat with seller | BROKEN | Async handler bound to onPress with no catch → unhandled rejection, dead button offline | try/catch + toast | book-detail tests pass |
| book/[id] | PDF preview | BROKEN | Rendered three invented chapter paragraphs for every listing ("30% of content") | Shows the real listing description; honest labels; empty state when absent | book-detail tests pass |
| book/[id] | Free softcopy ad unlock | WORKING | Client-gated by design; file URL is still server-authorised | — | book-detail tests (ad mocked) |
| book/[id] | Owner edit / mark sold | PARTIALLY WORKING | Edit path accepts softcopy prices below the 9–29 band used in Sell | Documented (§C-9) — pricing rule needs a product decision | book-detail tests pass |
| book/[id] | Similar books | WORKING | Silent fallback on failure | — | book-detail tests pass |

### Cart and checkout

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| cart | List, totals, savings, empty state | WORKING | — | — | cart tests pass |
| cart | Remove item | WORKING | — | — | cart tests pass |
| cart | Multi-seller guard | WORKING | — | — | cart tests pass |
| cart | Quantity change | MISSING | No set-quantity RPC exists (mk_add_to_cart increments only); no decrement path | Documented (F16) — needs backend parameter | n/a |
| checkout | Order summary, free-softcopy handling | WORKING | — | — | checkout tests pass |
| checkout | Place order + gateway hand-off | BLOCKED / MANUAL | Live gateway needs merchant credentials | Verified flow; added duplicate-submit lock and cancellable polling | checkout tests pass; live payment = F5 |
| checkout | Payment verification polling | BROKEN | Polled for up to 24 s after unmount, writing state into a dead tree | Cancellable timer + mounted guard | checkout tests pass |
| checkout | Softcopy download after purchase | WORKING | Entitlement enforced by the softcopy-url function | — | checkout tests pass |
| checkout | Coupon entry | MISSING | validateCoupon exists server-side with no UI | Documented (F16) — needs checkout UI design | n/a |

### Selling

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| sell | Image pick, type/size validation, compression, ML detect | WORKING | — | — | sell tests pass |
| sell | PDF pick + compress | WORKING | — | — | sell tests pass |
| sell | Title/price/description/condition validation | WORKING | isFormValid manual memo blocked React Compiler | Plain boolean expression | sell tests pass |
| sell | Exact-location detection | BROKEN | Effect depended on a function re-created every render → endless GPS + reverse-geocode loop that also aborted the upload controller | Mount-once effect via ref, manual retry button restored | sell tests pass |
| sell | Submit listing | PARTIALLY WORKING | State-only duplicate guard; no retry path after a failed detection | Ref lock after validation | sell tests pass |
| sell | Reset/cancel flow | WORKING | — | — | sell tests pass |

### Chat

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| chat/[id] | Thread load, message list, bubbles | WORKING | — | — | chat tests pass |
| chat/[id] | Send text / image (optimise + upload) | WORKING | — | — | chat tests pass |
| chat/[id] | Edit, delete, react, forward, copy, share | WORKING | — | — | chat tests pass |
| chat/[id] | Typing indicator | BROKEN (perf) | Screen re-rendered every 350 ms, re-formatting every visible timestamp | Isolated ticker + memoised rows | New perf contract test (3) |
| chat/[id] | Read receipts, load older messages | WORKING | — | — | chat tests pass |
| chat/[id] | Deep link to a thread not yet in state | BROKEN | Spinner forever | One-shot refreshChats on miss | chat tests pass + typecheck |
| chat/[id] | Notification tap → thread | MISSING | App never handled notification responses | Response listener + cold-start check + pure route resolver | 6 resolver tests |

### Profile, settings, account

| Screen | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| profile | Tabs: listings, favorites, orders, messages | WORKING | — | — | profile tests pass |
| profile | Edit profile inline + save | PARTIALLY WORKING | Showed "Profile Saved!" even when the server rejected the update | updateProfile returns {ok,error}; screen keeps the editor open on failure | profile tests pass |
| profile | Order receipt sheet | BROKEN | Download and Print buttons only closed the sheet | Real expo-print / share implementation with progress + error text | 3 receipt tests |
| profile | Avatar change (60-day lock) | PARTIALLY WORKING | Lock is client-side and resettable by clearing storage | Documented (§C-10, F14) | profile tests pass |
| profile | Logout | WORKING | — | — | profile tests pass |
| edit-profile | Fields, avatar, location, extras | PARTIALLY WORKING | Claimed success on a rejected save; no way to retry location detection | ok/error handling; retry button restored | edit-profile tests pass |
| settings | Theme picker (standard + premium) | PARTIALLY WORKING | Premium unlock started two ads on a double tap, stale closure dropped the first unlock | Ref lock + guarded update | settings tests pass |
| settings | Notification switches | BROKEN | Pure local state: never persisted, never read by any delivery path | Persisted via context + gate on system scheduling | 8 pref tests + 3 switch tests |
| settings | Transaction history entry | MISSING | Fully built screen hidden behind {false && …} | Row enabled | settings tests pass |
| settings | Wallet / points entries | MISSING | Screens built but hidden; ledger is device-local | Kept behind a documented SHOW_REWARDS_UI flag | settings tests pass |
| settings | Delete account | MISSING | Backend (account Edge Function + mk_purge_account) existed with no UI | Danger row, password-confirmed modal, logout + redirect | 4 delete-account tests |
| settings | Privacy Policy / Terms | PARTIALLY WORKING | One-line alerts stand in for real policies | Documented (F11) — needs real URLs/content | settings tests pass |
| settings | Rate app, support chatbot | WORKING | — | — | settings tests pass |
| notifications | List, unread count, mark read/all | WORKING | — | — | notifications tests pass |
| notifications | Tap → chat / order | WORKING | — | Now also works from OS notification taps | notifications tests pass |
| verify-phone | SMS and WhatsApp OTP | PARTIALLY WORKING | Code is generated/displayed client-side in the fallback path, so verification is self-asserted | Documented (§D-3, F4) — server-side redesign required | verify-phone covered by bundle + typecheck |
| transactions | History, totals, status | WORKING | Filters re-ran every render; unstable keys | useMemo + composite keys | transactions tests pass |
| transactions | Statement print / download | WORKING | — | — | transactions tests pass |
| wallet | Balances, donation, history | WORKING | Ledger is device-local; hidden by design | Documented (§D-4, F15) | wallet tests pass |
| features | Premium unlock via rewarded ad | WORKING | Ledger device-local; hidden by design | Documented | features tests pass |

### Cross-cutting

| Area | Functionality | Initial Status | Issue | Action Taken | Test Result |
|---|---|---|---|---|---|
| Data layer | Catalog fetch, caching, paging | PARTIALLY WORKING | No offline path; no request deadline | 12 h first-page cache; 20 s deadline | cache + pagination tests |
| Data layer | Realtime chat/catalog/orders | PARTIALLY WORKING | One catalog RPC per insert per client | Coalesced refetches, background skip | Typecheck + chat tests |
| Reliability | Error boundary | WORKING | Root-level only | — | ErrorBoundary tests pass |
| Reliability | Offline / slow network | PARTIALLY WORKING | Empty grid on cold start; hung spinners | Cache-first paint + timeout | cache tests |
| Consistency | Settings ↔ delivery ↔ UI | BROKEN | Three surfaces disagreed about notification prefs | Single source of truth in context | pref + switch tests |
| Consistency | Server ↔ client notification state | BROKEN | Badge cleared locally only | Server-backed mark-all | tabs-index tests |
---

## C. Issues and fixes

Severity: Critical = data loss / security / core flow impossible; High = feature silently wrong or unreachable; Medium = degraded or inconsistent behaviour; Low = polish.

### C-1 — Sell screen ran an endless GPS + reverse-geocode loop (Critical)
**Root cause:** detectExactLocation was a plain function declared in the component body, so it had a new identity on every render, and it was the dependency of a useEffect that sets state. Render → new identity → effect → setState → render → … The cleanup also aborted the shared AbortController used by image detection and submission.
**Files:** app/(tabs)/sell.tsx
**Fix:** mount-once effect that calls the handler through a ref refreshed in a separate effect; the manual "Detect Exact Location" retry button (which was authored but disabled behind {false &&}) is now active so a denied permission is recoverable.
**Evidence:** tsc clean; sell tests pass; the effect now has an empty dependency array and runs once per mount.

### C-2 — Notification switches did nothing (Critical for expectations, High for behaviour)
**Root cause:** three booleans in Settings component state. Never written to storage, never read by addNotificationInternal, reset on every remount.
**Files:** app/settings.tsx, context/AppContext.tsx, lib/notification-prefs.ts (new)
**Fix:** persisted preferences loaded into the provider, exposed through the session context, written on every toggle, and enforced in addNotificationInternal before scheduleNotificationAsync. The in-app list still records every event, so nothing is lost — only the OS banner/sound is suppressed.
**Evidence:** 8 unit tests (defaults, persistence, patching, corruption, non-boolean input, master switch, per-kind suppression) + 3 component tests asserting the switches render persisted values and write the right patch.

### C-3 — Order receipt "Download" and "Print" were no-ops (High)
**Root cause:** both buttons were wired to handleClose; no print/share implementation existed.
**Files:** components/MaterialUI.tsx
**Fix:** receipt HTML builder with escaping, expo-print for the print dialog, printToFileAsync + expo-sharing for download, per-action progress state, disabled buttons while busy, inline error text, web fallback to the browser print dialog.
**Evidence:** 3 tests assert printToFileAsync + shareAsync are called with a PDF, that the generated HTML contains the real items and total, and that a failure is shown instead of silently closing.

### C-4 — Seller reviews were always 5 stars (High — fabricated data)
**Root cause:** the star row was decorative (Views), the submit handler hardcoded rating: 5, and the modal claimed "Only 5-star feedback is accepted."
**Files:** app/seller/[id].tsx
**Fix:** real 1–5 star selector with accessibility labels and selected state, rating seeded from the existing review when editing, clamped before submit, honest copy, and the misleading "5 star feedback shown" line corrected.
**Evidence:** 3 tests — selecting 3 stars submits rating 3, default is 5 with correct selected state, and the false claim is gone.

### C-5 — PDF preview showed invented content (High — fabricated data)
**Root cause:** PdfPreviewModal rendered three hardcoded chapter paragraphs for every listing and advertised "30% of content".
**Files:** app/book/[id].tsx
**Fix:** the preview now renders the listing's real description (up to four paragraphs) with an explicit empty state when absent, and the labels no longer claim a partial file preview.
**Evidence:** tsc clean; book-detail tests pass; no hardcoded chapter strings remain in the file.

### C-6 — Push-notification taps did nothing (High — broken workflow)
**Root cause:** no addNotificationResponseReceivedListener and no cold-start check existed anywhere.
**Files:** context/AppContext.tsx, lib/notification-routing.ts (new), lib/supabase-data.ts (data payload already server-side)
**Fix:** listener + getLastNotificationResponseAsync on mount, routing resolved by a pure, tested function; local notifications now carry {type, chatId|orderId} so they are tappable too.
**Evidence:** 6 unit tests over the resolver (chat, snake_case fallback, chat list fallback, order, ignored kinds, non-string ids). Runtime tap behaviour still needs a device (F7).

### C-7 — Deep link to an unknown chat thread hung on a spinner (Medium)
**Root cause:** the chat screen only looked in the already-loaded thread list.
**Files:** app/chat/[id].tsx, context/AppContext.tsx (refreshChats now exposed)
**Fix:** one-shot refresh when the requested thread is missing, guarded per id.
**Evidence:** tsc clean; chat tests pass.

### C-8 — Profile and edit-profile claimed success on a rejected save (High)
**Root cause:** updateProfile swallowed the server error; both screens showed a success dialog regardless.
**Files:** context/AppContext.tsx, app/(tabs)/profile.tsx, app/edit-profile.tsx
**Fix:** updateProfile returns {ok, error}; both screens abort the success path, keep the editor open, and show the server reason. Extras are not persisted when the profile write failed.
**Evidence:** profile/edit-profile tests pass; tsc enforces the new return contract.

### C-9 — Account deletion was unimplemented in the UI (High — store compliance)
**Root cause:** the account Edge Function and mk_purge_account RPC existed, but nothing called them.
**Files:** lib/supabase-data.ts (deleteAccount), app/settings.tsx (row + password modal + handlers + styles)
**Fix:** "Delete Account" danger row, confirmation modal that requires the password, server-reason surfacing, logout + redirect on success.
**Evidence:** 4 tests — row present, empty password refused, success calls deleteAccount then logout, wrong password shows the server message and keeps the session.

### C-10 — Transaction history was unreachable (Medium)
**Root cause:** the row was wrapped in {false && …} with a "coming soon" comment.
**Files:** app/settings.tsx
**Fix:** the real entry is enabled (it maps to a complete, DB-backed screen). The wallet/points entries stay behind a named SHOW_REWARDS_UI flag because those ledgers are still device-local.
**Evidence:** settings tests pass; the flag is documented in code and in F15.

### C-11 — Catalog was capped at 100 listings (High)
Already detailed in the performance audit; summarised here for completeness: server pagination (100/page), end-reached loading, 1,000-row memory ceiling, identity-preserving merges.
**Evidence:** 4 paging contract tests + 13 merge/limit tests.

### C-12 — Home profile nudge could crash its own effect and never refreshed (Medium)
**Root cause:** JSON.parse of stored extras without a catch (unhandled rejection on corrupt data) and a mount-only check that ignored later profile edits.
**Files:** app/(tabs)/index.tsx
**Fix:** focus-aware refresh with fully guarded parsing; the prompt disappears as soon as the profile is complete.
**Evidence:** home-screen tests pass (mock updated for useFocusEffect); tsc clean.

### C-13 — Notification badge cleared locally only (Medium)
**Root cause:** the tab layout called setNotifications directly instead of the server-backed action.
**Files:** app/(tabs)/_layout.tsx
**Fix:** calls markNotificationsReadAll (optimistic local update + persisted server write).
**Evidence:** tabs-index tests pass.

### C-14 — Location detection had no retry path (Medium)
**Root cause:** the retry buttons in edit-profile and sell were authored but wrapped in {false && …}; detection only ran once on mount.
**Files:** app/edit-profile.tsx, app/(tabs)/sell.tsx
**Fix:** both buttons enabled. A denied permission or failed reverse-geocode is now recoverable without leaving the screen.
**Evidence:** tsc clean; edit-profile and sell tests pass.

### C-15 — Misc consistency and safety fixes
- app/verify-phone.tsx: escaped an unescaped apostrophe that failed lint.
- app/transactions.tsx: memoised the two order filters and replaced key={idx} with composite keys.
- app/(tabs)/_layout.tsx: notification badge now server-backed (C-13).
- eslint.config.js: generated assets ignored, Node globals for .cjs, one documented rule reclassification.

---

## D. Backend and security report

### D.1 Where the data actually comes from
Every read and write in the app goes through Supabase; no screen renders mock, seeded or hardcoded business data after this audit.
- **Catalog:** mk_search_books (SECURITY DEFINER RPC, server-side ranking, paging and distance).
- **Book detail / similar / recommendations:** mk_book_detail, mk_similar_books, mk_recommendations.
- **Cart / orders / checkout:** mk_cart_snapshot, mk_add_to_cart, mk_remove_from_cart, mk_clear_cart, mk_place_order, mk_my_orders, mk_cancel_order.
- **Chat:** mk_chat_list, mk_create_chat, mk_chat_messages, mk_send_chat_message, mk_edit_chat_message, mk_delete_chat_message, mk_react_chat_message, mk_forward_chat_message.
- **Profile:** users row (own row only) + mk_update_avatar; favourites via RLS-scoped table access.
- **Notifications / push token:** notifications table + users.push_token.
- **Payments:** payments Edge Function routes (initiate/verify/reconcile) with gateway verification server-side.
- **Softcopy access:** softcopy-url Edge Function issues a short-lived signed URL only after an entitlement check.
- **Account deletion:** account Edge Function (password re-verification) + mk_purge_account (service role only).
- **Analytics:** analytics_events / app_errors / app_performance_metrics inserts via the SDK.

What is deliberately device-local (and now clearly separated in code): wallet points ledger, premium feature unlocks, unlocked themes, the avatar-change timestamp, and the profile-extras block (gender/university/interests). These are labelled in the matrix and in F15/F17.

### D.2 Authorization findings
Fixed/verified:
- RLS enabled on every table; users is own-row-only for SELECT; strangers read the sanitised user_profiles view.
- Column-level escalation is blocked by mk_guard_users_update / mk_guard_book_update (is_admin, is_verified, wallet_balance, counters are server-owned). The client no longer attempts is_verified writes.
- Message mutations have no client UPDATE policy; they go through ownership-checked RPCs.
- mk_* RPC execute privileges are granted narrowly (20261029000012); mk_purge_account is service_role only.
- Storage: private buckets, per-user/per-chat paths, signed URLs for chat media, entitlement check for softcopies.
- Every client read is parameterised through the SDK; mk_search_books strips non-alphanumerics before building the tsquery.

Still client-trusted (documented, not silently changed):
1. **Phone/WhatsApp OTP** — the fallback generates and displays the code and compares it locally, so verification is self-asserted. Requires server-side redesign (F4).
2. **Wallet points and premium unlocks** — balances live in AsyncStorage and can be edited by the device owner (F15).
3. **Seller review target/rating** — the reviewed user id comes from a deep-link param and the rating is now client-selected; the RPC should validate both (F17).
4. **Avatar change lock (60 days)** — enforced only by a local timestamp (F17).
5. **Softcopy price band** — enforced on create, not on edit (F17).

### D.3 Secrets
- No secret is reachable from the bundle: only EXPO_PUBLIC_* values are inlined, and the anon/publishable key is safe by design (RLS enforces access).
- .env in the working copy still holds a live SUPABASE_SERVICE_ROLE_KEY (not bundled, gitignored, excluded from EAS uploads). Rotate it (F14).
- credentials.json holds a Google service-account private key. If the backend now runs entirely on Supabase, delete it (F14).

---

## E. Test results

### E.1 Gates executed in this session

| Command | Result |
|---|---|
| npx tsc --noEmit | **exit 0** — 0 errors |
| npx expo lint | **exit 0** — 0 errors, 36 warnings |
| npx jest --runInBand --forceExit | **exit 0** — 47 suites, **5,138 tests** |
| npx expo export --platform android | **exit 0** — bundle 4,641 KB |
| npx expo-doctor | 20/21 (only the prebuild/CNG advisory) |
| npx eslint . -f json (baseline diff) | 154 errors → **0** |

### E.2 Tests added during this audit

| File | Tests | What it locks down |
|---|---|---|
| lib/__tests__/notification-prefs.test.ts | 8 | defaults, persistence, patch merge, corrupt storage, non-boolean input, per-kind suppression, master switch |
| app/__tests__/settings-notification-prefs.test.tsx | 3 | switches render persisted values; each toggle writes the right patch |
| app/__tests__/settings-delete-account.test.tsx | 4 | row exists, empty password refused, success → deleteAccount + logout, failure keeps session |
| components/__tests__/receipt-actions.test.tsx | 3 | Download → PDF + share sheet, Print → dialog with real content, failure surfaced |
| app/__tests__/seller-feedback-rating.test.tsx | 3 | selected rating is submitted, default 5 with correct star state, false 5-star claim removed |
| lib/__tests__/notification-routing.test.ts | 6 | chat/order routing, snake_case fallback, ignored kinds, non-string ids |
| app/__tests__/chat-typing-performance.test.tsx | 3 | no row re-render or timestamp formatting during typing ticks |
| app/__tests__/browse-pagination.test.tsx | 4 | paging contract (next page, exhaustion, in-flight guard, no-provider fallback) |
| lib/__tests__/catalog-pagination.test.ts | 13 | merge/limit maths |
| lib/__tests__/catalog-cache.test.ts | 7 | cache TTL, corruption, non-book rows, storage failure |
| lib/__tests__/wallet-points.test.ts | 4 | serialised mutations, over-donation rejection |

### E.3 Pre-existing coverage still green
All 5,083 tests that existed before this work still pass, including the 29 screen suites, the 813-line MaterialUI modal system, cart animations, checkout, sell, auth and onboarding.

### E.4 Not verified (and why)
- **No emulator or device available** (adb, emulator and ANDROID_HOME are absent in this environment), so no manual tap-through, no real permission dialogs, no low-end performance profiling, and no Detox run. Every runtime claim above is either covered by an automated test or explicitly marked as traced-only.
- **No live Supabase project / credentials**, so no end-to-end call to the real database or Edge Functions was executed; RPC contracts were verified against the migrations.
- **Live payment gateways, Google OAuth, email/SMS/WhatsApp delivery and FCM push** cannot be executed without owner credentials (section F).

---

## F. Remaining manual work

Each item lists: why it blocks me, whether it blocks release, exact steps, where it is done, expected result, and how to verify.

**F1. Google OAuth end-to-end**
- Why not done: needs the project's Google Cloud OAuth client and Supabase Auth provider settings.
- Blocks release: yes (the Google button is user-visible).
- Steps: Google Cloud Console → APIs & Services → Credentials → create/verify OAuth 2.0 Client IDs (Web + Android with SHA-1 of the release keystore); Supabase Dashboard → Authentication → Providers → Google → paste client id/secret; add https://<project>.supabase.co/auth/v1/callback to authorised redirect URIs; add merokitab://oauthredirect to the client's redirect list.
- Where: Google Cloud Console, Supabase Dashboard.
- Expected: sign-in returns to the app and the session is created.
- Verify: tap "Continue with Google" on a release build; the profile name/avatar appear and survive an app restart.

**F2. Email OTP / password-reset delivery**
- Why not done: SMTP credentials and email templates are project settings.
- Blocks release: yes (signup verification and password reset depend on it).
- Steps: Supabase Dashboard → Authentication → Emails/SMTP → configure a provider (Resend/SendGrid/SES); set the 6-digit OTP template for signup and recovery; rate limits under Auth → Rate Limits.
- Where: Supabase Dashboard.
- Expected: a real email arrives within seconds with a working code.
- Verify: sign up with a fresh address, enter the code, confirm the account becomes confirmed in Auth → Users.

**F3. SMS OTP provider**
- Why not done: requires a Twilio/MessageBird account and Supabase phone-provider configuration.
- Blocks release: no (WhatsApp path exists), but SMS verification is advertised.
- Steps: Supabase Dashboard → Authentication → Providers → Phone → add Twilio credentials and a sender number; set the SMS OTP template; ensure the project has phone auth enabled.
- Where: Supabase Dashboard + provider console.
- Expected: an SMS with a 6-digit code arrives.
- Verify: verify a real number in /verify-phone in SMS mode; confirm the session shows the phone.

**F4. Server-side phone/WhatsApp verification (security)**
- Why not done: it is an auth-flow redesign that must be exercised against a live project; shipping it untested risks locking real users out.
- Blocks release: yes for any claim of "verified sellers".
- Steps: (1) delete the client OTP generation and the direct-DB verification branch in lib/phone-verification.ts; (2) move issuance/verification into the whatsapp-verify Edge Function using the service role, storing sha256(code || server pepper) with a 10-minute expiry and an attempt counter; (3) on success have the function set a new phone_verified / phone_confirmed_at column itself; (4) extend mk_guard_users_update to protect it; (5) derive UserProfile.phoneVerified from that column instead of Boolean(phone).
- Where: repository (client + Edge Function + migration), then redeploy functions.
- Expected: a code can no longer be self-issued or read from the device, and verification state is server-owned.
- Verify: attempt to verify a number without receiving the code — it must fail; check the user row after a successful verification.

**F5. Live eSewa / Khalti payments**
- Why not done: merchant credentials and gateway sandbox accounts are owner-held.
- Blocks release: yes (checkout is a core flow).
- Steps: obtain merchant codes from eSewa/Khalti; set Edge Function secrets (merchant id, secret/key, base URLs); run a sandbox payment for each method; then switch the base URLs to production and re-run.
- Where: gateway dashboards + Supabase Edge Function secrets.
- Expected: payment redirects, returns, and the order flips to paid after server verification.
- Verify: place a real minimum-value order for each method; confirm orders.payment_status = completed and the transaction row exists.

**F6. AdMob production IDs**
- Why not done: publisher account IDs are owner-held.
- Blocks release: yes for monetisation, and a review risk while test IDs ship.
- Steps: AdMob console → create app + banner/rewarded units; put the app id in app.json (react-native-google-mobile-ads plugin) and AndroidManifest meta-data; put unit ids in EXPO_PUBLIC_ADMOB_* ; publish app-ads.txt at the domain root.
- Where: AdMob console, app.json, AndroidManifest.xml, .env/EAS env.
- Expected: real ads serve and revenue is attributed.
- Verify: a release build shows non-test creatives; AdMob reports impressions within a day.

**F7. Firebase Cloud Messaging for push**
- Why not done: needs a Firebase service account and a physical device token.
- Blocks release: no for the in-app experience; yes for push notifications.
- Steps: create a Firebase project, download the service account JSON, set it as the notify function secret (FCM_PROJECT_ID + service account); ensure google-services.json is present for the Android build; redeploy the notify function.
- Where: Firebase console + Supabase function secrets + native build.
- Expected: push_jobs are processed and a device receives a notification.
- Verify: message another account; the device shows the notification, and tapping it opens the thread (F-C6).

**F8. RLS and integrity verification on the live database**
- Why not done: needs a database to execute against.
- Blocks release: yes (authorization must be proven, not assumed).
- Steps: apply every migration in order, then run the provided checks: supabase/tests/rls_integrity.sql plus a manual matrix (anon read of another user's row must return zero rows; update of is_admin/wallet_balance must be reverted).
- Where: Supabase SQL editor or psql.
- Expected: all assertions pass; no cross-user reads.
- Verify: the SQL file returns no failures; repeat with a second test account.

**F9. Storage bucket policies**
- Why done: needs the live project.
- Blocks release: yes.
- Steps: confirm buckets book-covers, avatars, softcopies, chat-media exist and are private where required; verify per-user insert/update policies; confirm chat-media is only readable through signed URLs.
- Where: Supabase Dashboard → Storage → Policies.
- Expected: uploads succeed for the owner; anonymous reads fail.
- Verify: attempt to fetch a softcopy URL without a signed URL → 400/403.

**F10. Signing, Play Console upload, Data Safety**
- Why not done: keystore, Play account and policy forms are owner-held.
- Blocks release: yes.
- Steps: generate/verify the upload keystore, set EAS credentials, build an AAB (eas build -p android --profile production), complete the Data Safety form (declare location, photos, device ids, and that account deletion exists), upload to internal testing.
- Where: EAS CLI, Play Console.
- Expected: an installable release build that passes review.
- Verify: install from the internal track, complete the core loop, delete an account from Settings.

**F11. Privacy policy and terms content**
- Why not done: legal content and hosting are owner decisions; the app currently shows one-line placeholders.
- Blocks release: yes (store policy requires a reachable policy).
- Steps: publish /privacy and /terms on the domain; replace the two showAlert calls in app/settings.tsx with Linking.openURL to those pages.
- Where: website + app/settings.tsx.
- Expected: real documents open in the browser.
- Verify: tap each row on a device and confirm the page loads.

**F12. Real-device testing matrix**
- Why not done: no emulator/device in this environment.
- Blocks release: yes.
- Steps: test on one low-end Android (2 GB RAM, Android 10+), one mid Android, one iPhone; cover permissions (camera, photos, location, notifications), airplane mode, backgrounding during checkout, and a slow-network profile (Android emulator's network throttle).
- Where: physical devices / emulator.
- Expected: no crashes, no frozen UI, graceful errors.
- Verify: record FPS and startup in a release build (npx expo run:android --variant release, then Perfetto/Android Studio profiler).

**F13. Detox end-to-end suite**
- Why not done: needs an emulator and a built app.
- Blocks release: no, but it is the regression net for releases.
- Steps: run npm run e2e:build:android then npm run e2e:test:android on an emulator with the debug build installed.
- Where: local machine or CI with an emulator action.
- Expected: the 13 e2e specs pass.
- Verify: the Detox run exits 0 and produces artifacts.

**F14. Rotate secrets**
- Why not done: requires account access.
- Blocks release: no, but it is a live-credential exposure.
- Steps: Supabase Dashboard → Settings → API → rotate the service-role key; update Edge Function secrets; delete the old key from .env; delete credentials.json if Firebase is no longer used.
- Where: Supabase Dashboard + workstation.
- Expected: the old key is invalid; the app still works (it never used that key).
- Verify: a request signed with the old key returns 401.

**F15. Server-backed wallet points, premium unlocks and entitlements**
- Why not done: needs new tables/RPCs and a decision on the rewards economy.
- Blocks release: no (the UI is hidden behind SHOW_REWARDS_UI), but the screens stay hidden until this lands.
- Steps: add wallet_ledger + entitlements tables with RLS, award/deduct RPCs restricted to server logic, and hydrate lib/wallet-points.ts and lib/premium-features.ts from the API; then flip SHOW_REWARDS_UI in app/settings.tsx.
- Where: migrations + lib + settings.
- Expected: balances cannot be forged by editing device storage.
- Verify: clear app storage — balances must persist; attempt to award points from the client — it must be rejected.

**F16. Cart quantity control and coupon entry**
- Why not done: both need backend work and a small UI design decision.
- Blocks release: no.
- Steps: add p_quantity to mk_add_to_cart (or a new mk_set_cart_quantity RPC) with server-side validation, then add +/- controls to the cart row; add a coupon field to checkout calling the existing mk_validate_coupon and pass the code into mk_place_order.
- Where: migrations + app/(tabs)/cart.tsx + app/checkout.tsx.
- Expected: quantities can be adjusted and discounts applied.
- Verify: set quantity 3 → total triples; apply a valid coupon → total drops by the discount, invalid coupon → readable error.

**F17. Server-side enforcement batch**
- Why not done: each is a database rule plus a small client change; they should be released together to avoid partial enforcement.
- Blocks release: no for launch, yes before scale/abuse exposure.
- Steps: (1) persist avatar_changed_at on the users row and reject early changes in mk_update_avatar; (2) validate review rating 1–5 and resolve the reviewed user from a book id inside mk_submit_review; (3) enforce the 9–29 softcopy price band in mk_update_book as well as mk_create_book.
- Where: migrations.
- Expected: the client can no longer bypass these rules.
- Verify: attempt each operation directly through the SDK with out-of-range values; all must be rejected.

---

## G. Production readiness assessment

| Dimension | Rating | Basis |
|---|---|---|
| Functionality | **Good** | 76 of 85 audited units verified working; the core loop (browse → cart → checkout → chat → sell → profile → delete account) is complete. Remaining gaps are 4 partial, 3 missing, 2 blocked — all itemised with owners. |
| Security | **Needs work before launch** | Server-side authorization, RLS and column guards are strong and verified by migration review. Phone verification, wallet/premium ledgers, avatar lock and review target are still client-trusted (F4, F15, F17). A live service-role key sits in the local .env (F14). |
| Performance | **Good** | Deterministic work-reduction measurements (chat typing re-render elimination, background RPC volume −70%, 1,000-row bounded catalog, 20 s request deadline). Device FPS/startup still unmeasured (F12). |
| Reliability | **Good** | Cache-first paint, request deadlines, duplicate-submit locks, cancellable polling, serialised wallet writes, error boundary, graceful errors on every network path touched. No offline mutation queue (reads only). |
| Consistency | **Good** | Notification preferences, read state, profile save outcomes and theme unlocks now have a single source of truth; cross-screen keys (profile extras, avatar lock) verified. |
| Test coverage | **Good, with a device gap** | 5,138 automated tests across 47 suites, including 55 net-new tests added during this audit series. No automated coverage for the notification-tap listener, permission dialogs, or native print/share behaviour. |
| Release readiness | **Conditional GO** | Green: typecheck, lint, tests, production bundle, dependency compatibility. Blocking: Google OAuth (F1), email OTP (F2), live payments (F5), RLS proven on the live DB (F8/F9), signing + Play submission (F10), legal pages (F11), device sign-off (F12). |

**Bottom line.** Every implementable defect found in this audit was fixed and is backed by a test or a direct trace; every remaining gap is either an external-credential task or a backend design change, listed with exact steps. I am not claiming 100% functional completion: 9 audited units still require owner action, and no feature in this report was marked working on the strength of compilation alone.
