# MeroKitab — Frontend Component Documentation

## 1. Design System & Theme Foundations

MeroKitab uses a customized **Material Design 3** mobile design language with dynamic light/dark theming (`constants/colors.ts` and `components/MaterialUI.tsx`).

### Core Color Palette
- **Primary Brand (Emerald Ocean):** `#194a7a` / `#059669` (Academic blue and Nepal evergreen tones)
- **Accent Gold:** `#F59E0B` (Featured listings, star ratings)
- **Surface & Cards:** Dark mode deep slate `#052A21` / Light mode crisp white `#FFFFFF`
- **Typography:** `Poppins_400Regular`, `Poppins_500Medium`, `Poppins_600SemiBold`, `Poppins_700Bold`, with Devanagari script fallback (`@expo-google-fonts/noto-sans-devanagari`).

---

## 2. Core Reusable Components

### 1. `components/BookCard.tsx`
- **Purpose:** Standard presentation card for books across Home feeds, Browse, Seller profile, and Search.
- **Props:**
  - `book: BookListing`: Book entity data.
  - `onPress: () => void`: Tap handler.
  - `compact?: boolean`: Compact rendering for horizontal sliders.
- **Features:** Condition badge, price with original MRP strikethrough, discount badge (`% OFF`), negotiable tag, and high-performance image rendering with cached fallback.

### 2. `components/MaterialUI.tsx`
- **Purpose:** Centralized, declarative modal and overlay system.
- **Exposed Hooks & Methods via `useMUI()`:**
  - `showToast(msg, type, duration, title)`: Non-intrusive bottom toast notifications.
  - `showAlert(config)`: Themed alert dialog with single/double buttons.
  - `showOrderReceipt(orderData)`: Full-screen interactive modal with printable HTML receipt generation (`expo-print`) and native share sheet (`expo-sharing`).
  - `showLogoutConfirm()`: Interactive confirmation dialog before signing out.

### 3. `components/Shimmer.tsx`
- **Purpose:** Skeleton loading indicators that mimic content geometry during asynchronous network fetches.
- **Components:** `Shimmer`, `ShimmerCard`, `ShimmerRows`.
- **Performance:** Driven by native driver animations (`Animated.timing`) for silky smooth 60 FPS transitions without JS thread blocking.

### 4. `components/QuickChat.tsx`
- **Purpose:** Minimizable floating chat widget allowing continuous conversation with a seller while browsing other books.

### 5. `components/AdBanner.tsx` and `components/AdBanner.native.tsx`
- **Purpose:** Platform-agnostic AdMob banner implementation. Gracefully renders native ads on iOS/Android devices and renders a zero-overhead fallback during automated test runs and Web previews.
