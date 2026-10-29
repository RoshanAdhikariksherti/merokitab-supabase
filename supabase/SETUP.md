# Supabase setup for MeroKitab

Migrations in `supabase/migrations/` create the schema, RLS and Storage buckets. Everything
below has to be done in the dashboard (or via CLI) because it is not expressible in SQL.

## 1. Apply the migrations

Either with the CLI:

```bash
npx supabase init                 # first time only, creates supabase/config.toml
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push              # uses the direct DB connection, not the pooler
```

or by pasting `supabase/complete_schema.sql` into a **fresh** project's SQL Editor. That file
is the five migrations concatenated in filename order and is regenerated with
`npm run supabase:complete`; the validator fails if the committed copy is stale. On a project
that already has some of the schema, apply the individual files instead so each step is
recorded.

Do not skip 000002: the RLS policies in 000003 call helper functions it defines.

`20261029000004_storage_buckets_policies.sql` needs more than a plain `create policy`:
`storage.objects` is owned by `supabase_storage_admin`, and `postgres` is not a member of that
role. `CREATE POLICY` / `DROP POLICY` still work because Supabase's `supautils.policy_grants`
allows them — the same path the Dashboard Storage → Policies editor uses — but
`ALTER TABLE … ENABLE ROW LEVEL SECURITY` needs real ownership and fails with `42501`. The file
therefore **verifies** that RLS is already enabled and raises a readable error instead of
attempting to enable it. Supabase ships it on; if it were ever off, every policy would be inert.
Both buckets and policies are safe to re-run: buckets use `on conflict (id) do update` and every
policy is dropped before it is created.

Its policies key ownership off the object **path** (`books/<user id>/…`, `avatars/<user id>/…`,
`softcopies/<seller id>/<book id>/…`, `chats/<chat id>/<uploader id>/…`), never
`storage.objects.owner`: that column is deprecated and stays NULL on newer projects, so an
`owner = auth.uid()` policy silently rejects every upload. Identity comes from `auth.uid()`,
which parses fine because the policies are created as `postgres` (a previous draft switched to
`supabase_storage_admin` and had to work around `permission denied for schema auth`; that
switch is gone).

Copies of paid PDFs are **not** readable by buyers through RLS at all — `softcopies` is
private and only the seller can select. A buyer gets a short-lived signed URL from the Edge
Function that verifies their paid order first, which is also how the file stays unlistable.

## 2. Environment variables

| Variable | Where it is read | Notes |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | app (`lib/supabase.ts`) | Project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | app | Publishable; RLS is what restricts it |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions only | Never `EXPO_PUBLIC_`, never in the app bundle |
| `SUPABASE_DB_URL` | CLI migrations | **Direct** connection (`db.<ref>.supabase.co:5432`), the pooler will not accept DDL |
| `SUPABASE_PROJECT_REF` | CLI | |

## 3. Auth → URL configuration

- **Site URL**: `http://localhost:8081` in development; the production web origin otherwise.
- **Redirect URLs** (allow-list). Native redirects are not web redirects, so all four are needed:
  - `merokitab://**` — production build deep link (scheme from `app.json`)
  - `exp://**` — Expo Go during development
  - `http://localhost:8081**` — web development
  - the production web origin, if web is shipped

## 4. Auth → Providers

- **Email**: keep enabled. With `EXPOSE_DEV_TOKENS` gone, verification and reset emails only work
  once Auth → SMTP is configured with a real provider, otherwise users cannot complete signup.
- **Google**: add the OAuth client IDs. Supabase holds the client secret server side, which
  replaces `GOOGLE_WEB_CLIENT_SECRET` and the per-platform `EXPO_PUBLIC_GOOGLE_*_CLIENT_ID` values.
- **Confirm email**: required, to keep today's "verify before you can log in" behaviour
  (`server/routes/auth.ts:232` currently returns 403 for an unverified account).

## 5. Edge Function secrets

Set with `npx supabase secrets set`:

