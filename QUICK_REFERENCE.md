# Quick Reference

## Run Commands

```bash
npm run server:dev
npm run start
npx tsc --noEmit
npm run lint
npm run test
npm run server:build
```

## Key Security Features Now Active

- strict JWT handling (production secret required, min length check)
- security headers (Helmet, CSP, HSTS in production)
- strict CORS allowlist
- HTTPS enforcement in production
- targeted rate limits:
  - signup/login/social
  - forgot/reset verification endpoints
  - payment endpoints
  - chat endpoints
  - image upload endpoints
- Zod validation on high-risk routes
- secure image upload checks (mime + signature + dimension limits)
- deterministic book-image quality heuristics
- password reset flow
- email verification flow
- optional login 2FA challenge flow
- payment audit/event APIs and realtime status pushes
- GDPR export and delete/anonymize endpoints
- structured logging + optional Sentry
- DB backup utilities + scheduler

## Important Endpoints

### Auth
- `POST /api/auth/signup`
- `POST /api/auth/verify-email`
- `POST /api/auth/resend-verification`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/2fa/enable`
- `POST /api/auth/2fa/disable`

### Payments
- `POST /api/payments/esewa/initiate`
- `POST /api/payments/khalti/initiate`
- `POST /api/payments/verify`
- `GET /api/orders/:id/payment-events`
- `GET /api/payments/audit`
- `POST /api/payments/reconcile`

### Privacy / Compliance
- `GET /api/privacy/export`
- `POST /api/privacy/delete`

### Ops
- `GET /healthz`
- `GET /readyz`
- `GET /metrics`
- `POST /api/internal/payments/reconcile` (`x-reconcile-token`)
- `POST /api/internal/db/backup` (`x-backup-token`)

## Production Defaults To Set

```env
NODE_ENV=production
JWT_SECRET=<strong-secret>
CORS_ORIGINS=https://app.yourdomain.com
ALLOW_LOCALHOST_CORS=false
AUTO_CONFIRM_PAYMENTS_IN_DEV=false
ALLOW_SOCIAL_DEV_LOGIN=false
EXPOSE_DEV_TOKENS=false
PAYMENT_RECONCILE_TOKEN=<secret>
DB_BACKUP_TOKEN=<secret>
```

## Notes

- SQLite remains default storage; use PostgreSQL + shared storage for horizontal scaling.
- Full endpoint specs: `API_REFERENCE.md`
- Deployment guide: `PRODUCTION_DEPLOYMENT.md`
