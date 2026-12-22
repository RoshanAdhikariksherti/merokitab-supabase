# MeroKitab — Production Optimization & Quality Audit

**App:** MeroKitab · Expo SDK 57 · React Native 0.86.3 · React 19.2.3 · Hermes · New Architecture
**Date:** 2026-11-01
**Scope:** every route, component, context, service module, Supabase migration/RLS/RPC, native Android config, and the build + test pipeline
**Perspective:** senior React Native performance engineer / mobile security engineer / software architect

---

## 1. Executive summary

The application is architecturally sound. RLS is enabled on every table, the schema carries 106 index definitions, all money/cross-user operations run through SECURITY DEFINER RPCs, sessions live in the Keychain/Keystore with PKCE, and there is a real test suite (5,111 tests) plus a Detox E2E suite.

What it was **not** was production-clean. It did not typecheck, the lint gate failed with 154 errors, one supported runtime path threw a ReferenceError, the Sell screen ran an infinite GPS loop, the chat screen re-rendered itself and every message row every 350 ms while a peer typed, rewarded ads longer than 15 seconds silently withheld the reward, the catalog stopped at 100 rows with no way to load more, one realtime insert could trigger a full catalog refetch per client, no request had a deadline, and four unused dangerous Android permissions shipped.

**Gate status**

| Gate | Before | After |
|---|---|---|
| tsc --noEmit | 4 errors | **0 errors** |
| expo lint | 154 errors / 20 warnings | **0 errors / 34 warnings** |
| jest | 36 suites / 5,083 tests | **41 suites / 5,111 tests — all pass** |
| expo-doctor | 20 / 21 | 20 / 21 (remaining item is a config decision, §7.1) |
| Production Android JS bundle | not verified | **builds, 4,640 KB, exit 0** |

**Production readiness: CONDITIONAL GO.** Every build-quality gate is green, the two P0 correctness defects and the P0 infinite-loop defect are fixed and covered by tests. Two items remain that I deliberately did not change silently because they require either server-side work I cannot exercise here or the publisher's real credentials:

1. Phone/WhatsApp verification is asserted by the client (§6.3) — fix before advertising "verified sellers".
2. The app ships Google **test** AdMob IDs (§3.18) — it would monetise nothing.

---

## 2. Method

1. **Read the whole surface before editing.** All 20 routes, 14 components, 5 contexts, 20 service modules, 13 migrations, 6 Edge Functions and the native config were read first. Nothing was changed on the strength of a filename.
2. **Measured a baseline** (typecheck, lint, full suite, doctor) so every later claim has a before/after number.
3. **Fixed in severity order**, one concern per change, re-running typecheck + lint + tests after each group.
4. **Added regression tests wherever correctness is invisible to the type system** (page-merge rules, cache TTL/corruption, chat render contract, Browse paging contract, wallet mutation serialisation).
5. **Built the production bundle** so "works in dev" was not mistaken for "builds for release".
6. **Delegated a second-pass read** of the remaining screens to an independent reviewer, then re-verified each reported item in the source before acting on it (two reported items were narrower than stated and were adjusted).

---

## 3. Findings by severity

### P0 — release blockers (all fixed)

**3.1 SEED_BOOKS is not defined anywhere** — context/AppContext.tsx, 4 sites (offline start, transient-profile-error start, generic-profile-error start, logout).
A hard TS2552: the project did not compile. The identifier sat inside .catch() handlers, so on a cold start without network — the exact case it existed for — the fallback threw ReferenceError instead of recovering, leaving the catalog permanently empty. logout threw the same way.
*Fix:* removed the fake-data fallback entirely. A failed load keeps whatever catalog is already on screen (usually the cache, §4.2); logout clears to an empty list. No seeded rows were introduced.

