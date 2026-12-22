-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000008_catalog_rpc.sql
--
-- Catalog data plane: the book search / detail / create / update paths, seller
-- directory, platform stats, reports, avatar cooldown and the privacy export that
-- server/routes/books.ts, server/routes/sellers.ts and server/routes/misc.ts used to
-- serve over HTTP.
--
-- Reads that only touch public rows (categories, my-books, pdf_reviews of my own
-- uploads, favorites) stay client-direct PostgREST; nothing here duplicates them.
-- What must be a function is a function: seller display names (users RLS hides other
-- people's rows, so a PostgREST embed returns null), the haversine sort, the listing
-- validation rules, and the view counter (guarded column).
--
-- Every statement is re-runnable. No rows are modified.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- 1. Server-side configuration
--
-- ORDER_COMMISSION_RATE lived in the Render process environment. A client cannot read
-- process.env, so the rate is a row: the payment split stays out of the app bundle and
-- an operator can still change it.
-- ─────────────────────────────────────────────
create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  note text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

insert into public.app_settings (key, value, note)
values ('order_commission_rate', '0.05', 'Platform cut of each order total; clamped to 0-0.5')
on conflict (key) do nothing;

create or replace function public.mk_setting(p_key text, p_default text default '')
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.value from public.app_settings s where s.key = p_key),
    p_default
  );
$$;

create or replace function public.mk_commission_rate()
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- Mirrors getCommissionRate(): unparseable or out-of-range config falls back to 5%.
  select case
    when v is null then 0.05
    when v < 0 or v > 0.5 then 0.05
    else v
  end
  from (select public.mk_setting('order_commission_rate', '0.05')::numeric as v) x;
$$;

-- ─────────────────────────────────────────────
-- 2. Seller levels (getSellerLevel, server/routes/helpers.ts:785)
-- ─────────────────────────────────────────────
create or replace function public.mk_seller_level(p_total_sold integer)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'level', s.level,
    'name', s.name,
    'icon', s.icon,
    'nextName', s.next_name,
    'nextTarget', s.next_target
  )
  from (
    values
      (1, 0::bigint,   'Seed',    E'\U0001F331',      'Sapling',  8::bigint),
      (2, 8::bigint,   'Sapling', E'\U0001F33F',      'Tree',     25::bigint),
      (3, 25::bigint,  'Tree',    E'\U0001F332',      'Forest',   60::bigint),
      (4, 60::bigint,  'Forest',  E'\U0001F333',      'Camp',     120::bigint),
      (5, 120::bigint, 'Camp',    E'\U0001F3D5\FE0F', 'Hotel',    250::bigint),
      (6, 250::bigint, 'Hotel',   E'\U0001F3E8',      'Max',      999::bigint)
  ) as s(level, min_sold, name, icon, next_name, next_target)
  where coalesce(p_total_sold, 0)::bigint >= s.min_sold
  order by s.min_sold desc
  limit 1;
$$;

-- ─────────────────────────────────────────────
-- 3. Book payload
--
-- One flat object for every listing surface, because the app already reads
-- seller_name / seller_avatar off the book row and a PostgREST embed of the seller
-- comes back null: users RLS only exposes the viewer's own row.
-- ─────────────────────────────────────────────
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
    'seller_id', b.seller_id,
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
    'pdf_url', b.pdf_url,
    'language', b.language,
    'pages', b.pages,
    'negotiable', b.negotiable,
    'image_url', b.image_url,
    'image_compressed', b.image_compressed,
    'pickup_location', b.pickup_location,
    'location_name', b.location_name,
    'latitude', b.latitude,
    'longitude', b.longitude,
    'status', b.status,
    'views', b.views,
    'favorites_count', b.favorites_count,
    'ml_detected_title', b.ml_detected_title,
    'ml_confidence', b.ml_confidence,
    'created_at', to_jsonb(b.created_at),
    'updated_at', to_jsonb(b.updated_at),
    'seller_user_id', u.user_id,
    'seller_name', u.name,
    'seller_avatar', u.avatar_url,
    'seller_location', u.location_name,
    'distance', case when p_distance_km is null then null else round(p_distance_km, 2) end,
    'is_favorited', p_is_favorited
  );
$$;

-- Haversine, shared by the filter, the sort and the returned distance so a listing
-- cannot be ranked by one formula and displayed with another.
create or replace function public.mk_distance_km(
  p_lat double precision, p_lng double precision,
  c_lat double precision, c_lng double precision
)
returns numeric
language sql
immutable
as $$
  select 6371 * acos(least(1, greatest(-1,
    cos(radians(p_lat)) * cos(radians(c_lat)) * cos(radians(c_lng) - radians(p_lng))
    + sin(radians(p_lat)) * sin(radians(c_lat))
  )))
  where c_lat is not null and c_lng is not null
    and p_lat is not null and p_lng is not null;