- `SERVICE_ROLE_KEY` (set automatically by Supabase for every function)
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_BASE64` — see *FCM service
  account* below
- `ESEWA_SECRET_KEY`, `KHALTI_SECRET_KEY`, `KHALTI_WEBHOOK_SECRET`
- `SMTP_*` if reset mail is sent from a function instead of Auth

### FCM service account (push notifications)

The app registers a native device token ([context/AppContext.tsx:1693](../context/AppContext.tsx))
and sending uses the Firebase Admin SDK ([server/routes/helpers.ts:769](../server/routes/helpers.ts)),
so push needs one Google service account per environment. Only the credential is documented
here; no key material belongs in the repository, `.env.example`, or the Expo bundle.

**1. Firebase / Google Cloud setup (one-time per project)**

- Register Firebase apps matching the identity in `app.json`: Android package `com.merokitab`,
  iOS bundle id `com.merokitab`. A device token minted for a different package belongs to a
  different Firebase project and is rejected with `SENDER_ID_MISMATCH`.
- Enable **Firebase Cloud Messaging API** (`fcm.googleapis.com`) in the Google Cloud console.
  The legacy server keys were retired in 2024; the Admin SDK always uses HTTP v1, which needs
  this API enabled.
- Create the service account either way:
  - Firebase console → Project settings → Service accounts → **Generate new private key**
    (the JSON downloads exactly once), or
  - Google Cloud IAM: a service account with role **Firebase Admin SDK Administrator Service
    Agent** (`roles/firebase.sdkAdminServiceAgent`). The minimum permission needed to send is
    `cloudmessaging.messages.create`; Owner or Editor is more than this flow needs.
- iOS only: Firebase console → Cloud Messaging → upload an APNs auth key (`.p8` file, Key ID,
  Team ID). FCM reaches iOS through APNs; without the key, sends fail with
  `THIRD_PARTY_AUTH_ERROR`.

**2. What the JSON must contain**

| Field | Used for |
| --- | --- |
| `type` = `service_account` | Sanity check performed by the Admin SDK |
| `project_id` | The Firebase project that owns the Android/iOS app; must match the app registration |
| `private_key` | RSA PEM used to sign the OAuth2 assertion |
| `client_email` | Service-account identity (`…@<project>.iam.gserviceaccount.com`) |
| `token_uri` | `https://oauth2.googleapis.com/token` |

`private_key_id`, `client_id`, `auth_uri`, `auth_provider_x509_cert_url`, `client_x509_cert_url`
and `universe_domain` are passed through untouched. A file that is not valid JSON is reported as
`invalid`; one that parses but lacks a required field fails inside `initializeApp()` and logs
`Failed to initialize Firebase Admin SDK`, leaving `/readyz` at `initialized: false`.

**3. Where the credential lives**

| Runtime | Variable | Notes |
| --- | --- | --- |
| Supabase Edge Functions | `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_BASE64` | `npx supabase secrets set NAME=value`; base64 recommended |
| Local Express server | same two names | [helpers.ts:61-88](../server/routes/helpers.ts) reads JSON first, then base64 |
| Local Express, non-production only | `credentials.json` | Read from the repo root; already in `.gitignore` |

Prefer the base64 form: shells, `.env` files and CI variable editors routinely mangle the
newlines inside `private_key`, and the resulting failure is an opaque
`invalid_grant: Invalid JWT Signature`. Encode with:

```bash
base64 -w0 service-account.json                 # Linux / macOS
[Convert]::ToBase64String([IO.File]::ReadAllBytes("service-account.json"))   # PowerShell
```

Never expose either variable with an `EXPO_PUBLIC_` prefix — that would inline the private key
into the app bundle. `.env.example` contains empty placeholders only.

**4. Client build prerequisites (currently missing)**

- `google-services.json` (Android) for package `com.merokitab`, from the same Firebase project.
  It is deliberately git-ignored (`.gitignore:23`), so every build needs it injected
  out-of-band — an EAS file secret or a local file. `app.json` has no
  `android.googleServicesFile` today, so release builds have no FCM sender and
  `getDevicePushTokenAsync()` cannot return a token. This gap predates the Supabase migration.
- iOS builds need the APNs key from step 1; no extra file is added to the repo.
- `expo-notifications` is installed. Its config plugin is only needed for notification
  icon/colour/sound defaults, not for token registration.

**5. Verifying the configuration**

