# MeroKitab — API & Service Documentation

## 1. Service Layer Architecture

All data interactions in MeroKitab pass through structured, typed service modules located in `lib/`. The application does not issue ad-hoc inline SQL queries or unvalidated fetch requests.

```
React Screen / Component
        │
        ▼
AppContext (State & Cache)
        │
        ▼
Service Layer (`lib/supabase-data.ts`, `lib/supabase-auth.ts`, etc.)
        │
        ▼
Supabase Client (`lib/supabase.ts`)
        │
        ▼
Supabase PostgREST / RPC / Storage API
```

---

## 2. Core Service Methods (`lib/supabase-data.ts`)

### Catalog & Book Operations
- `getBooks(options)`:
  - Parameters: `{ page?: number; limit?: number; search?: string; category?: string; condition?: string; softcopyOnly?: boolean; sort?: string; lat?: number; lng?: number }`
  - Calls `mk_search_books` RPC.
  - Returns: `{ books: BookListing[]; total: number }`
- `getBookById(id: string)`:
  - Fetches complete listing with seller profile, condition photos, and view count increment.
- `createBookListing(form: CreateBookInput)`:
  - Uploads cover images, handles PDF compression, and inserts into `public.books`.
- `updateBookListing(id: string, updates: Partial<CreateBookInput>)`:
  - Enforces seller ownership via RLS before updating fields.
- `deleteBookListing(id: string)`:
  - Marks listing status as `archived` or deletes record.

### Order & Commerce Operations
- `createOrder(orderData: CreateOrderInput)`:
  - Invokes `mk_create_order` RPC with serializable lock.
  - Returns created order record and order tracking number.
- `getUserOrders(userId: string, role: 'buyer' | 'seller')`:
  - Retrieves order history with item breakdown and delivery progress.
- `cancelOrder(orderId: string, reason: string)`:
  - Updates order status to `cancelled` and restores book listing to `available`.

### Communication & Reviews
- `getChatMessages(chatId: string, page: number)`:
  - Loads paginated conversation history.
- `sendMessage(chatId: string, content: string, attachmentUrl?: string)`:
  - Writes to `public.messages`.
- `submitSellerReview(review: ReviewInput)`:
  - Inserts into `public.reviews` and recalculates seller average star rating.
- `submitReport(report: ReportInput)`:
  - Flags listing or seller account for administrator investigation.

---

## 3. Request Deadlines & Resilience

Every RPC and network fetch in `lib/supabase-data.ts` is wrapped with a 20-second watchdog race:
```typescript
function withTimeout<T>(promise: Promise<T>, ms = 20000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Request timed out after " + ms + "ms")), ms)
    ),
  ]);
}
```
If mobile connection drops into an unresponsive socket state, the call rejects within 20s rather than hanging indefinitely behind a UI spinner.
