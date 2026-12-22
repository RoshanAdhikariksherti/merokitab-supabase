# MeroKitab — Discovery Logic, Sell Tab Fixes & Softcopy Access Rules

**Follow-up pass:** 2026-11-01 (turn 3)
**Scope:** the business logic behind Home/Browse ranking, the Sell tab's "Add to Listing" and "Cancel" buttons, and the softcopy access rules (login requirement, free vs paid 20% preview)
**Companion report:** report/FUNCTIONAL-AUDIT-2026-11-01.md (full functional audit)

---

## 1. Was there real logic behind the features?

Partly. The data layer was real (Supabase RPCs), but the ranking was thin and several sections were populated without any rule behind them:

| Feature | Logic found before this pass | Verdict |
|---|---|---|
| Near Me (Home rail) | Filtered out your own listings, then sorted by distance; no radius at all, so a listing 40 km away could rank above one 1 km away if it came first. Nothing with coordinates meant nothing shown. | Weak |
| Browse "Near Me" | Sorted by distance, capped at 20 km, no bands | Weak |
| Recommended For You | Server RPC only; when it returned nothing the section vanished even though the app had a full local catalog it could rank | Incomplete |
| Interest / course based | The profile form collects university, course, interests and hobbies — stored in AsyncStorage and used only to decide whether to show the "complete your profile" nudge. Nothing read them for recommendations. | Missing |
| Behaviour tracking | analytics_events existed for funnels, but nothing fed what a user opened, searched or favourited back into what they are shown | Missing |
| Top sellers | No such section | Missing |
| Offers for You | Real discounts when they existed; otherwise four static marketing tiles ("Hot Deal", "Black Friday"…) that were not real offers | Fake fallback |
| Latest uploads / Softcopy / Near You | Real data, but a section header could render with zero items | Dynamic gaps |

So the app "worked", but the personalisation the product implies did not exist. This pass implements it.

---

## 2. What was implemented

### 2.1 Distance bands (2 km, then 5 km, then 10 km, then beyond)

New pure module **lib/discovery.ts**:

- distanceBand(km) returns 1 (≤2 km), 2 (≤5 km), 3 (≤10 km), 4 (beyond or unknown).
- rankBooks(books, "near") sorts by band first, then exact distance, then recency — a listing 1.2 km away always beats one 4 km away, and a 40 km listing never outranks either.
- pickNearby(books) prefers listings within 5 km; when nobody nearby has listed anything it falls back to the nearest known listings, and when no coordinates exist at all it falls back to the newest uploads. The Home rail subtitle states which case applied, so the section is never a lie.

A far listing can still appear in "New Arrivals" (ranked purely by date); that is intentional — distance decides Near You, recency decides Latest.

### 2.2 Interest- and course-aware recommendations

- **profileFromExtras()** turns the profile form into a weighted interest profile: interests and hobbies become category and keyword weights; university, custom university, school, course and faculty become keyword weights (for example "Computer Engineering" boosts a book whose title contains "computer").
- **recordInterestSignal()** learns from behaviour: opening a listing (category + title words), tapping a category, and searching each add bounded weights (max 20 categories, 60 keywords, weight capped at 25) to an on-device profile (mk_interest_profile_v1). Only category names and title words are stored.
- **scoreBook()** combines distance band (40/26/12/0) + category affinity x6 + keyword affinity x4 + freshness (up to 20 for a listing from today) + small bonuses for negotiable listings and seller avatars.
- Home merges the server recommendations first, then fills up to 8 from the locally ranked pool, so the rail works when the RPC returns nothing and never duplicates a book.

A very close listing still beats a far interest match (tested): proximity is the strongest single signal, which matches how a local marketplace is used.

### 2.3 Top sellers

**pickTopSellers()** aggregates live listings per seller, excludes the current user and single-listing sellers, and ranks by volume with a small proximity bonus (a 3-listing seller always outranks a 2-listing one, even if the latter is closer). Home renders a Top Sellers rail only when at least two sellers qualify.

