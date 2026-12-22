-- Harden anon-facing catalog payloads.
--
-- Public browsing (home / browse) is intentional and correctly gated elsewhere:
--   * books RLS: anon sees only status = 'active'   (20261029000003_rls_policies.sql:73-76)
--   * softcopy files are Cloudinary "authenticated" assets, delivered only through the
--     entitlement-checked mk_softcopy_grant signed URL (20261029000014_softcopy_access.sql)
--
-- The remaining leak was mk_book_object, which is security-definer-reachable and granted to anon
-- through mk_search_books / mk_recommendations / mk_similar_books / mk_book_detail. It returned:
--   * latitude / longitude  -> exact pickup coordinates of every listing, scrapeable by anyone
--   * pdf_url               -> the private file path (and, for legacy rows that stored a public
--                              https URL, a directly downloadable copy that bypasses the paywall)
--   * seller_name / seller_avatar / seller_location -> the seller's identity, exposed to anyone
--                              browsing while logged out
--   * seller_id / seller_user_id -> the seller's stable identifiers (also feed the client's
--                              sellerPhone used for chat / self-check / view-seller)
--   * pickup_location / location_name -> the listing's pickup area, exposed while logged out
-- The app never reads the raw coordinate/pdf fields for browsing (distance is computed server-side
-- and returned separately; the PDF is fetched via the signed grant), and seller identity plus the
-- pickup area are only shown on the post-login detail/chat flow, so nulling them for unauthenticated
-- callers is safe.

create or replace function public.mk_book_object(
  b public.books,
  u public.users,
  p_distance_km numeric default null,
  p_is_favorited boolean default false
)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', b.id,
    -- Seller identifiers are withheld from unauthenticated callers (they also feed the client's
    -- sellerPhone field, used for chat / self-check / view-seller, all of which require a session).
    'seller_id', case when auth.uid() is not null then b.seller_id else null end,
    'title', b.title,
    'author', b.author,
    'publisher', b.publisher,
    'description', b.description,
    'price', b.price,
    'original_price', b.original_price,
    'condition', b.condition,
    'category', b.category,
    'categories', b.categories,
    'is_softcopy', b.is_softcopy,
    -- Full-file reference is never needed by the client; the PDF is fetched via mk_softcopy_grant.
    'pdf_url', case when auth.uid() is not null then b.pdf_url else '' end,
    'language', b.language,
    'pages', b.pages,
    'negotiable', b.negotiable,
    'image_url', b.image_url,
    'image_compressed', b.image_compressed,
    -- Book pickup area is withheld from unauthenticated callers along with the seller identity.
    'pickup_location', case when auth.uid() is not null then b.pickup_location else '' end,
    'location_name', case when auth.uid() is not null then b.location_name else '' end,
    -- Precise coordinates are withheld from unauthenticated callers (see pickup_location /
    -- location_name above, which are hidden for anon too).
    'latitude', case when auth.uid() is not null then b.latitude else null end,
    'longitude', case when auth.uid() is not null then b.longitude else null end,
    'status', b.status,
    'views', b.views,
    'favorites_count', b.favorites_count,
    'ml_detected_title', b.ml_detected_title,
    'ml_confidence', b.ml_confidence,
    'created_at', to_jsonb(b.created_at),
    'updated_at', to_jsonb(b.updated_at),
    'seller_user_id', case when auth.uid() is not null then u.user_id else null end,
    -- Seller identity is withheld from unauthenticated callers (shown only after sign-in).
    'seller_name', case when auth.uid() is not null then u.name else '' end,
    'seller_avatar', case when auth.uid() is not null then u.avatar_url else '' end,
    'seller_location', case when auth.uid() is not null then u.location_name else '' end,
    'distance', case when p_distance_km is null then null else round(p_distance_km, 2) end,
    'is_favorited', p_is_favorited
  );
$$;

-- mk_book_object is an internal helper; it does not need to be callable directly by anon.
-- The security-definer catalog functions (which run as the owner) can still call it.
revoke execute on function public.mk_book_object(public.books, public.users, numeric, boolean) from anon;
grant  execute on function public.mk_book_object(public.books, public.users, numeric, boolean) to authenticated;
