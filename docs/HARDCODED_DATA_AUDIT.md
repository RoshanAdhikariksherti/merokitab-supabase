# MeroKitab — Hardcoded Data & Mock Implementation Audit

This audit examines static data, fake placeholders, mock fallbacks, and test seeds across the entire codebase to ensure production integrity.

---

## 1. Audit Findings & Remediations

### 1. `SEED_BOOKS` Fake Data Elimination (P0)
- **Previous State:** `context/AppContext.tsx` contained references to an undefined `SEED_BOOKS` constant inside `.catch()` fallback blocks. During network outages, the app threw a fatal `ReferenceError`, permanently bricking the catalog view.
- **Current State:** `SEED_BOOKS` was completely removed. When network calls fail, the client gracefully displays cached database records from `lib/catalog-cache.ts` or renders a clear empty state with a retry button.

### 2. AdMob Test Identifiers (P2)
- **Location:** `app.json` and `AndroidManifest.xml`
- **Findings:** The app uses Google's public sample AdMob App ID:
  - App ID: `ca-app-pub-3940256099942544~3347511713`
  - Banner Unit: `ca-app-pub-3940256099942544/6300978111`
  - Rewarded Unit: `ca-app-pub-3940256099942544/5224354917`
- **Impact:** Ads will serve Google test creatives in development without revenue generation.
- **Action Required for Production:** Replace with publisher's verified AdMob Production IDs prior to Play Store / App Store submission.

### 3. Categories & Static Taxonomy (Acceptable Constants)
- **Location:** `app/categories.tsx` and `app/(tabs)/index.tsx`
- **Findings:** Category labels (`Academic`, `Fiction`, `Entrance Prep`, `Medical`, `Engineering`) are defined as static UI constants.
- **Evaluation:** Legitimate and standard practice for mobile app navigation; categories match backend database enum constraints.

### 4. Support Bot Rules (Acceptable Constants)
- **Location:** `lib/support-bot.ts`
- **Findings:** Predefined rule-based FAQ responses for common questions ("How do I buy?", "Is Cash on Delivery available?").
- **Evaluation:** Legitimate offline fallback providing instant help to users even with spotty connectivity.
