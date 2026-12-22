# MeroKitab — Project Overview

## 1. Executive Summary

**Project Name:** MeroKitab  
**Domain:** Second-hand and used book peer-to-peer (P2P) and softcopy marketplace  
**Primary Target Market:** Nepal (students, readers, educators, independent sellers, book exchanges)  
**Primary Platforms:** Mobile (Android & iOS via Expo / React Native) with Web preview  
**Current Architecture:** React Native (Expo SDK 57, New Architecture, Hermes) + Supabase (PostgreSQL, Auth, Realtime, Edge Functions) and Cloudinary for media files.

MeroKitab connects book buyers and sellers across Nepal. The marketplace facilitates the discovery, purchasing, listing, physical exchange, delivery coordination, and softcopy (PDF) access of academic, literature, entrance-exam, and leisure books in NPR (Nepalese Rupee).

---

## 2. Technology Stack

### Frontend & Mobile Client
- **Framework:** React Native `0.86.3` with React `19.2.3`
- **Application Tooling:** Expo SDK `~57.0.31` with Expo Router `~57.0.29` (file-based navigation)
- **Engine & Architecture:** Hermes JavaScript Engine with React Native New Architecture enabled
- **Language:** TypeScript `~6.0.3` under strict type-checking configuration
- **UI & Animations:** Custom Material Design 3 system, React Native Reanimated `4.5.1`, React Native Gesture Handler `~2.32.0`, Expo Linear Gradient, Material Icons (`@expo/vector-icons`)
- **Image & Document Processing:** `expo-image`, `expo-image-manipulator`, `expo-image-picker`, `pdf-lib` (pure JS PDF manipulation and metadata extraction)
- **Monetization & Ads:** `react-native-google-mobile-ads` (`^15.8.3`) with mock/stub fallback for headless testing

### Backend & Cloud Infrastructure
- **BaaS Platform:** Supabase Cloud
- **Database:** PostgreSQL with Row Level Security (RLS) on all user-facing tables
- **Authentication:** Supabase Auth (Email + Password, Phone SMS OTP, Google OAuth via PKCE)
- **Media Storage:** Cloudinary public covers/avatars and authenticated chat/PDF delivery, signed by Supabase Edge Functions
- **Realtime:** Supabase Realtime Channels (PostgreSQL WAL changes + Broadcast + Presence)
- **Edge Computing:** Supabase Edge Functions (Deno / TypeScript runtime)
- **External Notifications:** Firebase Cloud Messaging (FCM) integration via `expo-notifications`

---

## 3. Core Business Objectives

1. **Affordable Education:** Allow students across schools and universities in Nepal to buy and sell textbooks, entrance exam prep materials, and notes at a fraction of store price.
2. **Circular Economy:** Prevent discarded books from ending up in landfills; give used books repeated lifecycles.
3. **Local Payment Ecosystem:** Seamless integration with Nepalese payment instruments (eSewa, Khalti, ConnectIPS, Cash on Delivery, and in-app Wallet points).
4. **Trust & Safety:** Enforce seller verification, cover photo authenticity checks, buyer-seller direct messaging, user blocking, and listing abuse reporting.
5. **Softcopy Monetization:** Enable students and authors to sell legitimate notes and softcopy PDFs with watermarking and in-app viewing controls.

---

## 4. Repository Structure Overview

```
merokitab/
├── android/                 # Bare Android native project (Gradle, Proguard, Manifest)
├── app/                     # Expo Router file-based screens and routes
│   ├── (tabs)/              # Core bottom tab navigation
│   │   ├── _layout.tsx      # Tab bar setup with badge counters
│   │   ├── index.tsx        # Home feed (categories, featured, near you, recs)
│   │   ├── browse.tsx       # Search, filter, infinite scroll catalog
│   │   ├── sell.tsx         # Comprehensive book listing form
│   │   ├── cart.tsx         # Shopping cart, discounts, checkout trigger
│   │   └── profile.tsx      # User profile, my listings, orders, wallet
│   ├── book/[id].tsx        # Listing detail screen (photos, condition, seller info, chat)
│   ├── chat/[id].tsx        # Realtime buyer-seller chat screen with negotiation
│   ├── seller/[id].tsx      # Public seller profile, ratings, active listings
│   ├── checkout.tsx         # Order checkout and payment gateway selector
│   ├── edit-profile.tsx     # Profile updating, avatar upload, GPS location
│   ├── verify-phone.tsx     # Phone and WhatsApp verification screen
│   ├── wallet.tsx           # Points, rewards, transaction ledger
│   ├── transactions.tsx     # Order and sales transaction records
│   ├── notifications.tsx    # Notification center (orders, chats, system)
│   ├── onboarding.tsx       # First-launch walkthrough carousel
│   ├── login.tsx            # Login with email/phone/Google
│   ├── signup.tsx           # Signup flow with validation
│   └── reset-password.tsx   # Password reset with token confirmation
├── components/              # Shared UI components (MaterialUI, Shimmer, BookCard, AdBanner)
├── context/                 # Central application state (AppContext.tsx)
├── hooks/                   # Custom React hooks (useAnimatedValue, etc.)
├── lib/                     # Business logic, service layer, Supabase clients
│   ├── supabase.ts          # Supabase client instantiation & storage engine
│   ├── supabase-data.ts     # Data access layer (RPC calls, database queries)
│   ├── supabase-auth.ts     # Supabase Auth abstraction
│   ├── catalog-pagination.ts# Stable catalog pagination and deduplication
│   ├── catalog-cache.ts     # Local LRU / offline catalog cache
│   ├── realtime-chat.ts     # Realtime chat message handling and presence
│   ├── phone-verification.ts# Phone verification helpers
│   └── wallet-points.ts     # Serialized wallet mutation logic
├── supabase/                # Database migrations, complete schema, tests
│   ├── migrations/          # 15 numbered SQL migrations
│   ├── complete_schema.sql  # Consolidated authoritative database schema
│   └── tests/               # SQL tests and offline validation suites
├── e2e/                     # Detox mobile end-to-end test scenarios
├── tests/                   # Jest unit and integration tests
└── docs/                    # Complete architectural and technical documentation
```
