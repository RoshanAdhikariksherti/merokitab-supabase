-- Retire policies left by the old file bucket deployment. The transfer script moves and
-- verifies every asset before it removes the now-empty buckets through the provider API.
do $cleanup_file_policies$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "book_covers_public_read" on storage.objects';
    execute 'drop policy if exists "book_covers_owner_write" on storage.objects';
    execute 'drop policy if exists "book_covers_owner_update" on storage.objects';
    execute 'drop policy if exists "book_covers_owner_delete" on storage.objects';
    execute 'drop policy if exists "avatars_public_read" on storage.objects';
    execute 'drop policy if exists "avatars_owner_write" on storage.objects';
    execute 'drop policy if exists "avatars_owner_update" on storage.objects';
    execute 'drop policy if exists "avatars_owner_delete" on storage.objects';
    execute 'drop policy if exists "softcopies_seller_write" on storage.objects';
    execute 'drop policy if exists "softcopies_authorized_read" on storage.objects';
    execute 'drop policy if exists "softcopies_seller_update" on storage.objects';
    execute 'drop policy if exists "softcopies_seller_delete" on storage.objects';
    execute 'drop policy if exists "chat_media_participant_read" on storage.objects';
    execute 'drop policy if exists "chat_media_participant_write" on storage.objects';
    execute 'drop policy if exists "chat_media_sender_delete" on storage.objects';
  end if;
end
$cleanup_file_policies$;
