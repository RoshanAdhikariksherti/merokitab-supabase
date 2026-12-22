# MeroKitab — Complete Feature Inventory

This document provides a comprehensive inventory of all user-facing and backend capabilities discovered within the MeroKitab application repository.

---

## 1. Authentication & Identity Management

1. **User Sign Up (`app/signup.tsx`):**
   - Email + Password registration with strong password validation.
   - OTP confirmation step (`prefilledOtp` deep-link handling).
   - Form state management with error alerts and shake animations.
2. **User Login (`app/login.tsx`):**
   - Email/password authentication via Supabase Auth.
   - Google Sign-In with OAuth PKCE callback handling (`app/oauthredirect.tsx`).
   - Phone number login trigger.
3. **Password Recovery (`app/reset-password.tsx`):**
   - Email password reset trigger with recovery link.
   - New password update using Supabase access token.
4. **Phone Verification (`app/verify-phone.tsx`):**
   - 6-digit OTP verification for Nepali phone numbers (+977).
   - WhatsApp verification pathway.
   - Resend timer cooldown (60s countdown).
5. **Session Persistence (`lib/supabase.ts`, `lib/supabase-auth.ts`):**
   - Session storage in `AsyncStorage` / SecureStore with chunked key management.
   - Automatic token refresh on application foreground.
   - Deep-linking authorization callback processing.

---

## 2. Profile & User Preferences

1. **User Profile (`app/(tabs)/profile.tsx`):**
   - User avatar, name, joined date, phone verification badge.
   - Sub-tab views: My Listings (Active / Sold), My Orders, Saved Books, Wallet.
   - Quick navigation to Settings, Edit Profile, and Support.
2. **Profile Editor (`app/edit-profile.tsx`):**
   - Avatar upload via `expo-image-picker` with compression (`lib/media-optimizer.ts`).
   - Name, bio, phone number, and physical delivery address update.
   - Automatic GPS location detection (`expo-location`) with reverse-geocoding into city/district.
3. **Application Settings (`app/settings.tsx`):**
   - Dark / Light / System theme selector.
   - Push notification preference switches (Order updates, Chat messages, System offers).
   - In-app support bot (`lib/support-bot.ts`) with automated answers for common book issues.
   - Account deletion request with cascading data purge RPC (`supabase/migrations/20261029000011_account_purge.sql`).

---

## 3. Book Listing & Seller Tools

1. **Sell a Book Flow (`app/(tabs)/sell.tsx`):**
   - Multi-step or accordion form: Basic Info, Pricing, Condition, Photos, Location.
   - Cover photo picker supporting up to 5 photos with real-time compression (`expo-image-manipulator`).
   - Softcopy PDF attachment with page count and file size validation.
   - Condition grading: `Brand New`, `Like New`, `Good`, `Acceptable`, `Poor`.
   - Dynamic pricing suggestions based on original price and condition.
   - Auto-detection of seller location with mount-safe hooks.
2. **Seller Public Profile (`app/seller/[id].tsx`):**
   - Seller stats (total books sold, average rating, member since).
   - Active listings and past sold listings grid.
   - Interactive 5-star rating modal with comment submission.
   - Abuse reporting modal (`suspicious_listing`, `scam`, `abuse`).
3. **Listing Edit & Delete (`app/book/[id].tsx`):**
   - Price update, description editing, condition change.
   - Mark as sold or remove listing entirely.

---

## 4. Book Discovery, Search & Catalog

1. **Home Feed (`app/(tabs)/index.tsx`):**
   - Dynamic search bar with voice-search modal trigger.
   - Category icons horizontal scroller (`Academic`, `Fiction`, `Entrance Prep`, `Medical`, `Engineering`, etc.).
   - Banner carousel with featured promotions and discounts.
   - "Near You" geo-located grid based on user GPS coordinates.
   - "Recommended For You" recommendation feed based on browsing history.
2. **Browse Catalog (`app/(tabs)/browse.tsx`):**
   - Full-text search with debounced typing.
   - Category filtering, price range slider, condition checkboxes, softcopy-only filter.
   - Sorting by `Price: Low to High`, `Price: High to Low`, `Newest First`, `Near Me`.
   - Infinite scroll pagination powered by `lib/catalog-pagination.ts` (100 rows per batch, max 1,000 in memory).
3. **Book Detail Screen (`app/book/[id].tsx`):**
   - Photo gallery with full-screen zoom preview.
   - Condition badge with detailed wear explanation.
   - Seller card with instant "Chat with Seller" and "View Profile" triggers.
   - Similar books carousel.
   - Softcopy preview: watermarked 20% PDF preview for digital listings (`lib/pdf-preview.ts`).
   - "Add to Cart" and "Buy Now" checkout buttons.

---

## 5. Cart, Checkout & Orders

1. **Shopping Cart (`app/(tabs)/cart.tsx`):**
   - Cart item list with thumbnail, title, price, seller name.
   - Item removal, clear cart, total calculation.
   - Promotional discount code input with real-time voucher validation.
2. **Checkout Flow (`app/checkout.tsx`):**
   - Delivery address confirmation.
   - Payment method selection:
     - **eSewa Mobile Wallet** (native gateway callback).
     - **Khalti Wallet** (SDK integration).
     - **Cash on Delivery (COD)** (meetup exchange).
     - **MeroKitab Points / Wallet Balance**.
   - Idempotent order placement via Supabase RPC (`mk_create_order`).
3. **Order Management & Transactions (`app/transactions.tsx`):**
   - Filter by "Purchases" and "Sales".
   - Order timeline status (`pending`, `confirmed`, `shipped`, `delivered`, `cancelled`).
   - Download & Print PDF receipts via `expo-print` and `expo-sharing`.
   - Order cancellation flow.

---

## 6. Realtime Chat & Buyer-Seller Communication

1. **Chat Screen (`app/chat/[id].tsx`):**
   - Realtime bi-directional message exchange via Supabase Realtime Channels.
   - Message typing indicator with optimized animation (`TypingDotsText`).
   - Price offer / negotiation button ("Make an Offer").
   - Location sharing card for meetup coordination.
   - Image attachment sending within chat.
   - Optimistic message sending with retry logic.
2. **Quick Chat Overlay (`components/QuickChat.tsx`):**
   - Floating quick chat launcher allowing browsing while chatting.

---

## 7. Wallet, Points & Rewards

1. **Wallet Screen (`app/wallet.tsx`):**
   - Current balance in NPR and Reward Points.
   - Earn points by watching rewarded AdMob video ads (`lib/ads-util.native.ts`).
   - Redeem points for platform fee waivers or book discounts.
   - Transaction ledger with serialized mutation safety (`lib/wallet-points.ts`).

---

## 8. Notifications & Safety

1. **Notification Center (`app/notifications.tsx`):**
   - Categorized alerts: Orders, Messages, Price Drops, System.
   - Mark as read, mark all as read.
   - Deep-linking straight into the relevant order or chat.
2. **Trust & Moderation:**
   - Listing reporting system with automated flagging thresholds.
   - User blocking system preventing unwanted chat messages.
