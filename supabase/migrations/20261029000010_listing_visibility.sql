-- ─────────────────────────────────────────────────────────────
-- 20261029000010 listing visibility parity
--
-- Legacy GET /api/books/:id had no status filter, so favourites, order
-- history and chat previews could always hydrate a listing after it went
-- 'reserved' or 'sold'. Migration 3 tightened that to active-or-owner, which
-- silently removed that ability. Only unapproved PDF listings (pending_review)
-- stay hidden from everyone except the owner and admins.
-- ─────────────────────────────────────────────────────────────

drop policy if exists "books_select_public_active_or_owner" on public.books;
create policy "books_select_public_active_or_owner" on public.books
  for select to anon, authenticated
  using (status in ('active', 'reserved', 'sold') or seller_id = auth.uid() or public.mk_is_admin());

create or replace function public.mk_book_detail(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
  v_seller public.users;
  v_reviews jsonb := '[]'::jsonb;
  v_favorited boolean := false;
  v_lat double precision;
  v_lng double precision;
  v_distance numeric;
begin
  perform set_config('mk.trusted_rpc', 'mk_book_detail', true);

  select * into v_book from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;

  -- books_select_public_active_or_owner, restated because definer functions bypass RLS.
  if v_book.status = 'pending_review'
     and (v_uid is null or v_uid <> v_book.seller_id)
     and not public.mk_is_admin()
  then
    raise exception 'Book not found' using errcode = '42501';
  end if;

  select * into v_seller from public.users where id = v_book.seller_id;

  update public.books set views = views + 1 where id = p_book_id;
  v_book.views := v_book.views + 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id,
    'reviewer_id', x.reviewer_id,
    'book_id', x.book_id,
    'rating', x.rating,
    'comment', x.comment,
    'reviewer_name', x.name,
    'reviewer_avatar', x.avatar_url,
    'created_at', to_jsonb(x.created_at)
  ) order by x.created_at desc), '[]'::jsonb)
    into v_reviews
  from (
    select r.id, r.reviewer_id, r.book_id, r.rating, r.comment, r.created_at, u.name, u.avatar_url
    from public.reviews r
    join public.users u on u.id = r.reviewer_id
    where r.book_id = p_book_id
    order by r.created_at desc
    limit 10
  ) x;

  if v_uid is not null then
    select exists (
      select 1 from public.favorites f where f.user_id = v_uid and f.book_id = p_book_id
    ) into v_favorited;

    select u.latitude, u.longitude into v_lat, v_lng
    from public.users u where u.id = v_uid;

    if public.mk_has_coordinates(v_lat, v_lng) then
      v_distance := public.mk_distance_km(v_lat, v_lng, v_book.latitude, v_book.longitude);
    end if;
  end if;

  return public.mk_book_object(v_book, v_seller, v_distance, v_favorited) || jsonb_build_object(
    'reviews', v_reviews,
    'seller_rating', v_seller.rating,
    'seller_review_count', v_seller.review_count,
    'seller_verified', v_seller.is_verified,
    'seller_total_sold', v_seller.total_sold,
    'seller_level', v_seller.seller_level,
    'seller_bio', v_seller.bio,
    'seller_instagram', v_seller.instagram_url,
    'seller_level_info', public.mk_seller_level(v_seller.total_sold)
  );
end;
$$;

grant execute on function public.mk_book_detail(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
