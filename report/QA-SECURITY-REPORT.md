# QA Security Report — Mero Kitab (no secrets disclosed; all values [REDACTED])

## SEC-001 — Disabled client auth gate (Critical)
- **Finding:** All routes public; Sell/Cart/Profile guards commented out.
- **Evidence:** app/_layout.tsx:137; app/(tabs)/_layout.tsx:152,171,190.
- **Affected:** All authenticated screens. **Attack scenario:** Logged-out user opens wallet/checkout/chat directly; impact depends on server 401s (unverified live).
- **Impact/Likelihood:** High/Medium. **Recommendation:** Re-enable gate; add 401 regression tests. **Priority:** Immediate.

## SEC-002 — Localhost CORS allowed in production if flag set (High)
- **Finding:** `ALLOW_LOCALHOST_CORS=true` would open CORS in prod; code warns at server/index.ts:320-324.
- **Evidence:** server/index.ts:318-381; .env.example:18. Runtime value NOT read (secret hygiene) — REQUIRES CONFIRMATION.
- **Recommendation:** Force false in prod + startup assert; set explicit CORS_ORIGINS. **Priority:** Before release.

## SEC-003 — Vulnerable dependencies: 1 critical, 9 high (High)
- **Finding:** `npm audit --omit=dev` → 37 vulns (27 moderate, 9 high, 1 critical).
- **Evidence:** Executed audit output (this session).
- **Recommendation:** Patch review + `expo doctor`; rebuild + retest. **Priority:** P1.

## SEC-004 — Dev backdoors must stay off in prod (Medium)
- **Finding:** Flags exist: ALLOW_SOCIAL_DEV_LOGIN, AUTO_CONFIRM_PAYMENTS_IN_DEV, EXPOSE_DEV_TOKENS (.env.example:40,60-61). Payment auto-confirm bypasses real verification.
- **Evidence:** Config keys verified; live values NOT inspected (by policy).
- **Recommendation:** Startup assert false in production; alert on true. **Priority:** Before release.

## SEC-005 — Hardcoded-secret scan: clean where checked (Informational, VERIFIED)
- **Finding:** No private keys/stripe-live/github/AWS-ID patterns in app/; no EXPO_PUBLIC_*SECRET*/PASSWORD/PRIVATE/TOKEN/KEY in lib/.
- **Evidence:** Pattern scans executed this session.
- **Recommendation:** Extend scan to full tree in CI (gitleaks) + pre-commit hook.

## Positive controls (verified in code)
Helmet/CSP/HSTS/frame-deny (server/index.ts:113-134); per-endpoint rate limits incl. signup 3/15min, login 5/min (159-261); bcryptjs-12 seed hashing (database.ts:994); PII scrub in Winston + Sentry beforeSend (index.ts:53-98, 435-461); HTTPS enforcement in prod (263-288); required-env fail-fast (24-46).
