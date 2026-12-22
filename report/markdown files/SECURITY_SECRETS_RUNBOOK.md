# Security Secrets Runbook

This runbook closes the final gap after config hardening: leaked secrets must be rotated and historical commits must be cleaned.

## 1) Rotate and Revoke Exposed Secrets Immediately

Rotate all exposed credentials in providers first, then update Supabase Edge Function / project secrets.

- `JWT_SECRET`
- `GOOGLE_WEB_CLIENT_SECRET`
- `SMTP_USER` / `SMTP_PASS` (and app password)
- `PAYMENT_RECONCILE_TOKEN`
- `FIREBASE_SERVICE_ACCOUNT_BASE64` (create a new service account key)
- `ESEWA_SECRET_KEY`
- `KHALTI_SECRET_KEY`
- `KHALTI_WEBHOOK_SECRET`
- `AZURE_STORAGE_CONNECTION_STRING`

After rotation:

1. Update values in the Supabase project (Dashboard → Settings → API, and `supabase secrets set` for Edge Functions).
2. Redeploy the affected Edge Functions.
3. Invalidate old sessions/tokens where applicable.

## 2) Confirm Secrets Live Only in Supabase (No Client-Side Exposure)

Sensitive values are stored only as Supabase project secrets / Edge Function secrets, never in `EXPO_PUBLIC_*` client variables.

Verify in Supabase:

- Server-only secrets are set via `supabase secrets set` and read inside Edge Functions.
- `EXPO_PUBLIC_*` vars contain only non-secret config (Supabase URL/anon key, Cloudinary cloud name, public OAuth client IDs).

## 3) Clean Existing Git History (Required)

Even after untracking files, old commits still contain secrets. Rewrite history and force push.

### Option A (preferred): git-filter-repo

Install tool (once):

```bash
pip install git-filter-repo
```

Run from repo root:

```bash
git filter-repo \
  --path credentials.json \
  --path .env.development \
  --path .env.production \
  --invert-paths
```

Then force push rewritten history:

```bash
git push --force --all
git push --force --tags
```

### Option B: BFG Repo-Cleaner

Use BFG to delete tracked secret files and replace known token patterns.

## 4) Post-Cleanup Verification

Search for leaked values in current repo state:

```bash
rg -n "JWT_SECRET|GOOGLE_WEB_CLIENT_SECRET|SMTP_PASS|PAYMENT_RECONCILE_TOKEN|credentials.json" .
```

Search in full history:

```bash
git log -p --all | rg -n "GOCSPX-|smtp|JWT_SECRET|PAYMENT_RECONCILE_TOKEN|BEGIN PRIVATE KEY"
```

No hits should remain for old secrets.

## 5) Team Coordination After History Rewrite

All collaborators must re-clone or hard-reset to new history:

```bash
git fetch origin
git reset --hard origin/main
```

If anyone pushes old history, secret leaks can reappear.
