# MeroKitab — Business Requirements & Market Logic

## 1. Vision & Commercial Goals

MeroKitab is designed to be Nepal's leading peer-to-peer used book exchange platform. Unlike generic classifieds, MeroKitab provides book-specific structured metadata, student-friendly price bands, academic category taxonomy, delivery coordination tools, and built-in chat negotiation.

### Target Personas
1. **University & High School Students:** Need mandatory textbooks for 1–2 semesters and want to sell them afterwards to recover 50–70% of the cost.
2. **Book Enthusiasts & Casual Readers:** Looking for rare, vintage, or discounted fiction/non-fiction books unavailable in standard bookstores.
3. **Independent Authors & Tutors:** Selling softcopy PDFs, notes, lecture handouts, and exam guides directly to students.
4. **Community Bookstores:** Liquidating overstocked, clearance, or second-hand inventory.

---

## 2. Functional Requirements Matrix

| Domain | Requirement ID | Description | Acceptance Criteria |
|---|---|---|---|
| **Identity** | BR-AUTH-01 | Multimodal Registration & Login | Email/password, phone number OTP, and Google OAuth supported. |
| **Identity** | BR-AUTH-02 | Phone & WhatsApp Verification | Verification badges awarded to sellers verifying ownership of their Nepali mobile number (+977). |
| **Listing** | BR-SELL-01 | Comprehensive Listing Flow | Seller must provide title, author, category, condition, price, and at least one authentic cover photo. |
| **Listing** | BR-SELL-02 | Condition Grading | Clear visual indicators for: New, Like New, Good, Acceptable, Poor. |
| **Listing** | BR-SELL-03 | Softcopy Document Security | PDF softcopies must enforce 20% watermarked preview and require authenticated purchase for full unlock. |
| **Discovery** | BR-DISC-01 | Geo-Location Proximity | Display books listed near user's GPS coordinates within Kathmandu Valley and major cities. |
| **Discovery** | BR-DISC-02 | Multi-criteria Search & Filters | Search by title, author, ISBN, category, price range, and physical condition. |
| **Commerce** | BR-ORD-01 | Single-Copy Inventory Invariant | A used physical book listing can only be purchased once; status transitions from `available` to `sold`. |
| **Commerce** | BR-ORD-02 | Payment Gateway Integration | Direct integration with eSewa, Khalti, Cash on Delivery, and Wallet Credits. |
| **Communication** | BR-CHAT-01 | Buyer-Seller Private Messaging | Direct real-time messaging tied to a book listing; prevents unauthorized third-party snooping. |
| **Reputation** | BR-REP-01 | Verified Ratings & Feedback | Only users with completed orders or confirmed conversations can rate sellers from 1 to 5 stars. |
| **Safety** | BR-SAFE-01 | Moderation & Reporting | Any user can report suspicious listings, scam attempts, or abusive chats for admin audit. |

---

## 3. Financial & Monetization Model

1. **Transaction Platform Fee / Commission:**
   - Free tier: 0% fee on student-to-student direct meetups (Cash on Delivery).
   - Platform escrow/digital payment fee: 3–5% platform fee deducted on wallet payout.
2. **Softcopy Notes & PDF Sales:**
   - Revenue split: 80% to author/creator, 20% to MeroKitab.
3. **In-App Rewarded Video & Banner Advertising:**
   - AdMob banner at bottom of discovery feeds.
   - Rewarded video ads granting user free wallet points, listing highlight boosts, or free softcopy unlocks.
4. **Premium Seller Subscriptions:**
   - "Top of Search" listing pins for 7 days.
   - Unlimited listing uploads and badge styling.

---

## 4. Legal, Compliance & Local Constraints (Nepal)

- **Currency Standard:** All pricing displayed and stored in NPR (Nepali Rupees).
- **Tax & VAT:** Softcopy digital sales adhere to Inland Revenue Department (IRD) digital service tax norms where applicable.
- **Copyright & Piracy Policy:** Zero tolerance for unauthorized distribution of copyrighted commercial textbooks in PDF format. Authors and sellers declare ownership upon upload.
- **Data Protection:** User phone numbers, delivery addresses, and real names are masked from public listings until a purchase or chat request is initiated.
