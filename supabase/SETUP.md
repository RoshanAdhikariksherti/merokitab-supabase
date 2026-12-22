# Supabase setup

The Expo app uses Supabase Auth, PostgreSQL, Realtime, and Edge Functions. Cloudinary stores
book covers, avatars, chat attachments, and softcopy PDFs. PostgreSQL remains the primary
application database. Keep the existing schema and migration history; do not reset or recreate
a project containing application data.

## Client configuration

Set these in the Expo/EAS environment for each build:

- `EXPO_PUBLIC_SUPABASE_URL`: the Supabase project URL.
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`: the project's publishable/anon key. RLS is required because
  this key is public.
- `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME`: the Cloudinary cloud name used to render public media.
- `EXPO_PUBLIC_APP_URL`: optional web return URL used by the Khalti checkout flow.
- Optional AdMob and analytics flags are listed in `.env.example`.

Never expose a service-role key, database password, payment secret, or Firebase service-account
credential through an `EXPO_PUBLIC_` variable. `lib/supabase.ts` only constructs the client from
the public URL/key. Edge Function secrets belong in Supabase's server-side secret store.

## Migrations

The ordered SQL files in `supabase/migrations/` define the schema, constraints, indexes, triggers,
RLS, Realtime publication, RPCs, and execute grants. Before deployment, compare
the remote project's migration history and schema with these files. Back up data and review the
resulting SQL before applying changes to a production project.

For a linked project, use the Supabase CLI after reviewing its target and pending migrations:

```sh
npx supabase link --project-ref <PROJECT_REF>
npx supabase migration list
npx supabase db push --dry-run
npx supabase db push
```

The `supabase/complete_schema.sql` file is a generated aggregate for review/testing; it is not a
replacement for tracking migrations on a populated project. `npm run supabase:complete` rebuilds
it from migration files. The offline validator is `npm run supabase:validate`; it requires Bash
and PostgreSQL binaries and does not contact a remote project.

## Authentication

Configure the Supabase Auth site URL, email/SMTP delivery, and allowed redirect URLs in the
dashboard for the app's configured scheme (`merokitab://`), Expo development, and any production
web origin. Configure OAuth providers and their secrets in Supabase Auth. Confirm that the
redirect URL used by `lib/supabase-auth.ts` is allow-listed before releasing OAuth or email links.

## Edge Functions

Functions under `supabase/functions/` perform privileged account operations, Cloudinary upload
signing and private media URL issuance, payment provider requests, FCM delivery, and image detection.
Deploy the updated functions and configure provider credentials with `supabase secrets` or the
dashboard. Cloudinary's API secret and payment credentials must remain server-side.

The `notify` function drains the database `push_jobs` queue. Configure a trusted scheduled caller
with the function's expected service authorization or `NOTIFY_CRON_SECRET`; do not call it from
an unauthenticated client. FCM delivery additionally requires `FIREBASE_SERVICE_ACCOUNT_JSON`
or `FIREBASE_SERVICE_ACCOUNT_BASE64`. Native push also requires the appropriate Firebase app
configuration and iOS APNs setup. Until these are deployed and tested, push delivery is
unverified; in-app notification records are stored in PostgreSQL.

## Cloudinary media

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` as Supabase Edge
Function secrets. Set only `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME` in each Expo/EAS build. The app
requests a short-lived upload signature from an authenticated Edge Function and sends files
directly to Cloudinary; the API secret never enters the app. Covers and avatars are public media.
Chat images and PDFs use authenticated delivery. Chat links require chat membership, and the
softcopy function checks the existing purchase/free-listing RPC before issuing an expiring link.

Deploy the media Edge Functions (`cloudinary-upload-signature`, `cloudinary-media-url`,
`softcopy-url`) and apply the policy cleanup migration (`supabase db push`).

## Realtime

Messages are persisted in PostgreSQL and synchronized by Postgres Changes subscriptions. RLS
limits row access to authorized participants. Typing and online state use ephemeral Realtime
Broadcast/Presence. The client removes channels when its chat controller disconnects. Verify
publication membership and policies on the deployed project.

## Historical external media

Existing HTTPS media URLs outside the old Supabase project are preserved by `lib/media.ts` for
legacy records. This transfer covers files currently stored in the Supabase buckets.

## Backup workflow

`.github/workflows/db-backup.yml` is an administrative backup job. It uses `pg_dump` against the
Supabase direct database connection and stores verified archives as private GitHub Actions
artifacts with configurable retention. `SUPABASE_DB_URL` belongs in GitHub Actions secrets, not
the Expo environment. Confirm artifact access, retention policy, and restore procedure before
enabling scheduled backups.
