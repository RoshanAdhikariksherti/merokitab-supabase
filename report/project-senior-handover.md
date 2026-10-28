# Senior Handover Presentation — Mero Kitab (25 slides)

For each slide: title, key points, evidence/files, visual, speaker notes.

## 1. Title
- Mero Kitab discovery audit; Junior dev; 2026-09-05; senior review required.
- Evidence: app.json (Mero Kitab 1.0.0), package.json expo-app.
- Visual: cover with badges (Expo 54, React 19, PG, Redis).
- Notes: "I audited code only; unknowns flagged, no secrets in report."

## 2. Project Overview
- Marketplace for books; Android/iOS/Web; com.merokitab; v1.0.0.
- Evidence: app.json:3-14,37-39; package.json:2-4.
- Visual: platform icons table.
- Notes: buyer+sellers, owner/admin roles.

## 3. Business Purpose
- List → browse → cart → checkout (eSewa/Khalti) → chat → review → wallet.
- Evidence: server/database.ts tables; server/routes/*.
- Visual: lifecycle flow diagram.
- Notes: enums need confirmation.

## 4. Technology Stack
- Expo 54, RN 0.81.5, React 19, TS strict; Express 5, pg, ioredis, socket.io, Firebase, Azure.
- Evidence: package.json:30-94.
- Visual: stack table (frontend/backend/infra).
- Notes: coherent Expo 54 set; Express 5 API caveat.

## 5. Architecture
- Hybrid: feature routes + layered + monolith; no Redux.
- Evidence: server/routes/index.ts (14 modules); lib/mobile-api.ts; context/AppContext.tsx 2758 lines.
- Visual: User→Screen→Context→API→Service→DB diagram.
- Notes: documented arch UNKNOWN (README empty).

## 6. Repository Structure
- app/(tabs), components, context, lib, server/routes+services, shared.
- Evidence: directory listing; app/_layout.tsx.
- Visual: tree snippet.
- Notes: AppContext = high-blast-radius.

## 7. Application Flow
- Splash → fonts → providers → onboarding? tabs.
- Evidence: app/_layout.tsx:79,187-239,125-140.
- Visual: startup flowchart.
- Notes: login check disabled line 137.

## 8. Navigation
- Stack 17 routes + 5 tabs (Home/Browse/Sell/Cart/Profile), badges, deep links.
- Evidence: app/_layout.tsx:158-183; (tabs)/_layout.tsx.
- Visual: nav map.
- Notes: Sell/Cart/Profile guards commented out.

## 9. Major Features
- Browse, sell, cart/checkout, wallet, chat, notifications, admin/coupons/ads.
- Evidence: app/ files; server/routes/*.
- Visual: feature status table.
- Notes: auth + admin partial.

## 10. State Management
- AppContext god-context + useState + Redis remember().
- Evidence: context/AppContext.tsx; server/redis.ts:151.
- Visual: state kinds table.
- Notes: recommend split + selectors.

## 11. API Architecture
- REST /api + Swagger /api-docs; 14 modules; read/write pools.
- Evidence: server/index.ts:260; server/routes/index.ts.
- Visual: Screen→Hook→Service→HTTP→DB trace.
- Notes: pagination/retry per-endpoint TBD.

## 12. Authentication
- Email/social/JWT+refresh/email-verify/2FA; secure-store.
- Evidence: server/routes/auth.ts, middleware.ts; database refresh_tokens.
- Visual: token flow.
- Notes: client gate disabled — server 401 must be verified.

## 13. Database
- Postgres, ~35 tables, 30+ indexes incl. FTS GIN, read replica.
- Evidence: server/database.ts:112-899.
- Visual: mini-ER (users→books/orders/chats).
- Notes: legacy-column migrations need versioning.

## 14. External Services
- Firebase push, AdMob (test IDs), Azure/local uploads, Sentry, Redis, eSewa/Khalti, SMTP.
- Evidence: app.json:99-108; server/services/blob-storage.ts; .env.example.
- Visual: service risk table.
- Notes: prod keys/DSN ownership?

## 15. Security Findings
- Critical: auth gate off; High: localhost CORS flag; Med: test ads, dev flags.
- Evidence: _layout.tsx:137; index.ts:320-324; app.json:103-108.
- Visual: severity badges.
- Notes: positives — helmet, rate limits, bcrypt-12, PII scrub.

## 16. Performance Findings
- Good: lazy tabs, Hermes, Redis cache, sampling. Risk: context re-renders, images.
- Evidence: (tabs)/_layout.tsx:73-75; redis.ts; index.ts:429-461.
- Visual: checklist.
- Notes: profile lists + bundle next.

## 17. Testing Status
- Jest + tsx tests + Detox; gaps in auth/checkout/chat.
- Evidence: package.json jest block; .detoxrc.js; e2e/.
- Visual: gap matrix.
- Notes: need coverage run.

## 18. Build & Deployment
- EAS dev/preview/prod; OTA disabled; esbuild server_dist; render.yaml.
- Evidence: eas.json; app.json:116-120; package.json scripts.
- Visual: Source→Metro→EAS→APK/AAB pipeline.
- Notes: signing + sync:false vars?

## 19. Major Technical Debt
- Auth gate, god-context, legacy migrations, test ads/OTA, style mix.
- Evidence: cited files.
- Visual: debt table with priority.
- Notes: phased plan.

## 20. Risks
- Open routes, CORS misconfig, Redis 503, Express 5 compat, UNSTABLE_router swallow.
- Evidence: cited lines.
- Visual: risk register.
- Notes: repro steps in report §28.

## 21. Unknowns / Questions
- Auth intent, prod origins, enums, push wiring, release date.
- Evidence: QUESTIONS-FOR-SENIOR.md (30).
- Visual: top-5 questions.
- Notes: do not assume.

## 22. Recommended Improvements
- Re-enable auth + tests; CORS; split context; versioned migrations; prod ads; README.
- Visual: ordered roadmap.
- Notes: effort hints.

## 23. Fresher Learning Plan
- Now: routing/context/mobile-api; week: JWT/Redis/notifs; month: payments/uploads/sockets.
- Evidence: FRESHER-QUICK-START.md.
- Visual: timeline.
- Notes: file pointers per topic.

## 24. Recommended First Tasks
- Safe: run app, trace one API, run tests; Moderate: empty states, docs; Senior-only: auth/payments/signing.
- Visual: 🟢🟡🟠🔴 board.
- Notes: no prod changes solo.

## 25. Conclusion
- Health 6.3/10; solid base, not prod-ready; need senior calls on auth/CORS/secrets.
- Visual: scorecard.
- Notes: closing statement from report §35 + invite questions.