### 2.4 Dynamic sections (no title-only blocks)

- **Offers for You** renders only when there is a real discount; the static Hot Deal / Black Friday / Festival Offer / Student Pick tiles were removed because they claimed offers that did not exist.
- **New Arrivals** hides when there are no listings.
- **Near You** hides when empty and states whether it shows nearby or fallback results.
- **Recommended**, **Softcopy**, **Near Me Sellers** and the new **Top Sellers** are all conditional on having content.
- Softcopy keeps its informative empty card (a navigable prompt, not a fake section).

### 2.5 Browse "Near Me"

Now uses the same rankBooks banding as Home, so the two screens cannot disagree about what "nearest first" means.

---

## 3. Sell tab: "Add to Listing" and "Cancel"

### 3.1 Why "Add to Listing" appeared not to work

The button was rendered disabled whenever the form was incomplete:

    disabled={!isFormValid || submitting}

isFormValid required seven things, three of which are invisible at a glance: at least 20 words of description, a category chosen through a dropdown, and a non-empty seller phone taken from the profile. A tap on a disabled button produces no event, no message and no scroll — indistinguishable from a broken button. For a user whose profile has no phone number it could never become valid at all.

**Fixed:** the button is disabled only while a submission is in flight. A tap runs one validation function that returns the first unmet requirement and shows it, in form order:

- "Sign in to list a book for sale."
- "Add the book title." or "The title needs at least 2 characters."
- "Add a price."
- "Select at least one category."
- "The description needs at least 20 words (currently N)."
- "Choose the book condition."
- "Add and verify your phone number to list books."
- "Add a pickup address — exact location is not available."
- "Attach the PDF for a softcopy listing."

When everything is satisfied the confirmation dialog appears and the listing submits as before.

### 3.2 Why "Cancel" appeared not to work

The handler was correct, but on an already-empty form it called resetForm() and returned silently: no toast, no navigation, no visible change. On a filled form the fields cleared but the screen stayed scrolled where it was, so on a long form the change could be off-screen.

**Fixed:**
- The form scrolls back to the top after a reset.
- Every Cancel press reports what happened: "Draft cleared" when there was content, "Form is already empty" when there was not.
- The reset also clears the generated PDF preview; the in-flight confirmation path is unchanged.

Verified by 6 new tests (first-missing-field message, word-count message, sign-in prompt, confirmation path, full clear, empty-form message).

---

## 4. Softcopy access rules

### 4.1 Rules implemented

| Listing | Visitor | Result |
|---|---|---|
| Any softcopy | Not signed in | Prompt to sign in; no PDF access |
| Free (price ≤ Rs.1) | Signed in | Full PDF — read, download or print |
| Paid | Seller, or a buyer with a completed order | Full PDF |
| Paid | Any other signed-in user | 20% preview only (first 20% of pages, capped at 12), never the full file |

### 4.2 How the 20% preview is produced

A client-side "hide the rest" trick would still download the whole document, so the preview is a separate, smaller PDF:

1. At upload time the app loads the chosen PDF with pdf-lib and copies only the first 20% of the pages (at least 1, at most 12) into a new document — **lib/pdf-preview.ts**, functions previewPageCount() and buildPreviewPdf().
2. That preview is uploaded to softcopies/<sellerId>/preview/<id>.pdf and attached to the listing with the new mk_set_pdf_preview RPC (the create/update RPC signatures and the existing PDF-moderation flow are untouched).
3. The full file stays at softcopies/<sellerId>/… in a private bucket with no buyer read policy.

### 4.3 Server enforcement

New migration **supabase/migrations/20261029000014_softcopy_access.sql**:

