# Senior Presentation — Talking Script (beginner-friendly)

## Opening (Slide 1)
"Hi, I'm [name], the new junior dev. I reverse-engineered Mero Kitab from code only. I'll share what I verified, what concerns me, and what I need you to confirm. No secrets are in my report — all sensitive values are [REDACTED]."

## Project + Business (Slides 2–3)
"What I discovered: Mero Kitab 1.0.0, package expo-app, is a book marketplace on Android, iOS and web — package com.merokitab. Flow is list, browse, cart, checkout with eSewa/Khalti, chat, review, wallet. What I could not verify: full status enums and commission rules — I flagged those as REQUIRES CONFIRMATION."

## Stack + Arch (Slides 4–6)
"I understand: Expo 54 + React 19 + RN 0.81.5 + expo-router, TypeScript strict; server Express 5 + Postgres + Redis + Socket.io + Firebase + Azure-optional. Architecture is hybrid — feature routes plus layers — not clean/MVVM, no Redux. I do not pretend the README confirms this — README is empty, so documented-vs-actual is UNKNOWN."

## Flow + Nav + Features (Slides 7–9)
"Verified: launch goes splash → fonts → providers → onboarding check → tabs Home/Browse/Sell/Cart/Profile plus 12 stack screens. Concern: the login redirect at app/_layout.tsx line 137 is commented out, and Sell/Cart/Profile guards too — so today any route opens without login. I need you to clarify: is that temporary? Server 401s may still protect APIs — I didn't assume."

## State/API/Auth/DB (Slides 10–13)
"State is one 2758-line AppContext plus useState, with Redis remember() on server. API is REST under /api with Swagger, 14 route modules, read/write pools. Auth supports email/social + JWT + refresh + verify + 2FA tables. Verified good: bcrypt-12, helmet/CSP/HSTS, per-endpoint rate limits, PII scrubbing. Not verified: pagination/retry per endpoint and push wiring end-to-end."

## Services/Security/Perf/Test/Build (Slides 14–18)
"External deps: Firebase push, AdMob with TEST IDs in app.json, Azure-or-local uploads, Sentry optional, Redis required in prod, SMTP for emails. Security: critical is the open gate; high is ALLOW_LOCALHOST_CORS if true in prod; medium test ads + dev flags. Perf: lazy tabs and Hermes help, but the god-context risks re-renders. Tests exist (Jest + Detox) but coverage of auth/checkout/chat is a gap. Builds: EAS dev/preview/prod, OTA disabled."

## Debt/Risks/Unknowns (Slides 19–21)
"What worries me: auth, CORS misconfig, Redis 503, Express 5 quirks. My top questions: auth intent, prod CORS origins + secrets owner, release readiness and prod ad IDs. I marked confidence: high for inventory/nav/schema/middleware, medium for runtime behaviors, low for business rules."

## Plan + Tasks + Close (Slides 22–25)
"I recommend: confirm auth, harden CORS/secrets, split context, version migrations, add critical tests, swap prod ads, fill README. Safe for me now: run app, trace one API, run tests, add empty states and docs. I will not touch auth, payments, migrations, signing or prod env without you. Overall health 6.3/10 — solid base, not prod-ready yet. What did I get wrong, and what should I do first?"
