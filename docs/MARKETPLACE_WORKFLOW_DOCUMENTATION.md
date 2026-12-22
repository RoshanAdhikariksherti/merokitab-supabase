# MeroKitab — Marketplace Workflow Documentation

## 1. End-to-End Buyer Journey

```
1. Discovery ──> 2. Evaluation ──> 3. Negotiation ──> 4. Checkout ──> 5. Fulfillment ──> 6. Review
```

### Step 1: Discovery & Filtering
- Buyer opens the app, sees "Near You" books in Kathmandu/Pokhara or browses by semester category (e.g., "Engineering - 3rd Sem").
- Uses search filter: selects condition ("Good" or "Like New") and max price (e.g. NPR 500).

### Step 2: Evaluation
- Opens Book Detail (`app/book/[id].tsx`).
- Inspects real photos of the book (binding, highlighted pages, cover wear).
- Checks seller rating and past verified transactions.

### Step 3: Communication & Negotiation (Optional)
- Taps "Chat with Seller" to ask if book includes solution manuals or CD.
- Makes an in-chat offer (e.g., offers NPR 400 on an NPR 500 listing).
- Seller accepts the offer in chat.

### Step 4: Checkout
- Buyer adds to cart or taps "Buy Now".
- Chooses delivery method:
  - Meetup / Cash on Delivery (popular among college students).
  - Digital Payment (eSewa / Khalti).
- Confirms delivery location and phone number.

### Step 5: Fulfillment & Delivery
- Order created in `pending` status.
- Seller receives instant notification to pack and coordinate book delivery.
- Once delivered, status moves to `delivered`.

### Step 6: Review & Rating
- Buyer visits Seller Profile and leaves 1 to 5 star rating with feedback.

---

## 2. End-to-End Seller Journey

```
1. Book Listing ──> 2. Pricing & Photos ──> 3. Publication ──> 4. Chat Inquiry ──> 5. Sale Completion
```

### Step 1: Listing Creation
- Seller navigates to Sell Tab (`app/(tabs)/sell.tsx`).
- Takes clear camera photos of front cover, back cover, and inner pages.
- Enters book title, author, edition, and category.

### Step 2: Pricing & Quality Assessment
- Enters original MRP (e.g., NPR 1,200).
- Sets selling price (suggested 50% discount = NPR 600).
- Marks "Negotiable" toggle if willing to accept offers.

### Step 3: Verification & Security
- If first-time seller, prompted to verify Nepali phone number (`app/verify-phone.tsx`).
- Listing publishes to catalog immediately.

### Step 4: Order Dispatch & Settlement
- Seller receives order notification.
- Hands over book or coordinates delivery courier.
- If digital payment was used, platform releases funds into seller's wallet balance.
