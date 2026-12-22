# MeroKitab — UI/UX Audit & User Experience Review

## 1. Usability Principles & Visual Design

MeroKitab's visual design combines modern Material Design 3 guidelines with local cultural relevance tailored for readers and students in Nepal.

### Strengths
1. **Clear Visual Hierarchy:** High-contrast typography (`Poppins`) with dedicated hierarchy for book titles, author credits, and pricing.
2. **Accessible Pricing Display:** Prominent green badge for selling price, strikethrough for original MRP, and clear discount calculation percentage (`% OFF`).
3. **Responsive Spacing:** Built on an 8pt layout grid ensuring consistent padding on compact screens (e.g. 5.5" Android phones) and modern edge-to-edge flagship devices.
4. **Haptic Feedback:** Strategic, subtle haptic clicks via `expo-haptics` upon adding items to cart, completing checkout, and sending messages.

---

## 2. Screen-by-Screen UX Assessment

| Screen | UX Rating | Key Strengths | Identified Opportunities |
|---|---|---|---|
| **Home (`index.tsx`)** | 9.5 / 10 | Quick category access, near-you section, search bar prominence. | Add horizontal skeleton loaders while nearby books calculate GPS coordinates. |
| **Browse (`browse.tsx`)** | 9.5 / 10 | Infinite scroll, sticky filter chips, instant search debouncing. | Filter count badge on bottom sheet button. |
| **Sell (`sell.tsx`)** | 9.0 / 10 | Intuitive photo upload slots, price recommendations. | Multi-step progress bar (Step 1 of 3) for faster mental model. |
| **Book Detail (`book/[id].tsx`)** | 9.5 / 10 | Sticky bottom CTA (Chat & Buy Now), condition explanation, verified seller badge. | Add zoom modal on photo tap for page defect inspection. |
| **Chat (`chat/[id].tsx`)** | 9.5 / 10 | Message status receipts, make-an-offer drawer, typing indicator. | Smooth scroll-to-bottom anchor when keyboard pops up. |
| **Checkout (`checkout.tsx`)** | 9.0 / 10 | Payment gateway brand logos (eSewa, Khalti), address confirmation. | Add delivery estimate banner ("Delivered in 24–48 hours"). |
| **Profile (`profile.tsx`)** | 9.0 / 10 | Clear division between Active and Sold listings, wallet shortcut. | Add seller milestone badges ("Top Rated Seller", "10+ Books Sold"). |

---

## 3. Empty & Error States

- **Empty Cart:** Displays an illustrated empty state with a "Browse Books" button directing the user straight into catalog exploration.
- **No Search Results:** Suggests popular categories or alternative keywords rather than presenting a dead end.
- **Offline / Network Interruption:** Renders a non-blocking toast warning while continuing to present cached book listings.
