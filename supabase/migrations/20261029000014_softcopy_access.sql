-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000014_softcopy_access.sql
--
-- Softcopy access rules:
--
--   FREE listing (price <= 1)   any signed-in user may read/download/print the full PDF.
--   PAID listing                the seller and buyers with a completed order get the full PDF;
--                               everyone else gets a separate 20% preview PDF.
--
-- The preview is its own object (generated at upload time by the app with pdf-lib and stored
-- under softcopies/<sellerId>/preview/…), so a non-buyer never receives the full file at all.
-- Hiding pages client-side would still ship the whole document.
--
-- This migration is additive: mk_create_book / mk_update_book keep their existing signatures
-- (and their moderation behaviour), and the preview path is attached with mk_set_pdf_preview.
-- Every statement is re-runnable.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.books
  add column if not exists pdf_preview_url text not null default '';

comment on column public.books.pdf_preview_url is
  'Storage path of the 20% preview PDF. Empty when no preview was generated.';

-- ─────────────────────────────────────────────
-- 1. Full-download grant: free listings are open to any signed-in user
-- ─────────────────────────────────────────────
create or replace function public.mk_softcopy_grant(p_book_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
  v_allowed boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_book from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;
  if coalesce(v_book.is_softcopy, 0) <> 1 or btrim(coalesce(v_book.pdf_url, '')) = '' then
    raise exception 'This listing has no downloadable copy';
  end if;

  -- FREE softcopy: any signed-in user, which is the promise made by a free listing.
  if coalesce(v_book.price, 0) <= 1 then
    return jsonb_build_object(
      'path', v_book.pdf_url,
      'bookId', v_book.id,
      'title', v_book.title,
      'sellerId', v_book.seller_id,
      'expiresIn', 600,
      'isFree', true
    );
  end if;

  select v_book.seller_id = v_uid
      or public.mk_is_admin()
      or exists (
        select 1
        from public.orders o
        join public.order_items oi on oi.order_id = o.id
        where oi.book_id = p_book_id and o.buyer_id = v_uid and o.payment_status = 'completed'
      )
    into v_allowed;

  if not coalesce(v_allowed, false) then
    raise exception 'Purchase this listing to download the PDF' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'path', v_book.pdf_url,
    'bookId', v_book.id,
    'title', v_book.title,
    'sellerId', v_book.seller_id,
    'expiresIn', 600,
    'isFree', false
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 2. Preview grant: the 20% sample for a paid listing
-- ─────────────────────────────────────────────
create or replace function public.mk_softcopy_preview(p_book_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
  v_path text;
begin
  if v_uid is null then
    raise exception 'Sign in to preview this softcopy' using errcode = '42501';
  end if;

  select * into v_book from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;
  if coalesce(v_book.is_softcopy, 0) <> 1 then
    raise exception 'This listing is not a softcopy';
  end if;

  -- Free listings preview as the whole file; there is nothing to upsell.
  if coalesce(v_book.price, 0) <= 1 then
    v_path := btrim(coalesce(v_book.pdf_url, ''));
  else
    v_path := btrim(coalesce(v_book.pdf_preview_url, ''));
  end if;

  if v_path = '' then
    raise exception 'This listing has no preview yet. Purchase the book to read it.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'path', v_path,
    'bookId', v_book.id,
    'title', v_book.title,
    'sellerId', v_book.seller_id,
    'expiresIn', 600,
    'isPreview', coalesce(v_book.price, 0) > 1
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 3. Attach the preview path to a listing (called right after create/update)
-- ─────────────────────────────────────────────
create or replace function public.mk_set_pdf_preview(p_book_id uuid, p_preview_path text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_path text := btrim(coalesce(p_preview_path, ''));
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select seller_id into v_owner from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;
  if v_owner <> v_uid and not public.mk_is_admin() then
    raise exception 'You can only attach a preview to your own listing' using errcode = '42501';
  end if;

  -- A preview may only point inside the caller's own folder.
  if v_path <> '' and strpos(v_path, 'softcopies/' || v_owner::text || '/preview/') <> 1 then
    raise exception 'Invalid preview path' using errcode = '42501';
  end if;

  update public.books set pdf_preview_url = v_path where id = p_book_id;

  return jsonb_build_object('id', p_book_id, 'pdf_preview_url', v_path);
end;
$$;

-- ─────────────────────────────────────────────
-- 4. Privileges
-- ─────────────────────────────────────────────
revoke all on function public.mk_softcopy_grant(uuid) from public, anon;
revoke all on function public.mk_softcopy_preview(uuid) from public, anon;
revoke all on function public.mk_set_pdf_preview(uuid, text) from public, anon;

grant execute on function public.mk_softcopy_grant(uuid) to authenticated;
grant execute on function public.mk_softcopy_preview(uuid) to authenticated;
grant execute on function public.mk_set_pdf_preview(uuid, text) to authenticated;
