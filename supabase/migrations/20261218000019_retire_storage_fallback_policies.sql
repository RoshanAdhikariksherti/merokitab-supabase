-- Retire the Supabase Storage fallback write path.
--
-- Migration 20261209000018 re-created the media buckets and per-user INSERT
-- policies as a fallback for when Cloudinary secrets were missing. The client
-- and edge functions are now Cloudinary-only: the upload-signature function
-- returns 503 instead of falling back, and lib/cloudinary.ts no longer writes
-- to a bucket. Those INSERT policies therefore left a live authenticated write
-- path into buckets the product has retired.
--
-- This migration removes ONLY the fallback INSERT policies so no client can
-- write to Supabase Storage any more. It deliberately does NOT drop the buckets
-- or their objects: existing files are production data and are moved by the
-- server-side scripts/migrate-storage-to-cloudinary.js backfill. Removing the
-- now-empty buckets stays a separate, documented manual step (see AUDIT.md).

do $retire_storage_fallback$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "mk_storage_fallback_book_covers_insert" on storage.objects';
    execute 'drop policy if exists "mk_storage_fallback_avatars_insert" on storage.objects';
    execute 'drop policy if exists "mk_storage_fallback_softcopies_insert" on storage.objects';
    execute 'drop policy if exists "mk_storage_fallback_chat_media_insert" on storage.objects';
  end if;
end
$retire_storage_fallback$;
