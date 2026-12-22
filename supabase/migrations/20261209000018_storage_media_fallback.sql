-- Storage media fallback: book covers, avatars, softcopy PDFs, and chat
-- attachments can be uploaded straight into Supabase Storage when Cloudinary
-- is not configured (edge secrets absent). Cloudinary stays the primary
-- provider; this migration only re-creates the buckets and RLS policies that
-- 20261208000017 retired, with the same per-user folder boundaries the
-- upload path validates server-side.

insert into storage.buckets (id, name, public)
values
  ('book-covers', 'book-covers', true),
  ('avatars', 'avatars', true),
  ('softcopies', 'softcopies', false),
  ('chat-media', 'chat-media', false)
on conflict (id) do update
  set public = excluded.public,
      updated_at = now();

-- ── Book covers: any signed-in user may create objects only under books/<their id>/ ──
drop policy if exists "mk_storage_fallback_book_covers_insert" on storage.objects;
create policy "mk_storage_fallback_book_covers_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[1] <> ''
    and name ~* '\.(jpg|jpeg|png|webp|gif)$'
  );

-- ── Avatars: avatars/<their id>/<file>.<image> only ──
drop policy if exists "mk_storage_fallback_avatars_insert" on storage.objects;
create policy "mk_storage_fallback_avatars_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[1] <> ''
    and name ~* '\.(jpg|jpeg|png|webp|gif)$'
  );

-- ── Softcopy PDFs: softcopies/<their id>/(pending|preview)/<file>.pdf only.
-- Reads are never granted here: buyers receive short-lived signed URLs from
-- the softcopy-url edge function after the entitlement RPC passes. ──
drop policy if exists "mk_storage_fallback_softcopies_insert" on storage.objects;
create policy "mk_storage_fallback_softcopies_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'softcopies'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[1] <> ''
    and (storage.foldername(name))[2] in ('pending', 'preview')
    and name ~* '\.pdf$'
  );

-- ── Chat media: chats/<chat id>/<sender id>/<file>.<image>. The uploader must
-- be the sender segment AND a participant of the chat (security-definer RPC
-- enforces the same membership rule the edge function applies). Reads are
-- issued as signed URLs by the media-url edge function after the participant
-- check, so no select policy is created. ──
drop policy if exists "mk_storage_fallback_chat_media_insert" on storage.objects;
create policy "mk_storage_fallback_chat_media_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[2] = auth.uid()::text
    and (storage.foldername(name))[2] <> ''
    and name ~* '\.(jpg|jpeg|png|webp|gif)$'
    and public.mk_is_chat_participant((((storage.foldername(name))[1])::uuid))
  );
