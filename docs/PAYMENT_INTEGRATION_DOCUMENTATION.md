# MeroKitab — Payment Integration Documentation

## 1. Supported Payment Gateways in Nepal

MeroKitab supports the primary digital and physical payment mechanisms used in Nepal:

| Gateway | Type | Currency | Integration Mode | Production Status |
|---|---|---|---|---|
| **eSewa** | Digital Wallet | NPR | Web / SDK redirect with HMAC-SHA256 signature verification | Architecture complete; needs live Merchant Code |
| **Khalti** | Digital Wallet | NPR | Native Khalti SDK / Popup with Server-side verification | Architecture complete; needs live Secret Key |
| **Cash on Delivery (COD)** | Physical Meetup | NPR | Direct settlement between buyer and seller | 100% Complete & Operational |
| **Wallet Points** | In-App Credit | Points / NPR | Internal ledger transaction with serial lock | 100% Complete & Operational |

---

## 2. eSewa Payment Flow

```
Mobile App (Checkout)
        │
        ▼ 1. User selects eSewa and taps Pay
Generate Payment Request (Amount, Transaction UUID, Success URL)
        │
        ▼ 2. Opens eSewa Payment Gateway Webview / App
User enters eSewa MPIN & confirms payment
        │
        ▼ 3. eSewa redirects to success callback with signature
Edge Function: esewa-verify
        │
        ├── 4. Server computes HMAC-SHA256(secret, payload)
        │
        ├── 5. Compares server hash with eSewa signature
        │
        └── 6. If Valid: executes mk_mark_order_paid RPC
        │
        ▼ 7. Returns success to mobile client
Mobile App displays Order Confirmation Receipt
```

### Security Invariant
**Never trust payment success reported solely by the client!**  
Client-side redirection can be spoofed on rooted Android devices. Orders are only marked `paid` when the Supabase Edge Function validates the cryptographic signature directly with eSewa's backend API.

---

## 3. Khalti Payment Verification

Implementation in `supabase/functions/khalti-verify/index.ts`:

```typescript
// Server-side verification request to Khalti API
const response = await fetch("https://khalti.com/api/v2/payment/verify/", {
  method: "POST",
  headers: {
    Authorization: `Key ${Deno.env.get("KHALTI_SECRET_KEY")}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ token: pidx, amount: orderAmountInPaisa }),
});

const data = await response.json();
if (data.state && data.state.name === "Completed") {
  // Mark order paid in Supabase DB
}
```

---

## 4. Wallet Points Mutation Protection

To prevent concurrent race conditions where two simultaneous requests could double-spend wallet points, all wallet mutations run through a promise-chain serializer (`lib/wallet-points.ts`):

```typescript
let walletMutationQueue = Promise.resolve();

export function enqueueWalletMutation<T>(mutation: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    walletMutationQueue = walletMutationQueue
      .then(mutation)
      .then(resolve)
      .catch((err) => {
        reject(err);
        // Continue chain despite failure so subsequent writes are not locked
      });
  });
}
```
Covered by 4 dedicated automated regression tests in `lib/__tests__/wallet-points.test.ts`.