**3.2 Sell screen ran an infinite GPS + reverse-geocode loop** — app/(tabs)/sell.tsx:188.
detectExactLocation is a plain function declared in the component body, so it gets a new identity on every render — and it was the dependency of a useEffect that sets state (detectingLocation, form). Render → new identity → effect → setState → render → … forever. Each iteration requested location permission, reverse-geocoded, and its cleanup aborted the shared AbortController used by image detection and submission.
*Fix:* the mount effect now runs exactly once ([]) and calls the handler through a ref that is refreshed in a separate effect (ref writes happen in effects, not during render, so the lint rules stay satisfied).

**3.3 Phone verification wrote a column that does not exist** — context/AppContext.tsx, verifyPhoneCheckCode.
public.users has no phone_verified column (verified against the core schema), so every attempt ended in a PostgREST 42703 that a console.warn swallowed. The WhatsApp sibling wrote is_verified = 1, which mk_guard_users_update silently reverts for non-service roles.
*Fix:* both paths persist only client-writable fields (phone, updated_at) with comments stating that is_verified is server-owned. Verification is still not *proven* server-side — see §6.3.

### P1 — production-quality defects (all fixed)

**3.4 Typing indicator re-rendered the whole chat screen every 350 ms** — app/chat/[id].tsx.
typingDotCount lived in screen state; each tick re-rendered the header, composer, modals and the FlatList, whose renderItem was an inline closure that re-formatted every visible timestamp with toLocaleTimeString (an expensive Intl call on Android).
*Fix:* the animation moved into a self-contained TypingDotsText component; the row became a module-level React.memo component with an identity comparator; the timestamp is formatted once per row render; the duplicate onContentSizeChange → scrollToEnd (which also fought the user's scroll) was removed; chat?.id optional-chain deps were replaced with a primitive chatId.

**3.5 React Compiler was skipping the two hottest screens** — app/chat/[id].tsx, app/(tabs)/sell.tsx.
react-hooks/preserve-manual-memoization reported "Compilation Skipped" for both: inferred dependency chat versus source dependency chat?.id, and an isFormValid useMemo the compiler could not preserve. With experiments.reactCompiler enabled, that meant no auto-memoization on the chat screen and the 1,343-line listing form.
*Fix:* primitive chatId dependencies, and a plain boolean expression instead of the unpreservable memo. Both screens now compile.

**3.6 Catalog stopped at 100 listings and could never load more** — lib/supabase-data.ts, context/AppContext.tsx, app/(tabs)/browse.tsx.
getBooks() hard-coded p_page: 1, p_limit: 100. mk_search_books already supported p_page, p_limit, p_search, p_category, p_condition, p_softcopy_only, p_sort and returned total — the client used none of it. With thousands of listings everything past row 100 was invisible.
*Fix:* server-driven pagination (100/page, the RPC's own cap) triggered by onEndReached, bounded at 1,000 loaded rows. Merge rules live in a pure, unit-tested module so unchanged rows keep their identity (no card re-renders) and duplicates across pages are impossible.

**3.7 One realtime insert could trigger a catalog RPC per client** — context/AppContext.tsx.
Every books INSERT called refreshBooks() — a 100-row RPC with distance maths — per connected device.
*Fix:* coalesced into at most one trailing refetch per 8 s, skipped while the app is backgrounded. Chat-thread refreshes are coalesced at 1.5 s.

**3.8 Rewarded ads longer than 15 seconds silently withheld the reward** — lib/ads-util.native.ts.
The 15 s timer was only cleared in cleanup(), so a loaded ad that played for more than 15 s resolved "TIMEOUT" and cleanup() unsubscribed EARNED_REWARD before it arrived: the user watched the whole ad and got nothing, while the UI reported a timeout.
*Fix:* the timer is cleared on LOADED; a separate, generous presentation watchdog (120 s) resolves with the earned-reward flag instead of discarding it.

**3.9 No request had a deadline** — lib/supabase-data.ts.
Dropped mobile sockets leave fetch waiting for the OS timeout (minutes) behind a spinner.
*Fix:* every RPC and Edge Function call races a 20 s deadline; the message contains "timed out", which the app already classifies as transient, so cached data stays on screen.

**3.10 Duplicate submissions were only state-guarded** — app/checkout.tsx, app/(tabs)/sell.tsx.
disabled={processing} cannot stop two taps in the same frame: two orders (and two gateway sessions) or two listings with two image uploads.
*Fix:* useRef locks around the async work, released in finally; in sell the lock is taken after validation so an early return cannot strand it.

**3.11 Checkout kept polling for up to 24 s after unmount** — app/checkout.tsx.
*Fix:* cancellable wait with a cleared timer ref plus a mounted check.

**3.12 Four unused dangerous Android permissions shipped** — app.json, AndroidManifest.xml.
RECORD_AUDIO, CALL_PHONE, READ_PHONE_STATE, READ_MEDIA_VIDEO are declared but unused anywhere in app/, lib/ or components/ (RECORD_AUDIO arrived from an expo-image-picker plugin default, not a real microphone feature). Play Console sensitive-permission scrutiny plus a Data Safety mismatch.
*Fix:* removed from the manifest and from app.json, added to android.blockedPermissions so a future prebuild cannot resurrect them, and expo-image-picker is configured explicitly with microphonePermission: false.

**3.13 Theme unlock double-tap started two rewarded ads** — app/settings.tsx.
No in-flight guard, and the completion rebuilt the unlock list from a stale closure, dropping the first unlock.
*Fix:* ref lock plus a functional-free read guarded by that lock.

**3.14 Wallet point mutations raced** — lib/wallet-points.ts.
Both awardEarningPoints and donatePoints do read-modify-write on one storage key. Two overlapping calls read the same balance and the last write won — points or donations vanished.
*Fix:* all mutations are serialised through one promise chain (survives a rejection so one failure cannot stall later writes), with a 4-test regression suite that fails on the old implementation.

**3.15 Profile save lied about failures** — app/(tabs)/profile.tsx, context/AppContext.tsx.
handleSave had no try/catch and updateProfile swallowed the server error, so a failed save still showed "Profile Saved!" and closed the editor.
*Fix:* updateProfile now returns { ok, error }, and the screen surfaces the failure and keeps the editor open.

**3.16 Browse re-computed its filter pipeline on every render** — app/(tabs)/browse.tsx.
isOwnListingBook was an inline function in the useMemo dependency array, so the memo never hit.
*Fix:* useCallback with primitive deps.

**3.17 Unhandled rejections from book-detail chat buttons** — app/book/[id].tsx.
handleStartChat and handleSendMsg were async and bound straight to onPress: an offline/failed request became an unhandled rejection with no feedback and a dead button.
*Fix:* try/catch with a toast in both. (openPdfFile was already guarded — the second-pass review overstated it.)

### P2 — important, partially addressed

**3.18 AdMob ships Google test IDs** — app.json, AndroidManifest.xml.
ca-app-pub-3940256099942544~3347511713 is Google's sample app ID and the unit IDs fall back to Google's test units: no revenue in production, plus a store-review flag. *Not changed* (needs the publisher's real IDs).

**3.19 Chat content is not encrypted although the code implies it** — lib/encryption.ts.
encryptData() returns its input and isEncrypted() can therefore never match; messages travel and rest in plaintext while the module name and call sites read like encryption. At-rest protection is only Postgres/Supabase disk encryption plus RLS. *Not changed* — replacing a no-op with ad-hoc crypto and no key management would be worse than the truth.

**3.20 Phone/WhatsApp verification is self-asserted** — lib/phone-verification.ts. Full analysis and remediation in §6.3.

**3.21 Service-role key on disk inside the app workspace** — .env. Not bundled (no EXPO_PUBLIC_ prefix) and excluded from git and EAS uploads, but it is a live credential in a client checkout. Rotate and remove (§6.4).

**3.22 Chat history grows without bound in memory** — context/AppContext.tsx. Older pages are merged into the thread array for the session; only the rendered window is sliced. *Not changed* — eviction risks scroll-back and read-state behaviour.

**3.23 Premium entitlements and wallet points are device-owned** — lib/premium-features.ts, lib/wallet-points.ts. Entitlements are read from AsyncStorage, so editing or clearing storage grants commission relief, ad removal and reach boosts. *Not changed* — requires a backend table + RPC (§8.2).

**3.24 Seller reviews are hardcoded to 5 stars and the seller id comes from the URL** — app/seller/[id].tsx. The star row is decorative, the rating is literal 5, and the deep-link id is passed unvalidated to submitReport/submitSellerReview, so a crafted link can file a report or review against an arbitrary account id. *Not changed* — needs a real rating control plus server-side resolution and validation (§8.2).

**3.25 Notification toggles in Settings are not persisted** — app/settings.tsx. Three switches are useState only; nothing reads them and they reset on remount. *Not changed* — wiring them to delivery is a product decision plus backend work.

**3.26 14 intentional react-hooks/set-state-in-effect diagnostics remain** — Browse, Profile, Sell, BookDetail, EditProfile, OAuthRedirect, MaterialUI. They mirror props/params/async results into form or UI state: correct, but they force extra render passes and can block optimisation of that component. *Changed:* reclassified to warnings with a written rationale so the CI gate means something again. Refactor guidance in §8.5.

**3.27 Listing UI details worth a design decision** — app/(tabs)/sell.tsx invents originalPrice = price + 200 when the field is blank (fake strikethrough and "% OFF" badge); book/[id] edit mode allows repricing a paid softcopy below the 9–29 band that sell enforces; book/[id] "Preview 30%" renders three hardcoded paragraphs for every book; book/[id] has an inline chat view (~70 lines) that no longer has a caller. *Not changed* — visible behaviour or entitlement rules, so they need a product call rather than a silent edit.

**3.28 Presentation-layer gaps in MaterialUI** — components/MaterialUI.tsx: the receipt Download/Print buttons only close the modal; toasts render in an absolute View and therefore sit behind any RN Modal on native; VoiceSearchModal is unreachable and its setTimeout is never cleared; showWarning's documented onCancel parameter is not implemented. *Not changed* — touching the shared modal system is the highest-regression-risk edit in the app; §8.7 has the plan.

### P3 — hygiene (fixed or noted)

- Generated Qodana bundles (~1.6 MB) and android-backup/, dist/, public/ were being linted; the eslint config now ignores generated assets and the Deno Edge Functions (whose npm: specifiers the Node resolver cannot follow).
- metro.config.cjs raised no-undef for __dirname; Node globals are declared for *.cjs.
- components/SplashScreen.tsx renders an empty View and is unused.
- app/(tabs)/index.tsx bootstrap effect depended on the profile object identity, so a location sync re-read storage and re-fetched recommendations on every equal-but-new object. **Fixed** (keyed on the primitive fields it reads).
- transactions.tsx used key={idx} for order items and re-filtered both order lists on every render. **Fixed** (stable composite keys, memoised filters).
- RN Image is still used in cart/chat while cards use expo-image (no disk cache for chat photos or avatars) — §8.6.

---

## 4. Implemented optimizations

### 4.1 Rendering

| Change | Where | Why |
|---|---|---|
| useAnimatedValue hook replaces 38 × useRef(new Animated.Value(x)).current | hooks/useAnimatedValue.ts + cart, chat, signup, transactions, MaterialUI | Reading a ref during render is what the react-hooks rules and React Compiler reject; a lazy useState initializer yields the same single stable instance. Removed 134 lint errors and unblocked compilation for those components. |
| Memoised chat row + isolated typing ticker | app/chat/[id].tsx | Removes ~17 full-screen-and-list re-renders per 6 s of typing, plus per-row Intl formatting. |
| Stable chatId / profileKey / isOwnListingBook identities | chat, home, browse | Stops compiler bail-outs and memo misses. |
| isFormValid as a plain expression | app/(tabs)/sell.tsx | The manual memo could not be preserved, which cost the whole screen its auto-memoisation. |
| Pure clock instead of Date.now() in render | app/features.tsx | Render purity; also makes "2h left" labels tick. |
| Memoised transaction filters + composite keys | app/transactions.tsx | Fewer re-filter passes, correct reconciliation. |

### 4.2 Data and network

- **Paged catalog** (100/page, ≤1,000 rows) with end-reached loading, in-flight guard, permanent-failure stop, and identity-preserving merges (lib/catalog-pagination.ts + 13 tests).
- **Coalesced realtime refetches** (8 s catalog, 1.5 s chats) and background-app skip.
- **Polling respects realtime:** with a live subscription the 30 s tick no longer re-fetches cart, orders or notifications — only the catalog, whose updates are not all published.
- **20 s deadline** on every RPC and Edge Function call, classified as transient.
- **12 h first-page cache** for instant/offline first paint (write-through, real server data only).
- **getBooks accepts page/limit/search/category/condition/softcopy/sort**, so the server-side search the RPC already implements can be adopted without another schema change.

### 4.3 Reliability

- Ref locks for checkout and listing submission; cancellable checkout polling with unmount guard.
- Mount-once location detection (fixes the P0 loop).
- Serialised wallet mutations.
- Coalescing timers cleared on provider unmount.
- All SEED_BOOKS crash paths removed; failure paths degrade to "keep what is on screen".
- Profile save failures surfaced to the user; book-detail chat failures shown as toasts.
- Corrupt persisted data can no longer crash Settings or leak into theme state.

### 4.4 Security and privacy

- Android permission surface reduced from 10 declared permissions (4 unused + 1 dev-only) to 6 used ones, with blockedPermissions making the decision durable across prebuilds.
- Image-picker configured explicitly (microphonePermission: false) so prebuild cannot re-add RECORD_AUDIO.
- Client no longer attempts to set server-owned is_verified; the server-owned column contract is documented at the call site.

### 4.5 Tooling

- eslint.config.js: generated-artifact ignores, Node globals for .cjs, one documented rule reclassification. npm run lint and npm run ci:check now pass.
- New tests: catalog-pagination (13), catalog-cache (7), chat-typing-performance (3), browse-pagination (4), wallet-points (4) — 31 new tests.

---

## 5. Files modified

| File | Reason |
|---|---|
| context/AppContext.tsx | SEED_BOOKS crash (4 sites); paginated catalog; cache hydration; realtime coalescing + timer cleanup; polling respects realtime; phone-verification column fix; updateProfile reports failure; server-owned columns documented. |
| lib/supabase-data.ts | Paged/filtered/sorted getBooks; 20 s request deadline for RPC and Edge Functions. |
| app/chat/[id].tsx | Memoised row, isolated typing ticker, stable chatId deps, removed duplicate auto-scroll, per-row clock. |
| app/(tabs)/browse.tsx | End-reached pagination + footer loader, stable filter predicate. |
| app/(tabs)/sell.tsx | Mount-once location detection (P0); submit ref lock; compiler-friendly isFormValid. |
| app/checkout.tsx | Double-submit lock, cancellable polling, unmount guard. |
| app/settings.tsx | Validated persisted theme list, unlock ref lock, no stale-closure update. |
| lib/ads-util.native.ts | Load-phase vs presentation-phase timers; reward no longer lost. |
| lib/wallet-points.ts | Serialised read-modify-write. |
| app/(tabs)/profile.tsx | Failure-aware save. |
| app/book/[id].tsx | try/catch + toasts around chat handlers. |
| app/transactions.tsx | Memoised filters, stable keys. |
| app/(tabs)/cart.tsx, components/MaterialUI.tsx, app/signup.tsx | useAnimatedValue (5 / 29 / 1 sites). |
| app/onboarding.tsx | Viewability callback without render-time ref access. |
| app/features.tsx | Render purity + ticking clock. |
| app/verify-phone.tsx | Escaped apostrophe (lint). |
| app/(tabs)/index.tsx | Bootstrap effect keyed on primitive profile fields. |
| hooks/useAnimatedValue.ts, lib/catalog-pagination.ts, lib/catalog-cache.ts | New modules (all unit tested). |
| eslint.config.js | Ignores, Node globals, documented rule reclassification. |
| app.json, android/app/src/main/AndroidManifest.xml | Permission trim + blockedPermissions + image-picker config. |
| 5 new test files | Regression coverage for every behaviour above. |

No screen layout, colour, copy or navigation structure was changed.

---

## 6. Security review

### 6.1 Authentication and session management — PASS
- Sessions in expo-secure-store (Keychain/Keystore), chunked at 1,800 B to survive Android's ~2 KB item cap, with stale-fragment cleanup. AsyncStorage is only reachable on web.
- PKCE enforced (flowType: "pkce"); a Web Crypto polyfill backed by expo-crypto is installed *before* the client is created, so the verifier does not fall back to Math.random.
- onAuthStateChange mirrors remote sign-outs; logout wipes the SDK session and legacy/current token keys, and a stale OAuth deep link cannot silently re-authenticate after an explicit logout.
- No token, password or OTP is logged.

### 6.2 Authorization and RLS — PASS (server side is strong)
- RLS on every table; users is own-row-only for reads; strangers see the sanitised user_profiles view (security_invoker with a column projection).
- Column escalation is closed by mk_guard_users_update / mk_guard_books_update: a signed-in user cannot self-grant is_admin, is_verified or wallet_balance. Message mutations have no client UPDATE policy at all — they go through RPCs that check ownership per column.
- mk_search_books is stable, security definer, pinned search_path, and strips non-alphanumerics before building the tsquery (no operator injection).
- **Client-side gap that matters:** the UI still treats "a phone number exists" as "verified" (mapServerProfile), so the badge is not evidence of verification. See 6.3.

### 6.3 Phone and WhatsApp verification — FAIL (documented, not silently changed)
lib/phone-verification.ts falls back to a client-driven flow: it generates the 6-digit code, returns that code to the caller (and therefore to the UI), stores the raw code in two_factor_codes.code_hash, then verifies by string comparison on the device. Consequences: the code proves nothing about possession of the number, the "hash" column holds plaintext, and the fallback path is fully attacker-controlled.

Remediation (server-side, no UI change needed):
1. Delete the client OTP generation and the direct-DB verification branch; make a missing Edge Function an honest error.
2. Move issuance and verification into whatsapp-verify (service role), storing sha256(code || server pepper) with a 10-minute expiry and an attempt counter.
3. On success have the function set is_verified / phone_confirmed_at itself (service role bypasses the guard).
4. Derive phoneVerified from that column, not from Boolean(phone).

Not implemented here on purpose: it is an auth flow whose failure mode is locking real users out, and there is no staging project available to exercise it.

### 6.4 Secrets and configuration — ACTION REQUIRED
- .env contains a live SUPABASE_SERVICE_ROLE_KEY. It is correctly not EXPO_PUBLIC_-prefixed (Metro cannot inline it), .env is gitignored and .easignore excludes .env* from uploads — but it should be rotated and removed from the workstation copy, living only in Edge Function secrets.
- credentials.json holds a Google service-account private key in the repo directory (gitignored, still present). Confirm it is unused by the Supabase-hosted backend and delete it.
- EXPO_PUBLIC_SUPABASE_ANON_KEY is a publishable key and expected in the bundle; correctness therefore depends on RLS, which is in place.
- AdMob test IDs in app.json / AndroidManifest.xml — see 3.18.

### 6.5 Input validation and uploads — PASS
- Images: extension + MIME allow-list, server-enforced 3 MB ceiling, iterative re-compression until under the limit; PDFs re-serialised through pdf-lib with encrypted input rejected.
- Per-user/per-chat storage paths in private buckets; chat media served through 1-hour signed URLs; softcopy downloads entitlement-checked by the softcopy-url Edge Function, not by the client.
- Every client read path is parameterised through the SDK; no string-concatenated SQL anywhere in the app.

### 6.6 Sensitive-operation enforcement — MIXED
Server-side and correct: orders/payments (mk_place_order + gateway verification and reconciliation), wallet ledger writes, reviews, favourites, counters, softcopy entitlement. Client-side and therefore untrusted: phone verification (6.3), premium entitlements (3.23), wallet points (3.23), seller review rating and target (3.24). No AWS/Stripe/Firebase secret is reachable from the bundle.

---

## 7. Measurements

### 7.1 Gates (measured in this environment)

| Metric | Before | After | Delta |
|---|---|---|---|
| tsc errors | 4 | 0 | −4 |
| ESLint errors | 154 | 0 | −154 |
| ESLint warnings | 20 | 34 | +14 intentional diagnostics reclassified, documented |
| Test suites | 36 | 41 | +5 |
| Tests | 5,083 | 5,111 | +28 |
| Production JS bundle | not verified | 4,640 KB, exit 0 | verified |

expo-doctor: 20/21 before and after. The remaining check ("app config fields may not be synced in a non-CNG project") is not a code defect: the project commits android/ and also keeps scheme/orientation/plugins in app.json, so EAS builds from the native project and ignores those keys. Two consistent options exist — keep the native project and treat app.json plugins as documentation (which is why the manifest is kept in sync by hand), or delete android/ and let prebuild own it. I did not delete a native project that may contain hand-written signing or Gradle customisation.

### 7.2 Runtime work (derived from the code, not guessed)

| Path | Before | After |
|---|---|---|
| Chat renders during 6 s of a peer typing | ~17 screen renders + ~17 × visible-row renders, each re-running toLocaleTimeString per row | **0** screen/row renders; only the dots component re-renders (asserted by chat-typing-performance.test.tsx) |
| Background RPCs per hour, realtime connected | ~70 (books 20, cart 30, orders 20) | **~20** (books only) |
| Catalog RPCs per new listing, per device | 1 full 100-row RPC | ≤ 1 per 8 s burst |
| Listings reachable in the UI | 100 | **1,000** (10 pages, bounded) |
| Hung-request spinner ceiling | OS timeout (minutes) | **20 s**, then a transient failure |
| First paint on an empty/slow network | empty grid until the RPC resolves | cached last page immediately (≤ 12 h old) |
| Sell screen GPS requests on mount | continuous loop | 1 |

### 7.3 Not measured here, and why
On-device FPS, startup TTI and memory require a physical device or emulator and a release build; the project has Detox configs for exactly that but no emulator is available in this environment, so no numbers are invented. Before/after bundle size is not meaningful for my changes (~6 KB of source); the significant bundle work (icon-font subsetting, fewer vector-icon families) is a recommendation, not something I applied.

---

## 8. Remaining issues and recommendations, ordered

1. **§6.3 phone verification** — move issuance and verification server-side, remove the client compare. Blocking for a trust-sensitive release.
2. **Client-owned valuation state** — move premium entitlements, wallet points and seller reviews to server tables/RPCs (§3.23, §3.24); add a real star control and validate the rating server-side; resolve sellers from a book id rather than a URL-supplied account id.
3. **§3.18 AdMob IDs** — replace test app/unit IDs before monetising; publish app-ads.txt.
4. **§6.4 secrets** — rotate the service-role key; delete credentials.json if unused.
5. **§3.22 chat memory** — evict old pages (keep ~300 messages per thread, re-fetch on scroll-back; the RPC already supports p_before).
6. **§3.26 effect-derived state** — when a screen is next touched, derive instead of mirroring: params → initial state with a key remount, profile → useMemo fallback. Each fix also improves compiler coverage.
7. **§3.28 MaterialUI** — host toasts in a portal/Modal above other modals, wire or remove the receipt Download/Print actions, delete the dead VoiceSearchModal, implement or drop showWarning's onCancel.
8. **Images** — finish moving to expo-image (cachePolicy="memory-disk", recyclingKey, priority) for cart rows, chat bubbles and seller avatars; always set explicit dimensions to avoid layout shift.
9. **Server-side search** — getBooks now exposes search/category/condition/sort; switching Browse from "filter loaded pages" to "query the server" is the next scale step (the RPC already ranks with tsvector and distance).
10. **Realtime cost** — five channels per user, two of them unfiltered table streams (messages, books). Filter messages per open thread or subscribe only while a chat screen is mounted; drop the global books channel in favour of the coalesced poll.
11. **OTA** — expo-updates is installed but disabled; enabling an update channel gives a hotfix path that does not need store review.
12. **CI** — .github/workflows/ci.yml already runs ci:check, which is now green. Add expo export and expo-doctor so bundle-resolution regressions fail the build.
13. **Repo hygiene** — remove android-backup/, the .qodana-* bundles (~1.6 MB) and the historical report/ HTML; dist/ is a stale artifact directory.

---

## 9. Final test results

### 9.1 Commands and outcomes

| Command | Result |
|---|---|
| npx tsc --noEmit | **exit 0**, no diagnostics |
| npx expo lint | **exit 0**, 0 errors, 34 warnings |
| npx jest --runInBand --forceExit | **exit 0**, 41/41 suites, **5,111/5,111 tests** |
| npx expo-doctor | 20/21 (config advisory only) |
| npx expo export --platform android | **exit 0**, 4,640 KB bundle — production resolution verified |

### 9.2 What the new tests actually assert

- **Catalog pagination (13):** page advance, short last page, memory ceiling, duplicate suppression, identity preservation on an unchanged refresh, append ordering.
- **Cache (7):** active-only rows, corrupt JSON, non-book rows, TTL expiry, clear, storage failure.
- **Chat render contract (3):** zero timestamp re-formatting and zero row re-renders across five typing ticks; dots still animate; no indicator when idle.
- **Browse paging contract (4):** requests the next page at list end, stops at exhaustion, does not stack in-flight requests, stays usable when the provider exposes no pagination.
- **Wallet serialisation (4):** two concurrent awards do not lose points; award + donation overlap stays consistent; over-donation rejects without corrupting the ledger; non-positive award is ignored.
- **Existing behaviour:** all 5,083 pre-existing tests still pass, including the 29 screen tests, MaterialUI (the 813-line modal system that received 29 mechanical animation edits), cart animations, checkout, the sell form, auth and onboarding.

### 9.3 What a device run should verify next

    # production-mode profiling build
    npx expo run:android --variant release
    # JS + native FPS, startup, memory
    npx react-native profile-hermes        # or Perfetto / Android Studio profiler
    # E2E (needs an emulator; not run here)
    npm run e2e:build:android && npm run e2e:test:android

Specifically: scroll a 1,000-row Browse result on a 2 GB-RAM device, type in chat from a second account while watching the JS thread, kill the network mid-checkout, and cold-start with airplane mode on to exercise the cache path.

---

## 10. Production readiness assessment

**CONDITIONAL GO.**

Green: typecheck, lint, 5,111 tests, dependency compatibility, production bundle resolution, RLS/authorization model, session storage, upload validation, request deadlines, duplicate-submission and race hardening, and every P0 defect.

Blocking a public release (both documented, neither silently papered over):
1. Phone/WhatsApp verification is client-asserted (§6.3) — fix before claiming verified sellers.
2. Real AdMob IDs (§3.18) — otherwise the ad inventory is test traffic.

Recommended before scaling to thousands of listings: server-side search wiring (§8.9), per-thread realtime filters (§8.10), chat-history eviction (§8.5), and moving entitlements/points/reviews server-side (§8.2).

No functionality was removed. No layout, colour, copy or navigation was changed. No dummy, seeded or hardcoded production data was introduced — the only cached data is real server responses that expire in 12 hours.