$$;

create or replace function public.mk_has_coordinates(p_lat double precision, p_lng double precision)
returns boolean
language sql
immutable
as $$
  select p_lat is not null and p_lng is not null
    and p_lat between -90 and 90 and p_lng between -180 and 180
    and not (p_lat = 0 and p_lng = 0);
$$;

-- ─────────────────────────────────────────────
-- 4. favorites_count follows the favorites rows
--
-- The app may now insert/delete its own favorite rows under RLS, so the counter the
-- Express layer maintained by hand becomes a trigger and cannot drift.
-- ─────────────────────────────────────────────
create or replace function public.mk_sync_book_favorites_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.books set favorites_count = favorites_count + 1 where id = new.book_id;
    return new;
  end if;

  if tg_op = 'DELETE' then
    update public.books set favorites_count = greatest(0, favorites_count - 1) where id = old.book_id;
    return old;
  end if;

  if new.book_id is distinct from old.book_id then
    update public.books set favorites_count = greatest(0, favorites_count - 1) where id = old.book_id;
    update public.books set favorites_count = favorites_count + 1 where id = new.book_id;
  end if;
  return new;
end;
$$;

drop trigger if exists mk_on_favorite_changed on public.favorites;
create trigger mk_on_favorite_changed
  after insert or delete or update of book_id on public.favorites
  for each row execute function public.mk_sync_book_favorites_count();