While the Express server still exists, `/readyz` reports the credential source
(`env_json` / `env_base64` / `file` / `none` / `invalid`) and returns 503 with reason
`firebase_push_not_ready` when `REQUIRE_FIREBASE_PUSH=true` and the SDK is not initialised.
Once the push Edge Function exists, register a device and send one notification: success is
HTTP 200 with a `name` of `projects/<project_id>/messages/<id>`.

**6. Failure modes**

| Symptom | Cause |
| --- | --- |
| `invalid_grant: Invalid JWT Signature` | `private_key` newlines corrupted; send the base64 variant |
| `403 PERMISSION_DENIED` | FCM API not enabled, or the role lacks `cloudmessaging.messages.create` |
| `SENDER_ID_MISMATCH` | Device token belongs to a different Firebase project than `google-services.json` |
| `UNREGISTERED` / `registration-token-not-registered` | Stale token; clear `users.push_token` for that device |
| `THIRD_PARTY_AUTH_ERROR` (iOS) | APNs key missing or expired in Firebase |
| Log `Firebase credentials not configured; push notifications are disabled` | Neither env var set and no `credentials.json` |

**7. Rotation**

Generate a new private key, update the secret, then delete the old key in IAM. Nothing in the
repository or the app changes, and no rebuild is required — only the function picks up the new
value on its next cold start.

## 6. Realtime

The migrations add `messages`, `chats`, `notifications` and `books` to the
`supabase_realtime` publication and set `REPLICA IDENTITY FULL` so UPDATE/DELETE payloads carry
the whole row. Typing indicators and online presence use Realtime **Presence/Broadcast** channels,
which need no table but do need the client to subscribe as the signed-in user.

## 7. Validation without a project

`supabase/tests/offline/run.sh` builds a throwaway Postgres cluster in a temp directory,
stands in `auth.users`, `storage.objects` and the three Supabase roles, applies every
migration, runs `supabase/tests/rls_integrity.sql` as 19 behavioural assertions, dumps the
result, restores it into a second database and runs the same suite again, then installs
`complete_schema.sql` into a third database and checks the same 19 assertions there. It also
fails if `complete_schema.sql` no longer matches the migrations.

```bash
npm run supabase:validate        # or: bash supabase/tests/offline/run.sh
PG_BIN="/c/Program Files/PostgreSQL/18/bin" MK_PORT=5434 bash supabase/tests/offline/run.sh
```

Nothing is written to the repository and no credentials are used. It needs Postgres 15+
binaries on the machine and a free port.

## 8. Backup and restore

`.github/workflows/db-backup.yml` runs `pg_dump` daily, verifies the archive, uploads it to
a private `db-backups` bucket and prunes past the retention window. Supabase free-tier
projects have no automatic dump schedule, and a Deno Edge Function cannot shell out to
`pg_dump`, so CI is the only place that can do it without paying for PITR.

Dashboard configuration it expects:

- Secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_DB_URL` using the
  **direct** connection (`db.<ref>.supabase.co:5432`), not the pooled `:6543` endpoint —
  `pg_dump` needs a session connection.
- A **private** bucket named `db-backups`, with RLS denying `anon` and `authenticated` so a
  leaked anon key cannot list or delete dumps.
- Set `PG_MAJOR` to the project's Postgres major if it is not 17; the job checks this and
  fails with an instruction rather than writing a dump that cannot be taken.

Restore drill (run it on a schedule, not only after an incident):

```bash
createdb mkrestore
gunzip -c merokitab-<stamp>.sql.gz | psql -d mkrestore   # must report no ERROR
bash supabase/tests/offline/run.sh                        # same suite, restored copy
```

Two facts worth keeping in mind, both learned from running this:

- Do not add `--no-privileges` or `--no-owner` to the dump. The drill caught exactly that:
  with those flags the restore produces a database whose object counts match the source
  while every client role is locked out — healthy-looking and unusable.
- Realtime needs `wal_level = logical`. Supabase sets this; a self-hosted instance may not,
  and the publication then silently delivers nothing.

The in-app job inherited from Render is not a backup: `createDatabaseBackup()` in
`server/database.ts` returns a hard-coded `{ mode: "managed-postgres", backupPath: null }`
and writes no file, and `POST /api/backups` reports `ok: true` for it. It is deleted with the
rest of the server in the Render removal step rather than ported.
