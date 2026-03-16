# Render Deployment: Required Environment Variables Checklist

Add these variables in your Render service's Environment tab. All are required for full functionality:

## PostgreSQL (PGSQL)
- `DATABASE_URL` — Your Render Postgres connection string
- `PG_POOL_MAX` (optional, default 40)
- `PG_IDLE_TIMEOUT_MS` (optional, default 30000)
- `PG_CONNECT_TIMEOUT_MS` (optional, default 10000)
- `PG_SSL` (optional, set to `false` to disable SSL)

## JWT Auth
- `JWT_SECRET` — At least 32 characters (required in production)

## FCM (Firebase Cloud Messaging)
- `FIREBASE_SERVER_KEY` — Your Firebase server key

## Azure Blob Storage (for persistent uploads)
- `AZURE_STORAGE_CONNECTION_STRING` — (preferred, full connection string)
- OR all of:
  - `AZURE_STORAGE_ACCOUNT`
  - `AZURE_STORAGE_KEY`
  - `AZURE_STORAGE_CONTAINER` (default: `merokitab-uploads`)
  - `AZURE_STORAGE_PUBLIC_BASE_URL` (optional, for public URLs)

## Google OAuth (for social login)
- `GOOGLE_OAUTH_CLIENT_IDS` — Comma-separated list of allowed Google client IDs

## Sentry (optional, for error monitoring)
- `SENTRY_DSN` — Sentry DSN (if using Sentry)
- `SENTRY_TRACES_SAMPLE_RATE` (optional, e.g. `0.1`)

## Payment Providers (if using eSewa/Khalti)
- `ESEWA_BASE_URL` (optional, default: `https://rc-epay.esewa.com.np`)
- `KHALTI_BASE_URL` (optional, default: `https://dev.khalti.com`)

## Other (recommended for production)
- `NODE_ENV=production`
- `TRUST_PROXY_HOPS=1` (if using a proxy/load balancer)
- `CHAT_RATE_LIMIT_PER_MIN` (optional, default: unlimited)
- `API_RATE_LIMIT_PER_MIN` (optional, default: unlimited)
- `WS_CHAT_RATE_LIMIT_PER_10S` (optional, default: 400)

---

## Frontend (Expo/React Native)
- Only use `EXPO_PUBLIC_*` for non-secret, public config (API URLs, public OAuth client IDs)
- **Never** put secrets in `EXPO_PUBLIC_*` variables

---

## Troubleshooting
- If uploads are not persistent: Azure Blob env vars are missing.
- If push notifications fail: FCM server key is missing.
- If sockets fail: Check CORS and Render WebSocket support.
- If server fails to start: Check for missing/invalid `DATABASE_URL` or `JWT_SECRET`.

---

**After setting all variables, redeploy your service.**

For more details, see Render and provider documentation.