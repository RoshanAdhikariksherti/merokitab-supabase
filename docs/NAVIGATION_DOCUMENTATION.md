# MeroKitab — Navigation & Routing Documentation

## 1. Expo Router Architecture

MeroKitab uses **Expo Router v4 (SDK 57)** with file-based routing. Routes map directly to files within the `app/` folder.

```
app/
├── _layout.tsx              # Root Stack Navigator & Theme Provider
├── (tabs)/                  # Bottom Tab Navigator
│   ├── _layout.tsx          # Tab bar styling & badge listeners
│   ├── index.tsx            # Route: "/" (Home Feed)
│   ├── browse.tsx           # Route: "/browse" (Search & Catalog)
│   ├── sell.tsx             # Route: "/sell" (New Listing)
│   ├── cart.tsx             # Route: "/cart" (Shopping Cart)
│   └── profile.tsx          # Route: "/profile" (User Profile)
├── book/
│   └── [id].tsx             # Route: "/book/:id" (Dynamic Listing Detail)
├── chat/
│   └── [id].tsx             # Route: "/chat/:id" (Direct Messaging Thread)
├── seller/
│   └── [id].tsx             # Route: "/seller/:id" (Seller Public Profile)
├── checkout.tsx             # Route: "/checkout" (Order Checkout)
├── edit-profile.tsx         # Route: "/edit-profile" (Profile Editor)
├── verify-phone.tsx         # Route: "/verify-phone" (OTP Phone Verification)
├── wallet.tsx               # Route: "/wallet" (Points & Balance)
├── transactions.tsx         # Route: "/transactions" (Order History)
├── notifications.tsx        # Route: "/notifications" (Notification Center)
├── onboarding.tsx           # Route: "/onboarding" (First-run Walkthrough)
├── login.tsx                # Route: "/login" (User Login)
├── signup.tsx               # Route: "/signup" (User Registration)
├── reset-password.tsx       # Route: "/reset-password" (Password Recovery)
└── +not-found.tsx           # Route: "*" (404 Fallback Screen)
```

---

## 2. Deep Linking Configuration (`app.json`)

MeroKitab supports deep linking for OAuth redirects, notification taps, and direct book sharing:

- **Scheme:** `merokitab://`
- **Supported Deep Link Patterns:**
  - `merokitab://book/{id}`: Opens specific book listing.
  - `merokitab://chat/{id}`: Opens conversation thread.
  - `merokitab://oauthredirect`: Google Sign-In PKCE callback.
  - `merokitab://reset-password?token={token}`: Password recovery token handler.

---

## 3. Navigation State & Route Guards

Navigation flow is orchestrated in `app/_layout.tsx`:
1. **Onboarding Check:** If `hasSeenOnboarding === false`, user is navigated to `/onboarding`.
2. **Auth State Listener:** Listens to Supabase Auth state changes.
3. **Hardware Back Button Handling:** Android back press is smoothly handled without abrupt app exits.
