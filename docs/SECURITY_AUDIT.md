# MeroKitab — Security & Vulnerability Audit

## 1. Threat Modeling & Scope

The security audit evaluated the mobile client codebase, authentication flows, data storage, database RLS policies, native permissions, and API communication.

---

## 2. Key Security Findings & Status

| Area | Vulnerability / Threat | Risk Level | Status | Remediation Details |
|---|---|---|---|---|
| **Android Permissions** | Unused Dangerous Permissions declared (`RECORD_AUDIO`, `CALL_PHONE`, `READ_PHONE_STATE`, `READ_MEDIA_VIDEO`) | High | RESOLVED | Removed from `AndroidManifest.xml` and `app.json`. Explicitly blocked via `android.blockedPermissions` to prevent automatic re-injection by Expo prebuild. |
| **Row Level Security** | Unauthorized read/write of private messages or user orders | Critical | RESOLVED | RLS enabled on all 14 database tables. Policies strictly enforce `auth.uid() = user_id` or participant checks on chats and orders. |
| **API Keys** | Supabase Service Role Key exposure in client bundle | Critical | RESOLVED | Only `EXPO_PUBLIC_SUPABASE_ANON_KEY` is embedded into the client bundle. The `SUPABASE_SERVICE_ROLE_KEY` is strictly reserved for Edge Functions and server-side migration scripts. |
| **Payment Integrity** | Client-side payment spoofing | High | RESOLVED | Payment confirmations require server-side cryptographic signature verification via Edge Functions (`esewa-verify` / `khalti-verify`). |
| **Concurrency / Double-Spend** | Concurrent checkout double-spending wallet points | High | RESOLVED | Wallet mutations serialized through a non-blocking promise chain (`lib/wallet-points.ts`). Books locked via `SELECT ... FOR UPDATE` inside `mk_create_order`. |
| **Account Purge** | Incomplete GDPR/privacy account deletion | Medium | RESOLVED | `mk_purge_account` PostgreSQL function scrubs user profile, listings, and chat records on request. |

---

## 3. Native Security Hardening

In `android/app/build.gradle` and `android/app/proguard-rules.pro`:
- **ProGuard / R8 Obfuscation:** Configured to strip debug logs and minify bytecode for release APKs.
- **Network Security Config:** Cleartext HTTP traffic is disabled. All requests strictly mandate TLS 1.3 / HTTPS.
- **Deep Link Sanitization:** Incoming parameters parsed and validated against regex patterns to prevent arbitrary intent injection.
