# QA Bug Report — Mero Kitab

### BUG-001 — Protected routes accessible without login
- **Module:** Navigation/Auth · **Env:** Code (app/_layout.tsx:137; app/(tabs)/_layout.tsx:152,171,190) · **Preconditions:** Logged out
- **Steps:** Log out (or fresh install) → navigate directly to /wallet, /checkout, /chat/[id]
- **Expected:** Redirect to /login. **Actual (static):** No redirect; comments state "Auth gate disabled / Login check disabled".
- **Evidence:** Source comments + missing redirect logic; live device repro BLOCKED (no emulator).
- **Reproducibility:** Always (code path) · **Severity:** 🔴 Critical · **Priority:** P0
- **Impact:** Account/order/wallet screens exposed; server 401s are the only remaining barrier (unverified live).
- **Suspected root cause:** Gate intentionally disabled for dev, never re-enabled.
- **Recommended fix:** Re-enable gate + server 401 regression tests; senior approval.

### BUG-002 — adb not on PATH; E2E cannot run here
- **Module:** Test infra · **Env:** Windows, ANDROID_HOME set, adb missing from PATH
- **Steps:** `adb devices`
- **Expected:** Device list. **Actual:** Command not found.
- **Severity:** 🟠 High (blocks all device/E2E QA) · **Priority:** P0 (QA enablement)
- **Fix:** Add `%ANDROID_HOME%\platform-tools` to PATH; boot emulator; rerun START-002/SMOKE-001.

### BUG-003 — 37 npm vulnerabilities (1 critical, 9 high)
- **Module:** Dependencies · **Env:** node 24, npm 11
- **Steps:** `npm audit --omit=dev --audit-level=moderate`
- **Expected:** 0 critical/high. **Actual:** 27 moderate, 9 high, 1 critical (incl. chain via expo-splash-screen → @expo/prebuild-config).
- **Severity:** 🟠 High · **Priority:** P1
- **Fix:** `npm audit fix` review + targeted upgrades; verify with `expo doctor`; do NOT --force without senior approval.

### BUG-004 — Test AdMob IDs in shipping config
- **Module:** Release config · **Env:** app.json:99-108
- **Expected:** Prod IDs per flavor. **Actual:** `ca-app-pub-3940256099942544~…` (Google test IDs).
- **Severity:** 🟡 Medium · **Priority:** P1 · **Fix:** Move to EXPO_PUBLIC_* per flavor; assert in CI.

### BUG-005 — Java 25 vs Android toolchain expectation
- **Module:** Build env · **Env:** OpenJDK 25.0.2
- **Expected:** JDK 17 for AGP/Gradle. **Actual:** JDK 25 (may break `expo run:android`/EAS local builds).
- **Severity:** 🟡 Medium · **Priority:** P2 · **Fix:** Install JDK 17, set JAVA_HOME for builds; retest.

### BUG-006 — UNSTABLE_router rehydrate swallows nav errors
- **Module:** Navigation · **Env:** app/(tabs)/_layout.tsx:59-70
- **Expected:** Corrupt nav state surfaces. **Actual:** Falls back silently to initial state (may hide bugs).
- **Severity:** 🟢 Low · **Priority:** P3 · **Fix:** Log to Sentry instead of silent catch.