- adds books.pdf_preview_url;
- rewrites mk_softcopy_grant so free listings are downloadable by any signed-in user (previously a purchase was required even for free books, which broke the free-softcopy promise);
- adds mk_softcopy_preview (signed-in users only; returns the preview for paid listings and the full file for free ones);
- adds mk_set_pdf_preview (owner or admin only, and the path must sit under the caller's own preview/ folder);
- re-grants execute to authenticated only.

The **softcopy-url** Edge Function now accepts mode: "preview", calls the preview RPC, and returns isPreview / isFree so the app can label what it opened.

The app uses the tested decision function **lib/softcopy-access.ts** (resolveSoftcopyPlan): unavailable, signin, then full for free listings, and fullOrPreview for paid ones. On a paid listing it first asks for the full file (seller or buyer) and only if the server refuses opens the preview with the message "Preview opened — N of M pages. Purchase to read everything."

### 4.4 UI changes (no redesign)

- Free softcopy: the "watch an ad to unlock" gate is gone (login is the requirement now); the button reads "Read Full PDF" or "Sign in to Read".
- Paid softcopy: the button reads "Preview 20%" or "Sign in to Preview" and opens the real preview instead of the description modal.

---

## 5. Verification

| Gate | Result |
|---|---|
| npx tsc --noEmit | exit 0, no diagnostics |
| npx expo lint | exit 0, 0 errors, 37 warnings |
| npx jest --runInBand | 51 suites, 5,175 tests, all pass |
| npx expo export --platform android | exit 0, bundle 4,652 KB |

New tests added in this pass (37):

| File | Tests | Covers |
|---|---|---|
| lib/__tests__/discovery.test.ts | 18 | band boundaries, closer-beats-further, recency tie-break, category and keyword affinity, near-beats-far-interest, nearby fallback chain, top-seller ranking and self-exclusion, interest-profile persistence, caps and corruption |
| app/__tests__/sell-submit-cancel.test.tsx | 6 | Add-to-Listing messages (missing title, word count, sign-in), confirmation path, full clear on Cancel, empty-form message |
| lib/__tests__/pdf-preview.test.ts | 8 | 20% page maths, one-page floor, 12-page cap, real PDF round-trip (20 pages to 4), metadata preserved, corrupt input returns null |
| lib/__tests__/softcopy-access.test.ts | 5 | login requirement, free means full, paid means full-or-preview, non-softcopy no-op, free classifier |

**Not verified here (no database or device in this environment):**
- the migration has not been executed against a live Postgres instance;
- the Edge Function has not been deployed;
- no end-to-end download or print test on a device.

Until the migration and function are deployed the app degrades honestly: free downloads report "Download unavailable" (the legacy-URL fallback is still tried), and paid listings report "This listing has no preview yet. Purchase the book to read it."

---

## 6. Exact deployment steps for the softcopy rules

1. Apply the migration:

       supabase db push

   or run supabase/migrations/20261029000014_softcopy_access.sql in the SQL editor.

2. Deploy the function:

       supabase functions deploy softcopy-url

3. Verify the RPCs exist:

       select proname from pg_proc where proname in
         ('mk_softcopy_grant','mk_softcopy_preview','mk_set_pdf_preview');

4. Verify the bucket policies: softcopies stays private with no buyer read policy; only the Edge Function signs URLs.

5. Upload one free and one paid softcopy from two different accounts and confirm:
   - free: a second account can open and print the PDF;
   - paid: the second account gets only the 20% preview, and the full file opens after a completed order;
   - a signed-out visitor is asked to sign in before either.

---

## 7. Remaining intentional behaviours

- Distance comes from the coordinates the server already returns; a listing without coordinates can only appear in "Latest" and in the Near You fallback, because it cannot be ranked by a distance that does not exist.
- The interest profile is on-device (AsyncStorage). It is bounded and holds only category names and title words, but it is not yet synced to the backend; moving it server-side would let recommendations follow a user across devices.
- "Top Sellers" ranks by live listing count and proximity. A rating-weighted version needs a per-seller review aggregate in the API.
- The paid preview is generated at upload time, so listings created before this change have no preview until the seller re-attaches the PDF; the app says so explicitly rather than showing a broken button.