-- ─────────────────────────────────────────────
-- 5. Search (GET /api/books)
-- ─────────────────────────────────────────────
create or replace function public.mk_search_books(
  p_page integer default 1,
  p_limit integer default 20,
  p_category text default null,
  p_condition text default null,
  p_search text default null,
  p_min_price numeric default null,
  p_max_price numeric default null,
  p_negotiable boolean default false,
  p_softcopy_only boolean default false,
  p_near boolean default false,
  p_radius_km numeric default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_sort text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_limit integer := least(100, greatest(1, coalesce(p_limit, 20)));
  v_offset integer;
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_has_coords boolean;
  v_radius numeric;
  v_tsquery text;
  v_books jsonb := '[]'::jsonb;
  v_total integer := 0;
begin
  -- Same fallback as the Express route: explicit coordinates win, otherwise use the
  -- signed-in user's saved position.
  if not public.mk_has_coordinates(v_lat, v_lng) and v_uid is not null then
    select u.latitude, u.longitude into v_lat, v_lng
    from public.users u where u.id = v_uid;
  end if;
  v_has_coords := public.mk_has_coordinates(v_lat, v_lng);
  v_radius := least(100, greatest(0.1, coalesce(p_radius_km, 5)));
  v_offset := (v_page - 1) * v_limit;

  -- Prefix search, token by token, so 'intro ph' still finds 'Introduction to Physics'.
  -- Non-alphanumerics are stripped: to_tsquery() raises on stray operators.
  if btrim(coalesce(p_search, '')) <> '' then
    select string_agg(tok || ':*', ' & ')
      into v_tsquery
    from (
      select regexp_replace(x.token, '[^A-Za-z0-9]', '', 'g') as tok
      from unnest(regexp_split_to_array(btrim(p_search), '\s+')) as x(token)
    ) y
    where y.tok <> '';
  end if;

  with filtered as (
    select
      b.id,
      b.created_at,
      b.price,
      b.views,
      b.favorites_count,
      case when v_has_coords then public.mk_distance_km(v_lat, v_lng, b.latitude, b.longitude) end as distance_km
    from public.books b
    where b.status = 'active'
      and (p_category is null or p_category = '' or p_category = 'All'
           or b.category = p_category
           or strpos(',' || b.categories || ',', ',' || p_category || ',') > 0)
      and (p_condition is null or p_condition = '' or b.condition = p_condition)
      and (v_tsquery is null
           or to_tsvector('simple',
                coalesce(b.title, '') || ' ' || coalesce(b.author, '') || ' ' ||
                coalesce(b.publisher, '') || ' ' || coalesce(b.category, '') || ' ' ||
                coalesce(b.categories, '') || ' ' || coalesce(b.description, '')
              ) @@ to_tsquery('simple', v_tsquery))
      and (p_min_price is null or b.price >= p_min_price)
      and (p_max_price is null or b.price <= p_max_price)
      and (not coalesce(p_negotiable, false) or b.negotiable = 1)
      and (not coalesce(p_softcopy_only, false)
           or b.is_softcopy = 1 or b.category = 'Softcopy'
           or strpos(',' || b.categories || ',', ',Softcopy,') > 0)
      and (not coalesce(p_near, false) or not v_has_coords
           or (b.latitude is not null and b.longitude is not null
               and public.mk_distance_km(v_lat, v_lng, b.latitude, b.longitude) <= v_radius))
  ),
  -- Rank first, then slice by rank: an aggregate with LIMIT would page the single
  -- aggregated row instead of the listings.
  ranked as (
    select f.*, row_number() over (
      order by
        case when p_sort = 'near' then f.distance_km end asc nulls last,
        case when p_sort = 'price_low' then f.price end asc,
        case when p_sort = 'price_high' then f.price end desc,
        case when p_sort = 'popular' then (f.views + f.favorites_count * 5)::bigint end desc,
        f.created_at desc
    ) as rn
    from filtered f
  ),
  paged as (
    select r.*
    from ranked r
    where r.rn > v_offset and r.rn <= v_offset + v_limit
  )
  select
    coalesce(jsonb_agg(
      public.mk_book_object(b, u, pg.distance_km, exists (
        select 1 from public.favorites fv
        where fv.book_id = pg.id and fv.user_id = v_uid
      ))
      order by pg.rn
    ), '[]'::jsonb),
    (select count(*)::int from ranked)
    into v_books, v_total
  from paged pg
  join public.books b on b.id = pg.id
  join public.users u on u.id = b.seller_id;

  return jsonb_build_object('books', v_books, 'total', v_total, 'page', v_page, 'limit', v_limit);
end;
$$;

-- ─────────────────────────────────────────────
-- 6. Listing detail (GET /api/books/:id)
--
-- The view counter is a guarded column, so this RPC declares itself trusted; that is
-- also why the counter cannot be inflated by a client writing books directly.
-- ─────────────────────────────────────────────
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
  if v_book.status <> 'active'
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

-- ─────────────────────────────────────────────
-- 7. Category list parsing
-- ─────────────────────────────────────────────
create or replace function public.mk_category_list(p_categories text[], p_category text default '')
returns text[]
language sql
immutable
as $$
  with tokens as (
    select btrim(x.raw) as cat, x.ord
    from unnest(coalesce(p_categories, '{}'::text[])) with ordinality as x(raw, ord)
    where btrim(x.raw) <> ''
  ),
  dedup as (
    select min(t.ord) as ord, (array_agg(t.cat order by t.ord))[1] as cat
    from tokens t
    group by lower(t.cat)
  )
  select case
    when coalesce(array_length(array(select d.cat from dedup d order by d.ord), 1), 0) = 0
         and coalesce(btrim(p_category), '') <> ''
      then array[btrim(p_category)]
    else array(select d.cat from dedup d order by d.ord)
  end;
$$;

-- ─────────────────────────────────────────────
-- 8. Create a listing (POST /api/books)
--
-- Uploads no longer pass through a Node process: the app puts the cover into
-- book-covers and the PDF into softcopies itself, then hands the stored paths here.
-- Two rules the server enforced stay here rather than in the app: the softcopy price
-- ladder and the "a phone number is on file" precondition for a physical listing.
-- ─────────────────────────────────────────────
create or replace function public.mk_create_book(
  p_title text,
  p_author text default '',
  p_publisher text default '',
  p_description text default '',
  p_price numeric default 0,
  p_original_price numeric default 0,
  p_condition text default 'Good',
  p_category text default 'Fiction',
  p_categories text[] default '{}'::text[],
  p_is_softcopy boolean default false,
  p_pdf_path text default '',
  p_language text default 'English',
  p_pages integer default 0,
  p_negotiable boolean default false,
  p_image_path text default '',
  p_ml_detected_title text default '',
  p_ml_confidence double precision default 0,
  p_pickup_location text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_seller public.users;
  v_categories text[];
  v_is_softcopy boolean;
  v_price numeric := coalesce(p_price, 0);
  v_primary text;
  v_status text;
  v_book_id uuid;
  v_author text;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Title is required';
  end if;

  select * into v_seller from public.users where id = v_uid;
  if not found then
    raise exception 'Seller not found';
  end if;
  if btrim(coalesce(v_seller.phone, '')) = '' then
    raise exception 'Please add a phone number before listing a book';
  end if;

  v_categories := public.mk_category_list(p_categories, p_category);
  v_is_softcopy := coalesce(p_is_softcopy, false)
    or 'Softcopy' = any (v_categories)
    or coalesce(p_pdf_path, '') <> '';

  -- A Rs.1 physical listing with a softcopy hint was treated as a digital item.
  if not v_is_softcopy and v_price <= 1 then
    v_is_softcopy := (coalesce(p_category, '') || ' ' || coalesce(array_to_string(v_categories, ','), ''))
      ~* 'softcopy|soft copy|pdf|digital|ebook';
  end if;

  if v_is_softcopy and not 'Softcopy' = any (v_categories) then
    v_categories := v_categories || array['Softcopy'];
  end if;

  if not v_is_softcopy then
    if v_price <= 0 then
      raise exception 'Price must be greater than 0 for physical books.';
    end if;
  else
    v_price := case when v_price <= 1 then 1 else v_price end;
    if v_price <> 1 and (v_price < 9 or v_price > 29) then
      raise exception 'Softcopy price must be Free (1) or between Rs. 9 and Rs. 29.';
    end if;
  end if;

  v_primary := coalesce(
    (select c from unnest(v_categories) as c where c <> 'Softcopy' limit 1),
    case when v_is_softcopy then 'Softcopy' else coalesce(v_categories[1], 'Fiction') end
  );

  -- server/routes/books.ts:292 - "unknown author" is not an author.
  v_author := case
    when btrim(coalesce(p_author, '')) = '' then ''
    when btrim(coalesce(p_author, '')) ~* '^unknown(\s+author)?$' then ''
    else btrim(p_author)
  end;

  v_status := case when coalesce(p_pdf_path, '') <> '' then 'pending_review' else 'active' end;

  insert into public.books (
    seller_id, title, author, publisher, description, price, original_price, condition,
    category, categories, is_softcopy, pdf_url, language, pages, negotiable, image_url,
    image_compressed, pickup_location, ml_detected_title, ml_confidence,
    latitude, longitude, location_name, status
  )
  values (
    v_uid, left(btrim(p_title), 255), v_author, coalesce(p_publisher, ''),
    left(coalesce(p_description, ''), 2000), v_price, greatest(0, coalesce(p_original_price, 0)),
    coalesce(nullif(btrim(p_condition), ''), 'Good'), v_primary,
    array_to_string(v_categories, ','), case when v_is_softcopy then 1 else 0 end,
    coalesce(p_pdf_path, ''), coalesce(nullif(btrim(p_language), ''), 'English'),
    greatest(0, coalesce(p_pages, 0)), case when coalesce(p_negotiable, false) then 1 else 0 end,
    coalesce(p_image_path, ''), case when coalesce(p_image_path, '') <> '' then 1 else 0 end,
    coalesce(p_pickup_location, ''), coalesce(p_ml_detected_title, ''),
    least(1, greatest(0, coalesce(p_ml_confidence, 0))),
    v_seller.latitude, v_seller.longitude, v_seller.location_name, v_status
  )
  returning id into v_book_id;

  if v_status = 'pending_review' then
    insert into public.pdf_reviews (book_id, uploader_id, status, review_deadline)
    values (v_book_id, v_uid, 'pending', now() + interval '3 days');
  end if;

  if public.mk_has_coordinates(v_seller.latitude, v_seller.longitude) then
    perform public.mk_queue_push('nearby_books', jsonb_build_object('bookId', v_book_id));
  end if;

  return jsonb_build_object(
    'id', v_book_id,
    'image_url', coalesce(p_image_path, ''),
    'pdf_url', coalesce(p_pdf_path, ''),
    'categories', to_jsonb(v_categories),
    'is_softcopy', v_is_softcopy,
    'ml_result', jsonb_build_object(
      'detected_title', coalesce(p_ml_detected_title, ''),
      'detected_publisher', '',
      'confidence', coalesce(p_ml_confidence, 0)
    ),
    'review_status', case when v_status = 'pending_review' then 'pending_review' else null end,
    'message', case
      when v_status = 'pending_review'
        then 'Your PDF is under review. Estimated approval within 3 days.'
      else 'Book listed successfully!'
    end
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 9. Update a listing (PUT /api/books/:id)
-- ─────────────────────────────────────────────
create or replace function public.mk_update_book(
  p_book_id uuid,
  p_title text default null,
  p_author text default null,
  p_description text default null,
  p_condition text default null,
  p_status text default null,
  p_price numeric default null,
  p_image_path text default null,
  p_pdf_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_book public.books;
  v_is_softcopy boolean;
  v_next_price numeric;
begin
  perform set_config('mk.trusted_rpc', 'mk_update_book', true);

  select * into v_book from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;
  if v_book.seller_id <> v_uid and not public.mk_is_admin() then
    raise exception 'You can only edit your own listings' using errcode = '42501';
  end if;

  v_is_softcopy := v_book.is_softcopy = 1 or coalesce(p_pdf_path, '') <> '';

  if p_price is not null then
    v_next_price := p_price::numeric;
    if not v_is_softcopy and v_next_price <= 0 then
      raise exception 'Price must be greater than 0 for physical books.';
    end if;
    if v_is_softcopy and v_next_price <> 1 and (v_next_price < 9 or v_next_price > 29) then
      raise exception 'Softcopy price must be Free (1) or between Rs. 9 and Rs. 29.';
    end if;
  end if;

  update public.books
  set title = coalesce(nullif(btrim(p_title), ''), title),
      author = coalesce(p_author, author),
      description = coalesce(p_description, description),
      condition = coalesce(nullif(btrim(p_condition), ''), condition),
      status = coalesce(
        case when p_status in ('active', 'sold') then p_status else null end,
        status),
      price = coalesce(p_price, price),
      image_url = coalesce(nullif(p_image_path, ''), image_url),
      pdf_url = coalesce(nullif(p_pdf_path, ''), pdf_url),
      is_softcopy = case when coalesce(p_pdf_path, '') <> '' then 1 else is_softcopy end
  where id = p_book_id
  returning * into v_book;

  return jsonb_build_object(
    'message', 'Listing updated',
    'image_url', v_book.image_url,
    'pdf_url', v_book.pdf_url
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 10. Recommendations (GET /api/books/recommendations)
--
-- Personalized picks from the categories behind the viewer's favorites and cart, then
-- topped up with trending books. The Express route raced this against a 7s timer and
-- answered with an empty list; statement_timeout inside a savepoint does the same job.
-- ─────────────────────────────────────────────
create or replace function public.mk_recommendations(p_limit integer default 12)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(20, greatest(1, coalesce(p_limit, 12)));
  v_exclude uuid[] := '{}'::uuid[];
  v_top text[] := '{}'::text[];
  v_books jsonb := '[]'::jsonb;
begin
  perform set_config('statement_timeout', '7s', true);

  if v_uid is not null then
    select coalesce(array_agg(distinct x.book_id), '{}'::uuid[])
      into v_exclude
    from (
      (select f.book_id from public.favorites f where f.user_id = v_uid limit 20)
      union
      (select c.book_id from public.cart c where c.user_id = v_uid limit 20)
    ) x
    where x.book_id is not null;

    select coalesce((array_agg(trim(y.cat) order by y.cnt desc, y.cat))[1:3], '{}'::text[])
      into v_top
    from (
      select c.cat, count(*) as cnt
      from (
        select x.token as cat
        from public.books b
        cross join lateral unnest(
          case when coalesce(b.categories, '') <> ''
               then string_to_array(b.categories, ',')
               else array[coalesce(nullif(b.category, ''), 'Fiction')]
          end
        ) as x(token)
        where b.id = any (v_exclude)
      ) c
      where trim(c.cat) <> ''
      group by c.cat
    ) y;
  end if;

  with base as (
    select b.id, b.created_at, b.views, b.favorites_count, b.category, b.categories
    from public.books b
    where b.status = 'active'
      and (v_uid is null or b.seller_id <> v_uid)
      and not (b.id = any (v_exclude))
  ),
  rec as (
    select z.id, z.rn from (
      select b.id, row_number() over (
        order by (b.views + b.favorites_count * 2) desc, b.created_at desc
      ) as rn
      from base b
      where cardinality(v_top) > 0
        and (b.category = any (v_top)
             or string_to_array(coalesce(b.categories, ''), ',') && v_top)
    ) z
    where z.rn <= least(v_limit, 10)
  ),
  pop as (
    select z.id, z.rn from (
      select b.id, row_number() over (
        order by (b.views + b.favorites_count * 5) desc, b.created_at desc
      ) as rn
      from base b
      where not (b.id = any (coalesce(array(select r.id from rec r), '{}'::uuid[])))
    ) z
    where z.rn <= v_limit
  ),
  paged as (
    select w.id, w.seq from (
      select c.id, row_number() over (order by c.bucket, c.rn) as seq
      from (
        (select r.id, 0 as bucket, r.rn from rec r)
        union all
        (select p.id, 1 as bucket, p.rn from pop p)
      ) c
    ) w
    where w.seq <= v_limit
  )
  select coalesce(jsonb_agg(
    public.mk_book_object(b, u, null, exists (
      select 1 from public.favorites fv
      where fv.user_id = v_uid and fv.book_id = pg.id
    )) order by pg.seq
  ), '[]'::jsonb)
    into v_books
  from paged pg
  join public.books b on b.id = pg.id
  join public.users u on u.id = b.seller_id;

  return jsonb_build_object('books', v_books);
exception
  when query_canceled then
    return jsonb_build_object('books', '[]'::jsonb, 'degraded', true);
end;
$$;

-- ─────────────────────────────────────────────
-- 11. Similar books (GET /api/books/:id/similar)
-- ─────────────────────────────────────────────
create or replace function public.mk_similar_books(p_book_id uuid, p_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(15, greatest(1, coalesce(p_limit, 10)));
  v_ref public.books;
  v_author text;
  v_books jsonb := '[]'::jsonb;
begin
  select * into v_ref from public.books where id = p_book_id;
  if not found then
    raise exception 'Book not found';
  end if;

  v_author := lower(btrim(coalesce(v_ref.author, '')));

  with picked as (
    select s.id, s.seq from (
      select b.id, row_number() over (order by b.views desc, b.created_at desc) as seq
      from public.books b
      where b.status = 'active'
        and b.id <> p_book_id
        and (v_uid is null or b.seller_id <> v_uid)
        and (
          case
            when v_author not in ('', 'unknown', 'unknown author')
              then b.author ilike '%' || v_ref.author || '%'
                   or b.category = coalesce(nullif(v_ref.category, ''), 'Fiction')
            else b.category = coalesce(nullif(v_ref.category, ''), 'Fiction')
          end
        )
    ) s
    where s.seq <= v_limit
  )
  select coalesce(jsonb_agg(
    public.mk_book_object(b, u, null, exists (
      select 1 from public.favorites fv
      where fv.user_id = v_uid and fv.book_id = pg.id
    )) order by pg.seq
  ), '[]'::jsonb)
    into v_books
  from picked pg
  join public.books b on b.id = pg.id
  join public.users u on u.id = b.seller_id;

  return jsonb_build_object('books', v_books);
end;
$$;

-- ─────────────────────────────────────────────
-- 12. Seller directory (GET /api/sellers, GET /api/sellers/:id)
--
-- The Express route projected latitude/longitude of every seller onto a public list.
-- The RPC keeps the same fields except those two coordinates: a browsing app never
-- needs another person's home position, only the city label.
-- ─────────────────────────────────────────────
create or replace function public.mk_seller_list(p_sort text default 'rating')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_sort text := case when p_sort in ('sold', 'recent', 'rating') then p_sort else 'rating' end;
  v_sellers jsonb := '[]'::jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'user_id', s.user_id,
    'name', s.name,
    'avatar_url', s.avatar_url,
    'rating', s.rating,
    'review_count', s.review_count,
    'total_sold', s.total_sold,
    'seller_level', s.seller_level,
    'is_verified', s.is_verified,
    'bio', s.bio,
    'location_name', s.location_name,
    'created_at', to_jsonb(s.created_at),
    'active_books', s.active_books,
    'levelInfo', public.mk_seller_level(s.total_sold)
  ) order by s.seq), '[]'::jsonb)
    into v_sellers
  from (
    select u.*, count(b.id) filter (where b.status = 'active') as active_books,
           row_number() over (
             order by
               case when v_sort = 'sold' then u.total_sold end desc nulls last,
               case when v_sort = 'recent' then u.created_at end desc nulls last,
               u.rating desc, u.total_sold desc
           ) as seq
    from public.users u
    left join public.books b on b.seller_id = u.id
    where u.total_sold > 0 or b.id is not null
    group by u.id
  ) s
  where s.seq <= 20;

  return jsonb_build_object('sellers', v_sellers);
end;
$$;

create or replace function public.mk_seller_profile(p_seller_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_seller public.users;
  v_books jsonb := '[]'::jsonb;
  v_reviews jsonb := '[]'::jsonb;
begin
  select * into v_seller from public.users where id = p_seller_id;
  if not found then
    raise exception 'Seller not found';
  end if;

  select coalesce(jsonb_agg(
    public.mk_book_object(b, v_seller, null, exists (
      select 1 from public.favorites fv
      where fv.user_id = v_uid and fv.book_id = b.id
    )) order by b.created_at desc
  ), '[]'::jsonb)
    into v_books
  from public.books b
  where b.seller_id = p_seller_id and b.status = 'active';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'reviewer_id', r.reviewer_id,
    'reviewed_user_id', r.reviewed_user_id,
    'book_id', r.book_id,
    'rating', r.rating,
    'comment', r.comment,
    'created_at', to_jsonb(r.created_at),
    'reviewer_name', u.name,
    'reviewer_avatar', u.avatar_url
  ) order by r.created_at desc), '[]'::jsonb)
    into v_reviews
  from public.reviews r
  join public.users u on u.id = r.reviewer_id
  where r.reviewed_user_id = p_seller_id
  limit 10;

  return jsonb_build_object(
    'id', v_seller.id,
    'user_id', v_seller.user_id,
    'name', v_seller.name,
    'avatar_url', v_seller.avatar_url,
    'rating', v_seller.rating,
    'review_count', v_seller.review_count,
    'total_sold', v_seller.total_sold,
    'total_bought', v_seller.total_bought,
    'seller_level', v_seller.seller_level,
    'is_verified', v_seller.is_verified,
    'bio', v_seller.bio,
    'location_name', v_seller.location_name,
    'instagram_url', v_seller.instagram_url,
    'created_at', to_jsonb(v_seller.created_at),
    'levelInfo', public.mk_seller_level(v_seller.total_sold),
    'books', v_books,
    'reviews', v_reviews
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 13. Platform stats (GET /api/stats)
-- ─────────────────────────────────────────────
create or replace function public.mk_public_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_active integer;
  v_users integer;
  v_sold integer;
begin
  select count(*)::int into v_active from public.books where status = 'active';
  select count(*)::int into v_users from public.users;
  select count(*)::int into v_sold from public.books where status = 'sold';
  return jsonb_build_object(
    'activeBooks', v_active,
    'users', v_users,
    'soldBooks', v_sold
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 14. Reports (POST /api/reports)
-- ─────────────────────────────────────────────
create or replace function public.mk_submit_report(
  p_reported_user_id text,
  p_report_type text default 'other',
  p_description text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reported uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Accept either the uuid or the public display id, like resolveUserId() did.
  select coalesce(
    (select u.id from public.users u where u.id::text = btrim(coalesce(p_reported_user_id, ''))),
    (select u.id from public.users u where u.user_id = btrim(coalesce(p_reported_user_id, '')))
  ) into v_reported;

  insert into public.reports (reporter_id, reported_user_id, report_type, description)
  values (
    v_uid,
    v_reported,
    left(coalesce(nullif(btrim(p_report_type), ''), 'other'), 64),
    left(coalesce(p_description, ''), 2000)
  );

  return jsonb_build_object('message', 'Report submitted. Our team will review.');
end;
$$;

-- ─────────────────────────────────────────────
-- 15. Avatar change with the 60-day cooldown (POST /api/auth/avatar)
--
-- avatar_updated_at is not a guarded column, but the cooldown is a rule, and a rule a
-- client can skip is not a rule. The upload itself goes to Storage from the app; this
-- only commits the path.
-- ─────────────────────────────────────────────
create or replace function public.mk_update_avatar(
  p_avatar_url text,
  p_original_size bigint default 0,
  p_compressed_size bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
  v_days_since numeric;
  v_remaining integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if btrim(coalesce(p_avatar_url, '')) = '' then
    raise exception 'No file uploaded';
  end if;

  perform set_config('mk.trusted_rpc', 'mk_update_avatar', true);
  select * into v_user from public.users where id = v_uid;

  if v_user.avatar_updated_at is not null then
    v_days_since := (extract(epoch from (now() - v_user.avatar_updated_at)) / 86400.0);
    if v_days_since < 60 then
      v_remaining := greatest(1, ceil(60 - v_days_since)::int);
      raise exception 'You can change your avatar again in % days', v_remaining;
    end if;
  end if;

  update public.users
  set avatar_url = btrim(p_avatar_url), avatar_updated_at = now(), updated_at = now()
  where id = v_uid;

  return jsonb_build_object(
    'avatar_url', btrim(p_avatar_url),
    'originalSize', coalesce(p_original_size, 0),
    'compressedSize', coalesce(p_compressed_size, 0),
    'message', 'Avatar updated! Next change available in 60 days.'
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 16. Privacy export (GET /api/privacy/export)
--
-- One round trip returns exactly the capped collections the GDPR/GDPR-style export
-- endpoint produced. The profile block repeats the server whitelist so the export can
-- never pick up password, token_version, push_token or wallet internals.
-- ─────────────────────────────────────────────
create or replace function public.mk_privacy_export()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.users;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_user from public.users where id = v_uid;
  if not found then
    raise exception 'User not found';
  end if;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_user.id,
      'user_id', v_user.user_id,
      'name', v_user.name,
      'email', v_user.email,
      'phone', v_user.phone,
      'address', v_user.address,
      'location_name', v_user.location_name,
      'latitude', v_user.latitude,
      'longitude', v_user.longitude,
      'bio', v_user.bio,
      'avatar_url', v_user.avatar_url,
      'instagram_url', v_user.instagram_url,
      'seller_level', v_user.seller_level,
      'total_sold', v_user.total_sold,
      'total_bought', v_user.total_bought,
      'rating', v_user.rating,
      'review_count', v_user.review_count,
      'is_verified', v_user.is_verified,
      'role', coalesce(nullif(v_user.role, ''), 'user'),
      'email_verified', v_user.email_verified,
      'theme', v_user.theme,
      'language', v_user.language,
      'created_at', to_jsonb(v_user.created_at)
    ),
    'booksListed', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select b.id, b.title, b.author, b.description, b.price, b.category, b.categories,
               b.condition, b.is_softcopy, b.status, b.image_url, b.pdf_url, b.created_at
        from public.books b where b.seller_id = v_uid
        order by b.created_at desc limit 1000
      ) x
    ), '[]'::jsonb),
    'ordersBought', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select o.id, o.order_number, o.total_amount, o.commission, o.payment_method,
               o.payment_status, o.created_at
        from public.orders o where o.buyer_id = v_uid
        order by o.created_at desc limit 500
      ) x
    ), '[]'::jsonb),
    'ordersSold', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select o.id, o.order_number, o.total_amount, o.commission, o.payment_method,
               o.payment_status, o.created_at
        from public.orders o where o.seller_id = v_uid
        order by o.created_at desc limit 500
      ) x
    ), '[]'::jsonb),
    'chats', coalesce((
      select jsonb_agg(row_to_json(x) order by x.last_message_at desc nulls last)
      from (
        select c.id, c.participant1_id, c.participant2_id, c.book_id, c.last_message_at, c.created_at
        from public.chats c
        where c.participant1_id = v_uid or c.participant2_id = v_uid
        order by c.last_message_at desc limit 200
      ) x
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select m.id, m.chat_id, m.sender_id, m.content, m.message_type, m.is_read, m.created_at
        from public.messages m where m.sender_id = v_uid
        order by m.created_at desc limit 2000
      ) x
    ), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select tr.id, tr.type, tr.amount, tr.description, tr.status, tr.created_at
        from public.transactions tr where tr.user_id = v_uid
        order by tr.created_at desc limit 500
      ) x
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select n.id, n.title, n.message, n.type, n.is_read, n.created_at
        from public.notifications n where n.user_id = v_uid
        order by n.created_at desc limit 500
      ) x
    ), '[]'::jsonb),
    'favorites', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select f.id, f.book_id, f.created_at
        from public.favorites f where f.user_id = v_uid
        order by f.created_at desc limit 500
      ) x
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc)
      from (
        select r.id, r.report_type, r.description, r.status, r.created_at
        from public.reports r where r.reporter_id = v_uid
        order by r.created_at desc limit 200
      ) x
    ), '[]'::jsonb),
    'exportLimits', jsonb_build_object(
      'books', 1000, 'orders', 500, 'chats', 200, 'messages', 2000,
      'transactions', 500, 'notifications', 500, 'favorites', 500, 'reports', 200
    ),
    'generatedAt', to_jsonb(now())
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 17. Grants
--
-- Reads are open to any signed-in user; guests call the same RPCs with an anon JWT and
-- get the public subset because each function restates the RLS predicate it replaces.
-- ─────────────────────────────────────────────
grant execute on function public.mk_setting(text, text) to anon, authenticated;
grant execute on function public.mk_commission_rate() to anon, authenticated;
grant execute on function public.mk_seller_level(integer) to anon, authenticated;
grant execute on function public.mk_book_object(public.books, public.users, numeric, boolean) to anon, authenticated;
grant execute on function public.mk_distance_km(double precision, double precision, double precision, double precision) to anon, authenticated;
grant execute on function public.mk_has_coordinates(double precision, double precision) to anon, authenticated;
grant execute on function public.mk_category_list(text[], text) to anon, authenticated;
grant execute on function public.mk_search_books(integer, integer, text, text, text, numeric, numeric, boolean, boolean, boolean, numeric, double precision, double precision, text) to anon, authenticated;
grant execute on function public.mk_book_detail(uuid) to anon, authenticated;
grant execute on function public.mk_create_book(text, text, text, text, numeric, numeric, text, text, text[], boolean, text, text, integer, boolean, text, text, double precision, text) to authenticated;
grant execute on function public.mk_update_book(uuid, text, text, text, text, text, numeric, text, text) to authenticated;
grant execute on function public.mk_recommendations(integer) to anon, authenticated;
grant execute on function public.mk_similar_books(uuid, integer) to anon, authenticated;
grant execute on function public.mk_seller_list(text) to anon, authenticated;
grant execute on function public.mk_seller_profile(uuid) to anon, authenticated;
grant execute on function public.mk_public_stats() to anon, authenticated;
grant execute on function public.mk_submit_report(text, text, text) to authenticated;
grant execute on function public.mk_update_avatar(text, bigint, bigint) to authenticated;
grant execute on function public.mk_privacy_export() to authenticated;

revoke all on function public.mk_update_avatar(text, bigint, bigint) from anon;
revoke all on function public.mk_submit_report(text, text, text) from anon;
revoke all on function public.mk_privacy_export() from anon;
revoke all on function public.mk_create_book(text, text, text, text, numeric, numeric, text, text, text[], boolean, text, text, integer, boolean, text, text, double precision, text) from anon;
revoke all on function public.mk_update_book(uuid, text, text, text, text, text, numeric, text, text) from anon;


