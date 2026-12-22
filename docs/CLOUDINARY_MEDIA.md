# MeroKitab media files

Supabase remains responsible for authentication, PostgreSQL, Realtime, and Edge Functions.
Cloudinary handles image and PDF files.

## Configuration

Add these values to the Expo/EAS environment:

- `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME`
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

Add the Cloudinary credentials as Supabase Edge Function secrets:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

The API secret must stay server-side. The app asks the `cloudinary-upload-signature` function
for a short-lived signature and sends the file directly to Cloudinary.

## Media access

| Media | Delivery | Authorization |
|---|---|---|
| Book covers | Public Cloudinary image URL with automatic format and size transforms | Authenticated upload signature; public reads |
| Avatars | Public Cloudinary image URL | Authenticated upload signature; public reads |
| Chat images | Authenticated Cloudinary delivery with an expiring download URL | Sender must be a chat participant to upload; chat members must be participants to view |
| Softcopy PDFs | Authenticated Cloudinary delivery with an expiring download URL | Existing Supabase entitlement RPC checks the seller, free listing, or completed purchase |

PostgreSQL continues storing stable media paths. The app maps those paths to Cloudinary IDs, so
database rows and Supabase business logic keep their existing shape.

## Transfer and removal

The one-time transfer command reads every old bucket, copies its files to deterministic Cloudinary
IDs, and checks both the uploaded byte count and MD5 checksum. It leaves the originals intact when
run with `--migrate`. Only `--migrate-and-delete` removes source files and buckets, and it does so
after every upload has passed verification:

```sh
node scripts/migrate-supabase-storage-to-cloudinary.mjs
```

Then choose one transfer mode. `--migrate` copies and verifies while keeping the originals:

```sh
node scripts/migrate-supabase-storage-to-cloudinary.mjs --migrate
```

Use `--migrate-and-delete` for the verified transfer followed by source removal:

```sh
node scripts/migrate-supabase-storage-to-cloudinary.mjs --migrate-and-delete
```

The inventory-only command needs `EXPO_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
Migration additionally needs `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
`CLOUDINARY_API_SECRET`. The script loads local `.env` files without printing secret values. Run
the inventory-only command first to see the source bucket and file counts.

After the transfer, deploy the updated functions individually:

```sh
npx supabase functions deploy cloudinary-upload-signature
npx supabase functions deploy cloudinary-media-url
npx supabase functions deploy softcopy-url
npx supabase functions deploy detect-book-image
```

Apply `20261208000017_remove_file_bucket_policies.sql` after checking the remote migration
history. The local Supabase configuration keeps file uploads disabled.
