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
- `npm run lint`: run lint checks
- `npx tsc --noEmit`: type-check codebase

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

## API and Ops Documentation

- [API Reference](./API_REFERENCE.md)
- [Production Deployment Guide](./PRODUCTION_DEPLOYMENT.md)
- [Quick Reference](./QUICK_REFERENCE.md)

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

