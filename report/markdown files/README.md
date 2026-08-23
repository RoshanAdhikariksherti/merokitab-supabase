# Mero Kitab

Mero Kitab is a cross-platform second-hand book marketplace built with:

- Expo + React Native frontend (Android, iOS, Web)
- Express + TypeScript backend
- PostgreSQL (Render-ready)

This repository now includes hardened auth, rate limiting, upload security, payment audit trails, GDPR-style data controls, and production runbooks.

## What Is Implemented

### Core Product
- User auth (email/password + social login)
- Book listing, discovery, cart, checkout
- eSewa and Khalti payment flows
- Real-time chat (HTTP + Socket.IO)
- Profiles, reviews, favorites, notifications

### Security and Reliability
- JWT secret enforcement in production
- Helmet security headers with CSP and HSTS
- Strict CORS allowlist model for production
- HTTPS enforcement in production
- Endpoint-specific rate limiting for auth, payments, chat, and uploads
- Zod request validation on critical routes
- Secure upload filtering (mime + magic bytes + dimensions)
- Deterministic image quality/book-likeliness heuristics (no random acceptance)
- Password reset flow with expiring tokens
- Email verification flow with expiring tokens
- Optional login 2FA (email code challenge model)
- Payment event audit APIs and real-time status pushes
- GDPR endpoints for data export and account anonymization
- Structured request/error logging (Winston)
- Optional Sentry integration (`SENTRY_DSN`)
- Mobile user behavior analytics pipeline (screen views, button clicks, funnel steps)
- Mobile app error telemetry (`/api/analytics/errors`)
- Mobile performance telemetry (`/api/analytics/performance`)
- Backup utilities and scheduled backup support

## Quick Start

1. Install dependencies:

```bash
npm ci
```

2. Create `.env` from template:

```bash
Copy-Item .env.example .env
```

3. Minimum required local env values:

```env
JWT_SECRET=replace-with-a-strong-secret
EXPO_PUBLIC_API_URL=https://merokitab.onrender.com
```

Generate a secure JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

4. Start backend:

```bash
npm run server:dev
```

5. Start Expo app:

```bash
npm run start
```

## Scripts

- `npm run server:dev`: start backend in development
- `npm run server:build`: build backend bundle into `server_dist/`

- `npm run test`: run test suite
- `npm run e2e:build:android`: build Android app + instrumentation for Detox
- `npm run e2e:test:android`: run Android E2E tests (Detox)
- `npm run e2e:mobile`: build and run Android E2E tests end-to-end
- `npm run lint`: run lint checks
- `npx tsc --noEmit`: type-check codebase

## Mobile E2E Testing (Detox)

This project now includes Android mobile E2E tests in `e2e/` using Detox.

### Prerequisites

- Android SDK + emulator installed
- An AVD named `Pixel_6_API_34` (or update `.detoxrc.js` with your AVD name)
- Node modules installed (`npm install`)

### Run E2E Tests

```bash
npm run e2e:mobile
```

Or run in steps:

```bash
npm run e2e:build:android
npm run e2e:test:android
```

Current E2E coverage includes onboarding and auth-screen navigation flows.

## Environment Notes

Use `.env.example` as source of truth.

Important production settings:

- `NODE_ENV=production`
- Strong `JWT_SECRET` (32+ chars)
- `CORS_ORIGINS` configured explicitly
- `ALLOW_LOCALHOST_CORS=false`
- `AUTO_CONFIRM_PAYMENTS_IN_DEV=false`
- `ALLOW_SOCIAL_DEV_LOGIN=false`
- `PAYMENT_RECONCILE_TOKEN` set
- `DB_BACKUP_TOKEN` set
- `DB_BACKUP_INTERVAL_MS` and retention configured
- `RESET_PASSWORD_BASE_URL` and `EMAIL_VERIFICATION_BASE_URL` configured

Optional observability:

- `SENTRY_DSN`
- `SENTRY_TRACES_SAMPLE_RATE`
- `LOG_LEVEL`
- `EXPO_PUBLIC_ANALYTICS_ENABLED` (default `true`)

## Product Analytics and Monitoring

The mobile app now emits:

- screen visits (`screen_view`)
- button interactions (`button_click`)
- funnel progress/drop-off steps (`funnel_step`)
- app/API errors
- performance metrics (duration-based)

Backend ingestion endpoints:

- `POST /api/analytics/events`
- `POST /api/analytics/errors`
- `POST /api/analytics/performance`

Storage model:

- Dedicated tables: `analytics_events`, `app_errors`, `app_performance_metrics`
- Unified log table: `analytics_logs` (all telemetry also lands here for centralized querying/auditing)

Admin insights endpoint:

- `GET /api/admin/analytics/insights?hours=24`

Insights now include:

- `topScreens` (most visited screens)
- `topButtons` (most clicked actions)
- `funnelSteps` (raw step counts)
- `funnelDropOffs` (started vs success sessions and drop-off rate)
- `errors` (app-side error trends)
- `slowestMetrics` (slow operations)

This complements Render runtime metrics by adding user-journey and product-behavior visibility.

## Ops Documentation

- [Production Deployment Guide](./PRODUCTION_DEPLOYMENT.md)

## Health and Monitoring Endpoints

- `GET /healthz`
- `GET /readyz`
- `GET /metrics`

## Internal Operational Endpoints

Require shared secrets in headers:

- `POST /api/internal/payments/reconcile` with `x-reconcile-token`
- `POST /api/internal/db/backup` with `x-backup-token`

## Data Layer

Primary deployment target is PostgreSQL + shared blob storage.

- Azure Blob is supported for uploads (with local `/uploads` fallback if not configured).

