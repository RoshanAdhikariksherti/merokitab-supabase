# QA Automation Plan — Mero Kitab

## P0 — Critical auth + core business (first)
- Login/logout/refresh/token-expiry (Jest + supertest-style API tests hitting staging; Detox: login → browse → cart → checkout → logout).
- Protected-route guard: Detox asserts logged-out /wallet redirects to /login (catches BUG-001 regressions).
- Payments reconcile + wallet credit (server tests with mocked providers; never real money).
- Tools: existing tsx suite + Detox (already configured: .detoxrc.js, e2e/).

## P1 — Major regression
- Book CRUD lifecycle (create→read→update→delete→verify deleted) via API tests + Detox sell flow.
- Chat send/receive + badge counts; notifications tap → deep link.
- Rate-limit 429 + 401/403 contract tests per module (auth, books, orders, payments, chats).
- Tools: tsx --test (extend tests/), Detox, Newman/Postman collection from Swagger (/api-docs).

## P2 — Secondary
- Search/filters/pagination edge cases, coupons, reviews, image upload validation, offline queue replay, a11y label lint.
- Tools: React Native Testing Library (already a devDependency), Maestro as Detox alternative if emulator flakiness persists.

## CI wiring
Add to `ci:check`: typechecks + `npm test` (already) + `npm audit --omit=dev --audit-level=high` (fail on new high/critical) + gitleaks secret scan. Nightly: Detox build on emulator. No new tools beyond what's installed except gitleaks (binary) — avoid tool sprawl.
