-- Supabase Storage buckets, replacing the single public Azure container "merokitab-uploads"
-- (server/services/blob-storage.ts) which served every media type with no access control.
--
-- Split into public and private:
--   book-covers  public  - listings are browsable while signed out
--   avatars      public  - shown on seller pages
--   softcopies   private - paid PDFs: seller plus buyers of a completed order
--   chat-media   private - participants of that conversation only
--
-- Size limits mirror the existing multer constraints (images 8MB, PDFs 12MB) and MIME
-- allow-lists.
--
-- Two Supabase-specific facts this file has to respect:
--
--   1. storage.objects is owned by supabase_storage_admin. On hosted projects `postgres` is
--      not a member of that role and cannot join it, but supautils.policy_grants lets it run
--      CREATE POLICY / DROP POLICY on storage.objects anyway - the same path the Dashboard
--      Storage -> Policies editor uses. ALTER TABLE ... ENABLE ROW LEVEL SECURITY is NOT
--      covered by that grant and fails with 42501, so this file verifies RLS is already on
--      rather than enabling it. Supabase ships it enabled; with it off, every policy below
--      would be silently inert.
--
--   2. storage.objects.owner is deprecated and stays NULL on newer projects, so a policy of
--      the form owner = auth.uid() silently rejects every legitimate upload. Ownership is
--      derived from the object path instead, which the client controls and the policy can
--      verify exactly.

-- ─────────────────────────────────────────────
-- 0. Preconditions
-- ─────────────────────────────────────────────
do $mk_storage_preconditions$
declare
  v_rls boolean;
begin
  if to_regclass('storage.objects') is null then
    raise exception using
      message = 'schema storage does not exist, so this database is not managed by Supabase Storage',
      hint = 'Apply this migration on a Supabase project, or run `npm run supabase:validate`, which stands in the storage schema locally.';
  end if;

  select c.relrowsecurity into v_rls from pg_class c where c.oid = 'storage.objects'::regclass;
  if not v_rls then
    raise exception using
      message = 'row level security is disabled on storage.objects, so the policies below would do nothing',
      hint = 'Enable it from Dashboard -> Storage -> Policies; the table is owned by supabase_storage_admin, so the SQL editor cannot.';
  end if;
end
$mk_storage_preconditions$;

-- ─────────────────────────────────────────────
-- 1. Buckets
-- ─────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('book-covers', 'book-covers', true, 8388608,
    array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', true, 8388608,
    array['image/jpeg', 'image/png', 'image/webp']),
  ('softcopies', 'softcopies', false, 12582912,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 8388608,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────────────────────────────
-- book-covers: books/<sellerId>/<uuid>.<ext>
-- ─────────────────────────────────────────────
drop policy if exists "book_covers_public_read" on storage.objects;
create policy "book_covers_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'book-covers');

drop policy if exists "book_covers_owner_write" on storage.objects;
create policy "book_covers_owner_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = 'books'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "book_covers_owner_update" on storage.objects;
create policy "book_covers_owner_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = 'books'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = 'books'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "book_covers_owner_delete" on storage.objects;
create policy "book_covers_owner_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = 'books'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ─────────────────────────────────────────────
-- avatars: avatars/<userId>/<uuid>.<ext>
-- ─────────────────────────────────────────────
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "avatars_owner_write" on storage.objects;
create policy "avatars_owner_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'avatars'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "avatars_owner_update" on storage.objects;
create policy "avatars_owner_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'avatars'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'avatars'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "avatars_owner_delete" on storage.objects;
create policy "avatars_owner_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'avatars'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ─────────────────────────────────────────────
-- softcopies: softcopies/<sellerId>/<bookId>/<uuid>.<ext>
-- Private PDFs. The seller id sits in the path, so write and delete need no other schema.
-- Buyers never select objects directly: the Edge Function checks their paid order and
-- returns a short-lived signed URL, which the storage service issues above RLS.
-- ─────────────────────────────────────────────
drop policy if exists "softcopies_seller_write" on storage.objects;
create policy "softcopies_seller_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[1] = 'softcopies'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "softcopies_authorized_read" on storage.objects;
create policy "softcopies_authorized_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "softcopies_seller_update" on storage.objects;
create policy "softcopies_seller_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[1] = 'softcopies'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[1] = 'softcopies'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "softcopies_seller_delete" on storage.objects;
create policy "softcopies_seller_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ─────────────────────────────────────────────
-- chat-media: chats/<chatId>/<uploaderId>/<uuid>.<ext>
-- The chat id in the path is resolved against public.chats by mk_is_chat_participant,
-- which is SECURITY DEFINER so the policy does not have to read that table itself. The
-- uploader id makes "delete your own attachment" checkable without owner/owner_id.
-- ─────────────────────────────────────────────
drop policy if exists "chat_media_participant_read" on storage.objects;
create policy "chat_media_participant_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-media'
    and public.mk_is_chat_participant(
      nullif((storage.foldername(name))[2], '')::uuid
    )
  );

drop policy if exists "chat_media_participant_write" on storage.objects;
create policy "chat_media_participant_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] = 'chats'
    and (storage.foldername(name))[3] = auth.uid()::text
    and public.mk_is_chat_participant(
      nullif((storage.foldername(name))[2], '')::uuid
    )
  );

drop policy if exists "chat_media_sender_delete" on storage.objects;
create policy "chat_media_sender_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[3] = auth.uid()::text
    and public.mk_is_chat_participant(
      nullif((storage.foldername(name))[2], '')::uuid
    )
  );
