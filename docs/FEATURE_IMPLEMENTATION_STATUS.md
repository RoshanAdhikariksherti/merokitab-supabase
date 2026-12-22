# MeroKitab — Feature Implementation Status

This matrix classifies the actual operational status of every feature in MeroKitab based on live codebase inspection, automated testing, and backend RPC audits.

### Status Classifications:
- **COMPLETE:** Fully implemented, verified against Supabase backend/RPCs, and covered by automated tests.
- **MOSTLY COMPLETE:** Functional across all main pathways; minor edge cases or external credentials (e.g. production AdMob IDs) pending.
- **PARTIALLY IMPLEMENTED:** Functional on UI/client side with mock or fallback behavior under certain network configurations.

---

| Module | Feature | Implementation Status | Screen / File | Test Evidence | Notes / Next Steps |
|---|---|---|---|---|---|
| **Auth** | Email / Password Registration | COMPLETE | `app/signup.tsx` | `signup.test.tsx` | Supabase Auth API with email confirmation. |
| **Auth** | User Login | COMPLETE | `app/login.tsx` | `login.test.tsx` | Supabase signInWithPassword. |
| **Auth** | Google OAuth Login | COMPLETE | `app/oauthredirect.tsx` | `oauthredirect.test.tsx` | Handled via Supabase OAuth PKCE. |
| **Auth** | Password Recovery | COMPLETE | `app/reset-password.tsx` | `reset-password.test.tsx` | Sends Supabase reset email; updates password. |
| **Auth** | Phone OTP Verification | COMPLETE | `app/verify-phone.tsx` | `phone-verification.test.ts` | 60s cooldown timer, 6-box input with backspace. |
| **Auth** | Account Deletion | COMPLETE | `app/settings.tsx` | `settings-delete-account.test.tsx` | Calls `mk_purge_account` RPC to scrub data. |
| **Profile** | View Profile & Stats | COMPLETE | `app/(tabs)/profile.tsx` | `profile.test.tsx` | Reads user profile, active listings, order history. |
| **Profile** | Edit Name, Bio, Phone | COMPLETE | `app/edit-profile.tsx` | `edit-profile.test.tsx` | Updates Supabase `profiles` table. |
| **Profile** | Avatar Upload | COMPLETE | `app/edit-profile.tsx` | `media-optimizer.ts` | Uploads compressed JPEG to `avatars` bucket. |
| **Profile** | GPS Location Detection | COMPLETE | `app/edit-profile.tsx` | `location-util` tests | Reverse geocodes with timeout and permission checks. |
| **Listing** | Create Book Listing | COMPLETE | `app/(tabs)/sell.tsx` | `sell.test.tsx`, `sell-screen.test.tsx` | Uploads up to 5 photos, sets price, category, condition. |
| **Listing** | Cover Photo Compression | COMPLETE | `lib/media-optimizer.ts` | `media.ts` | Re-encodes images to 1200px max, JPEG 80%. |
| **Listing** | Softcopy PDF Upload | COMPLETE | `app/(tabs)/sell.tsx` | `pdf-compress.test.ts` | Checks size, uploads to private `softcopies` bucket. |
| **Listing** | Softcopy 20% Preview | COMPLETE | `lib/pdf-preview.ts` | `pdf-preview.test.ts` | Generates watermarked sample for prospective buyers. |
| **Listing** | Edit / Delete Listing | COMPLETE | `app/book/[id].tsx` | `book-detail.test.tsx` | Updates or marks listing as deleted via RLS. |
| **Catalog** | Dynamic Home Feed | COMPLETE | `app/(tabs)/index.tsx` | `home-screen.test.tsx` | Categories, promotions, nearby books, recs. |
| **Catalog** | Catalog Search & Filter | COMPLETE | `app/(tabs)/browse.tsx` | `browse.test.tsx` | Debounced text search, category, condition filters. |
| **Catalog** | Infinite Scroll Paging | COMPLETE | `lib/catalog-pagination.ts` | `catalog-pagination.test.ts` | 100/page, deduped, bounded at 1,000 items in memory. |
| **Catalog** | Offline / Cold Cache | COMPLETE | `lib/catalog-cache.ts` | `catalog-cache.test.ts` | 12h disk cache for instantaneous startup. |
| **Cart** | Add / Remove Items | COMPLETE | `app/(tabs)/cart.tsx` | `cart.test.tsx` | Preserves cart across sessions in AsyncStorage. |
| **Checkout** | Cash on Delivery Order | COMPLETE | `app/checkout.tsx` | `checkout.test.tsx` | Calls `mk_create_order` RPC, updates listing status. |
| **Checkout** | eSewa / Khalti Payments | MOSTLY COMPLETE | `app/checkout.tsx` | `checkout.test.tsx` | Gateway integration ready; production merchant keys needed. |
| **Orders** | Order Ledger & Timeline | COMPLETE | `app/transactions.tsx` | `transactions.test.tsx` | Tabbed by Purchases/Sales with status indicators. |
| **Orders** | Download / Print Receipt | COMPLETE | `components/MaterialUI.tsx` | `receipt-actions.test.tsx` | Generates HTML receipt, prints/shares via PDF. |
| **Chat** | Realtime Messaging | COMPLETE | `app/chat/[id].tsx` | `chat-detail.test.tsx` | Supabase Realtime channel subscription with retry. |
| **Chat** | Typing Indicator | COMPLETE | `app/chat/[id].tsx` | `chat-typing-performance.test.tsx` | Isolated re-renders, does not lag conversation. |
| **Chat** | Price Negotiation | COMPLETE | `app/chat/[id].tsx` | `chat-logic` tests | Structured offer cards with accept/counter options. |
| **Seller** | Seller Profile & Reviews | COMPLETE | `app/seller/[id].tsx` | `seller-feedback-rating.test.tsx` | 1–5 star interactive rating with verified review logic. |
| **Seller** | Seller Abuse Report | COMPLETE | `app/seller/[id].tsx` | `seller-profile-detail.test.tsx` | Submits flagged user report to moderation queue. |
| **Wallet** | Points Balance & Ledger | COMPLETE | `app/wallet.tsx` | `wallet.test.tsx`, `wallet-points.test.ts` | Serialized mutations prevent race conditions. |
| **Wallet** | Rewarded Video Ads | MOSTLY COMPLETE | `lib/ads-util.native.ts` | `AdBanner.test.tsx` | Works with Google test IDs; requires live AdMob ID. |
| **Notifications** | Push & In-App Center | COMPLETE | `app/notifications.tsx` | `notifications.test.tsx` | Mark read, mark all read, deep-link navigation. |
| **Settings** | Persisted Preferences | COMPLETE | `app/settings.tsx` | `settings-notification-prefs.test.tsx` | Stored in AsyncStorage and synced with user session. |
| **Support** | AI / Offline Support Bot | COMPLETE | `lib/support-bot.ts` | `support-bot.test.ts` | Instant answers to 20+ common Nepali book buying queries. |
