# Production Deployment Guide

Last updated: 2026-02-26

This guide is for deploying the hardened Mero Kitab backend safely in production.

## 1. Environment Requirements

Create `.env.production` and set at least:

```env
NODE_ENV=production
PORT=10000

JWT_SECRET=<32+ char strong secret>
CORS_ORIGINS=https://app.yourdomain.com
ALLOW_LOCALHOST_CORS=false
TRUST_PROXY_HOPS=1

AUTO_CONFIRM_PAYMENTS_IN_DEV=false
ALLOW_SOCIAL_DEV_LOGIN=false
EXPOSE_DEV_TOKENS=false

RESET_PASSWORD_BASE_URL=https://app.yourdomain.com/reset-password
EMAIL_VERIFICATION_BASE_URL=https://app.yourdomain.com/verify-email

PAYMENT_RECONCILE_TOKEN=<random-secret>
PAYMENT_RECONCILE_INTERVAL_MS=300000
PAYMENT_RECONCILE_BATCH_SIZE=100
PAYMENT_PENDING_EXPIRE_MINUTES=60

DB_BACKUP_TOKEN=<random-secret>
DB_BACKUP_DIR=backups
DB_BACKUP_INTERVAL_MS=86400000
DB_BACKUP_RETENTION_DAYS=14

LOG_LEVEL=info
SENTRY_DSN=
SENTRY_TRACES_SAMPLE_RATE=0
```

Generate secure values:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 2. Build and Start

```bash
npm ci
npm run server:build
NODE_ENV=production node server_dist/index.js
```

For Expo static builds, keep your existing mobile/web pipeline as configured.

## 3. Reverse Proxy and HTTPS

Required:
- terminate TLS at proxy/load balancer
- forward `X-Forwarded-Proto: https`
- forward host headers

Why:
- app enforces HTTPS in production
- app sets HSTS and strict headers

## 4. Security Controls Implemented

- JWT secret enforcement (startup fails if missing/weak)
- Helmet + CSP + HSTS
- strict production CORS allowlist
- HTTPS-only enforcement
- endpoint-specific rate limiting
- Zod validation on critical auth/payment/chat/order/upload routes
- secure upload filtering with image signature checks
- deterministic book-image quality heuristics
- password reset + email verification tokens
- optional login 2FA challenge flow
- payment audit event tracking and retrieval endpoints
- real-time payment status pushes over WebSocket
- GDPR export + account anonymization APIs

## 5. Operational Controls Implemented

- structured logs via Winston
- optional Sentry error capture (`SENTRY_DSN`)
- health endpoints: `/healthz`, `/readyz`
- metrics endpoint: `/metrics`
- internal payment reconcile endpoint (token-protected)
- internal DB backup endpoint (token-protected)
- scheduled backup and scheduled reconciliation support

## 6. Backups and Recovery

### Scheduled
Set:
- `DB_BACKUP_INTERVAL_MS` to desired interval
- `DB_BACKUP_RETENTION_DAYS` to desired retention

### On-demand

```bash
curl -X POST \
  -H "x-backup-token: <DB_BACKUP_TOKEN>" \
  https://api.yourdomain.com/api/internal/db/backup
```

### Recovery
- stop application
- replace DB with selected backup snapshot
- restart service
- validate `/readyz` and a small API smoke test

## 7. Payment Reconciliation

Scheduled job runs automatically when:
- `PAYMENT_RECONCILE_INTERVAL_MS > 0`

On-demand internal trigger:

```bash
curl -X POST \
  -H "x-reconcile-token: <PAYMENT_RECONCILE_TOKEN>" \
  https://api.yourdomain.com/api/internal/payments/reconcile
```

## 8. Monitoring Checklist

- uptime monitors on `/healthz` and `/readyz`
- alert on non-2xx/5xx spikes
- alert on backup failure
- alert on payment reconciliation failure
- monitor `payment_events` volume and status mix
- monitor auth and rate-limit errors

## 9. Data-Layer Scaling Note

Default storage is PostgreSQL.
 
 For multi-instance horizontal scaling:
- move uploads to shared object storage (S3-compatible)
- use shared rate-limit store and shared WebSocket scaling strategy

## 10. Pre-Go-Live Checklist

- [ ] production `.env` complete
- [ ] HTTPS + domain configured
- [ ] strong `JWT_SECRET` set
- [ ] CORS allowlist tested
- [ ] payment credentials and callbacks validated
- [ ] reset/verification URLs configured
- [ ] backup schedule validated
- [ ] reconcile schedule validated
- [ ] tests/lint/typecheck/build passed
- [ ] incident and rollback runbook reviewed
