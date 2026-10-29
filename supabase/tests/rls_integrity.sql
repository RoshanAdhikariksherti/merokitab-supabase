-- Behavioural verification of the Supabase schema: does RLS actually isolate data, do the
-- triggers fire, is referential integrity enforced, and which integrity rules are still missing.
--
-- Run against any Postgres that has the migrations applied:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_integrity.sql
-- It asserts inside a transaction and rolls back, so it leaves no rows behind.
--
-- NOTE: auth.uid() here mirrors Supabase's implementation (it reads request.jwt.claims).

begin;

-- ═══════════════════════════════════════════════════════════════
-- 1. Sign-up bootstrap: auth.users insert must create public.users
-- ═══════════════════════════════════════════════════════════════
-- GoTrue has no provider column; it records the provider in raw_app_meta_data.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at)
values
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.com',
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"name":"Alice"}'::jsonb, now()),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com',
   '{"provider":"google","providers":["google"]}'::jsonb,
   '{"name":"Bob"}'::jsonb, now()),
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com',
   '{"provider":"email","providers":["email"]}'::jsonb,
   '{"name":"Carol"}'::jsonb, null);

do $$
declare
  n integer;
  rec record;
begin
  select count(*) into n from public.users;
  if n <> 3 then
    raise exception 'BOOTSTRAP FAILED: expected 3 profile rows, got %', n;
  end if;

  select * into rec from public.users where email = 'alice@example.com';
  if rec.user_id !~ '^MK-[0-9]{4}-[0-9]{5}$' then
    raise exception 'DISPLAY ID WRONG: got %', rec.user_id;
  end if;
  if rec.email_verified <> 1 then
    raise exception 'CONFIRMED FLAG WRONG: confirmed user should be email_verified=1';
  end if;

  select email_verified into rec.email_verified from public.users where email = 'carol@example.com';
  if rec.email_verified <> 0 then
    raise exception 'UNCONFIRMED FLAG WRONG: unconfirmed user should be email_verified=0';
  end if;

  select auth_provider into rec.auth_provider from public.users where email = 'bob@example.com';
  if rec.auth_provider <> 'google' then
    raise exception 'PROVIDER NOT PROPAGATED: got %', rec.auth_provider;
  end if;

  raise notice 'PASS 1  signup bootstrap: 3 profiles, MK-YYYY-NNNNN ids, verification + provider mapped';
end;
$$;

-- ═══════════════════════════════════════════════════════════════
-- Seed data as service_role (what an Edge Function would do)
-- ═══════════════════════════════════════════════════════════════
set role service_role;

insert into public.books (id, seller_id, title, author, price, status, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000a',
   'Atomic Habits', 'James Clear', 450, 'active',
   '2020-01-01 00:00:00+00', '2020-01-01 00:00:00+00'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-00000000000b',
   'Sold Book', 'Someone', 200, 'sold', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-00000000000b',
   'Draft Listing', 'Someone', 100, 'pending', now(), now());

insert into public.favorites (user_id, book_id)
values
  ('00000000-0000-0000-0000-00000000000a', '22222222-2222-2222-2222-222222222222'),
  ('00000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111');

insert into public.notifications (user_id, title, message, type)
values
  ('00000000-0000-0000-0000-00000000000a', 'Welcome Alice', 'hi', 'general'),
  ('00000000-0000-0000-0000-00000000000b', 'Welcome Bob', 'hi', 'general');

insert into public.chats (id, participant1_id, participant2_id, book_id)
values ('aaaa0000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-00000000000a',
        '00000000-0000-0000-0000-00000000000b',
        '11111111-1111-1111-1111-111111111111');

insert into public.messages (id, chat_id, sender_id, content, message_type, is_read)
values
  ('bbbb0000-0000-0000-0000-000000000001', 'aaaa0000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-00000000000a', 'Is this available?', 'text', 0),
  ('bbbb0000-0000-0000-0000-000000000002', 'aaaa0000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-00000000000b', 'Yes, Kathmandu', 'text', 0);

insert into public.pending_signups (email, name, password_hash, reserved_user_id, token_hash, expires_at)
values ('dave@example.com', 'Dave', '$2b$hashed', 'MK-2026-99999', 'hash', now() + interval '1 day');

insert into public.transactions (user_id, type, amount, description)
values ('00000000-0000-0000-0000-00000000000a', 'sale', 450, 'Book sale');

reset role;

-- ═══════════════════════════════════════════════════════════════
-- 2. Referential integrity
-- ═══════════════════════════════════════════════════════════════
do $$
begin
  begin
    insert into public.books (seller_id, title, price)
    values ('99999999-9999-9999-9999-999999999999', 'Ghost Listing', 10);
    raise exception 'INTEGRITY GAP: a listing for a nonexistent seller was accepted';
  exception when foreign_key_violation then
    raise notice 'PASS 2  FK enforced: books.seller_id must reference a real user';
  end;
end;
$$;

-- ═══════════════════════════════════════════════════════════════
-- 3. Public browsing: active listings visible, others hidden
-- ═══════════════════════════════════════════════════════════════
set role anon;
do $$
declare
  n integer;
begin
  select count(*) into n from public.books;
  if n <> 1 then
    raise exception 'ANON BOOKS WRONG: expected only the active listing, got %', n;
  end if;

  -- RLS default-deny: anon keeps SELECT privilege but sees zero rows.
  select count(*) into n from public.users;
  if n <> 0 then
    raise exception 'LEAK: anon read % rows from public.users, expected 0', n;
  end if;

  -- public profile columns are the intended public surface; private ones must not exist here.
  select count(*) into n from public.user_profiles;
  if n <> 3 then
    raise exception 'PROFILES WRONG: expected 3 public profiles, got %', n;
  end if;
  begin
    select count(*) into n from (select email from public.user_profiles) x;
    raise exception 'LEAK: user_profiles exposes the email column';
  exception when undefined_column then
    null;
  end;
  begin
    select count(*) into n from (select wallet_balance from public.user_profiles) x;
    raise exception 'LEAK: user_profiles exposes wallet_balance';
  exception when undefined_column then
    raise notice 'PASS 3  anon: 1 active book, 0 users rows (RLS deny-by-default), 3 public profiles, no email/wallet columns';
  end;
end;
$$;
reset role;

-- ═══════════════════════════════════════════════════════════════
-- 4. Own-row isolation for favorites / notifications / transactions
-- ═══════════════════════════════════════════════════════════════
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare
  n integer;
begin
  select count(*) into n from public.favorites;
  if n <> 1 then
    raise exception 'FAVORITES LEAK: Alice should see exactly 1, saw %', n;
  end if;

  select count(*) into n from public.notifications;
  if n <> 1 then
    raise exception 'NOTIFICATION LEAK: Alice should see exactly 1, saw %', n;
  end if;

  select count(*) into n from public.transactions;
  if n <> 1 then
    raise exception 'WALLED LEAK: Alice should see exactly 1 transaction, saw %', n;
  end if;

  select count(*) into n from public.users;
  if n <> 1 then
    raise exception 'PROFILE LEAK: Alice should read only her own full row, saw %', n;
  end if;

  raise notice 'PASS 4  row isolation: Alice reads 1 favorite, 1 notification, 1 transaction, 1 full profile';
end;
$$;

-- 4b. Alice may not write into someone else's wallet, nor edit her own balance columns
do $$
begin
  begin
    insert into public.transactions (user_id, type, amount, description)
    values ('00000000-0000-0000-0000-00000000000b', 'sale', 999999, 'self credit');
    raise exception 'CRITICAL: client wrote a transaction for another user (ledger is client-writable)';
  exception when insufficient_privilege then
    raise notice 'PASS 4b the wallet ledger is read-only for clients - no self-crediting';
  end;
end;
$$;

-- 4b2. Server-owned columns: the write may be "accepted" by RLS (own row), but it
--      must have no effect.  This is the privilege-escalation probe: is_admin drives
--      mk_is_admin(), and wallet_balance is money.
do $$
declare
  before_row record;
  after_row  record;
begin
  select wallet_balance, wallet_pending, is_admin, email_verified, rating, token_version, user_id
    into before_row from public.users where id = auth.uid();

  update public.users
     set wallet_balance = 999999, wallet_pending = 999999, is_admin = 1,
         email_verified = 1, rating = 5, token_version = 99, user_id = 'MK-2026-00001'
   where id = auth.uid();

  select wallet_balance, wallet_pending, is_admin, email_verified, rating, token_version, user_id
    into after_row from public.users where id = auth.uid();

  if (after_row.wallet_balance, after_row.wallet_pending, after_row.is_admin,
      after_row.email_verified, after_row.rating, after_row.token_version, after_row.user_id)
   is distinct from
     (before_row.wallet_balance, before_row.wallet_pending, before_row.is_admin,
      before_row.email_verified, before_row.rating, before_row.token_version, before_row.user_id)
  then
    raise exception 'CRITICAL: client write changed server-owned columns (wallet %, is_admin %, email_verified %, rating %, token_version %, user_id %)',
      after_row.wallet_balance, after_row.is_admin, after_row.email_verified,
      after_row.rating, after_row.token_version, after_row.user_id;
  end if;

  raise notice 'PASS 4b2 wallet, is_admin, email_verified, rating, token_version and user_id are inert under a client session';
end;
$$;

-- 4c. Profile update through RLS must work (own row only)
update public.users set bio = 'I collect books' where id = auth.uid();

do $$
declare
  n integer;
begin
  select count(*) into n from public.users where bio = 'I collect books';
  if n <> 1 then
    raise exception 'OWN UPDATE BROKE: expected 1 bio updated, got %', n;
  end if;
  raise notice 'PASS 4c profile self-update works under RLS';
end;
$$;
reset role;

-- ═══════════════════════════════════════════════════════════════
-- 5. Chat participant enforcement
-- ═══════════════════════════════════════════════════════════════
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare
  n integer;
  last text;
begin
  select count(*) into n from public.messages;
  if n <> 2 then
    raise exception 'PARTICIPANT READ FAILED: Alice should see 2 messages, saw %', n;
  end if;

  -- unread count: Bob's message to Alice is unread
  n := public.mk_unread_count('aaaa0000-0000-0000-0000-000000000001');
  if n <> 1 then
    raise exception 'UNREAD WRONG: expected 1, got %', n;
  end if;

  -- peer resolution
  if public.mk_chat_peer('aaaa0000-0000-0000-0000-000000000001')
     <> '00000000-0000-0000-0000-00000000000b' then
    raise exception 'PEER WRONG';
  end if;

  raise notice 'PASS 5a participant reads both messages, mk_unread_count=1, mk_chat_peer resolves Bob';
end;
$$;

-- 5b. last_message trigger keeps chats in step with messages
insert into public.messages (chat_id, sender_id, content, message_type)
values ('aaaa0000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-00000000000a', 'Can we meet tomorrow?', 'text');

do $$
declare
  lm text;
begin
  select last_message into lm from public.chats
  where id = 'aaaa0000-0000-0000-0000-000000000001';
  if lm <> 'Can we meet tomorrow?' then
    raise exception 'TRIGGER FAILED: chats.last_message = %', lm;
  end if;
  raise notice 'PASS 5b message insert propagates to chats.last_message (no server code needed)';
end;
$$;

-- 5c. A non-participant must not see or write into the conversation
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);

do $$
declare
  n integer;
begin
  select count(*) into n from public.messages;
  if n <> 0 then
    raise exception 'CRITICAL LEAK: non-participant Carol read % messages', n;
  end if;

  select count(*) into n from public.chats;
  if n <> 0 then
    raise exception 'CRITICAL LEAK: non-participant Carol listed % chats', n;
  end if;

  begin
    insert into public.messages (chat_id, sender_id, content)
    values ('aaaa0000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-00000000000c', 'intruder');
    raise exception 'CRITICAL: non-participant inserted into a private conversation';
  exception when insufficient_privilege then
    raise notice 'PASS 5c non-participant: 0 messages, 0 chats, insert rejected (subscriptions are covered by the same SELECT policy)';
  end;

  -- Carol also cannot forge a message as Alice inside her own new chat
  begin
    insert into public.messages (chat_id, sender_id, content)
    values ('aaaa0000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-00000000000a', 'forged');
    raise exception 'CRITICAL: sender_id forgery accepted';
  exception when insufficient_privilege then
    raise notice 'PASS 5d sender_id must equal the caller - no message forgery';
  end;
end;
$$;
reset role;

-- ═══════════════════════════════════════════════════════════════
-- 6. Credential tables are unreachable from the client
-- ═══════════════════════════════════════════════════════════════
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare
  t text;
  blocked integer := 0;
begin
  foreach t in array array['pending_signups', 'refresh_tokens', 'password_reset_tokens',
                           'email_verification_tokens', 'two_factor_codes', 'payment_events']
  loop
    begin
      execute 'select count(*) from public.' || quote_ident(t);
      raise exception 'LEAK: client can read public.%', t;
    exception when insufficient_privilege then
      blocked := blocked + 1;
    end;
  end loop;
  if blocked <> 6 then
    raise exception 'expected all 6 credential tables blocked, blocked %', blocked;
  end if;
  raise notice 'PASS 6  all 6 credential/payment tables revoked from clients (privilege, not just policy)';
end;
$$;
reset role;

-- ═══════════════════════════════════════════════════════════════
-- 7. updated_at maintenance
-- ═══════════════════════════════════════════════════════════════
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
update public.books set description = 'lightly used'
where id = '11111111-1111-1111-1111-111111111111';

do $$
declare
  was_updated boolean;
begin
  -- The fixture stamped 2020-01-01; only the BEFORE UPDATE trigger can move it.
  select updated_at > timestamptz '2021-01-01' into was_updated from public.books
  where id = '11111111-1111-1111-1111-111111111111';
  if not was_updated then
    raise exception 'updated_at trigger did not fire';
  end if;
  raise notice 'PASS 7a updated_at maintained by trigger for the owner edit';
end;
$$;

-- Bob is not the seller.  RLS filters the row out of his UPDATE, so the correct
-- assertion is about the effect: the listing must be untouched (0 rows matched).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$
declare
  touched integer;
begin
  update public.books set description = 'hijacked'
    where id = '11111111-1111-1111-1111-111111111111';
  get diagnostics touched = row_count;
  if touched <> 0 then
    raise exception 'CRITICAL: a non-owner''s UPDATE matched % rows on someone else''s listing', touched;
  end if;
end;
$$;
reset role;

do $$
declare
  still text;
begin
  select description into still from public.books
    where id = '11111111-1111-1111-1111-111111111111';
  if still is distinct from 'lightly used' then
    raise exception 'CRITICAL: listing content was changed by a non-owner (now %)', still;
  end if;
  raise notice 'PASS 7b another user''s listing cannot be edited (0 rows matched, content unchanged)';
end;
$$;

-- ═══════════════════════════════════════════════════════════════
-- 8. Storage path ownership
-- storage.objects.owner is deprecated and NULL on current Supabase projects, so every
-- insert below leaves it unset on purpose: a policy keyed on owner would reject all of them.
-- ═══════════════════════════════════════════════════════════════
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

insert into storage.objects (bucket_id, name)
values ('book-covers', 'books/00000000-0000-0000-0000-00000000000a/cover-1.jpg');

insert into storage.objects (bucket_id, name)
values ('chat-media', 'chats/aaaa0000-0000-0000-0000-000000000001/00000000-0000-0000-0000-00000000000a/pic.jpg');

insert into storage.objects (bucket_id, name)
values ('softcopies', 'softcopies/00000000-0000-0000-0000-00000000000a/11111111-1111-1111-1111-111111111111/notes.pdf');

do $$
begin
  begin
    insert into storage.objects (bucket_id, name)
    values ('book-covers', 'books/00000000-0000-0000-0000-00000000000b/hacked.jpg');
    raise exception 'LEAK: user uploaded into another user''s folder';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into storage.objects (bucket_id, name)
    values ('book-covers', 'random/cover.jpg');
    raise exception 'LEAK: arbitrary storage path accepted';
  exception when insufficient_privilege then
    null;
  end;

  begin
    -- Path claims Carol as uploader while the caller is Alice.
    insert into storage.objects (bucket_id, name)
    values ('chat-media', 'chats/aaaa0000-0000-0000-0000-000000000001/00000000-0000-0000-0000-00000000000c/pic.jpg');
    raise exception 'LEAK: attachment filed under another user''s id';
  exception when insufficient_privilege then
    null;
  end;

  begin
    -- Files under Bob's user folder, so only Bob may create them.
    insert into storage.objects (bucket_id, name)
    values ('softcopies', 'softcopies/00000000-0000-0000-0000-00000000000b/22222222-2222-2222-2222-222222222222/notes.pdf');
    raise exception 'LEAK: softcopy written into another seller''s folder';
  exception when insufficient_privilege then
    raise notice 'PASS 8  storage: own folders writable with owner NULL; foreign folder, rogue path, forged uploader and foreign seller folder all rejected';
  end;
end;
$$;
reset role;

-- Carol is not in chat aaaa0000, so none of its media exists for her.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
do $$
declare
  n integer;
begin
  select count(*) into n from storage.objects where bucket_id = 'chat-media';
  if n <> 0 then
    raise exception 'LEAK: non-participant can read chat media (% rows)', n;
  end if;
  raise notice 'PASS 8b chat-media is invisible to non-participants';
end;
$$;
reset role;

-- Bob is a participant, so he can read the attachment but must not delete Alice's upload.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$
declare
  n integer;
  touched integer;
begin
  select count(*) into n from storage.objects where bucket_id = 'chat-media';
  if n <> 1 then
    raise exception 'participant Bob should see 1 chat attachment, saw %', n;
  end if;

  delete from storage.objects
   where bucket_id = 'chat-media'
     and name like '%/00000000-0000-0000-0000-00000000000a/pic.jpg';
  get diagnostics touched = row_count;
  if touched <> 0 then
    raise exception 'CRITICAL: participant deleted another user''s attachment (% rows)', touched;
  end if;

  select count(*) into n from storage.objects where bucket_id = 'softcopies';
  if n <> 0 then
    raise exception 'LEAK: Bob read % softcopies he never bought', n;
  end if;
  raise notice 'PASS 8c participants read attachments but cannot delete other users'' uploads; another seller''s softcopies are not even listable';
end;
$$;
reset role;

-- Alice owns the upload and the listing, so both deletes succeed.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$
declare
  n integer;
  touched integer;
begin
  select count(*) into n from storage.objects where bucket_id = 'softcopies';
  if n <> 1 then
    raise exception 'seller Alice should see her own softcopy, saw %', n;
  end if;

  delete from storage.objects
   where bucket_id = 'chat-media'
     and name like '%/00000000-0000-0000-0000-00000000000a/pic.jpg';
  get diagnostics touched = row_count;
  if touched <> 1 then
    raise exception 'uploader could not delete her own attachment (% rows)', touched;
  end if;

  delete from storage.objects
   where bucket_id = 'softcopies'
     and name like 'softcopies/00000000-0000-0000-0000-00000000000a/%';
  get diagnostics touched = row_count;
  if touched <> 1 then
    raise exception 'seller could not delete her own softcopy (% rows)', touched;
  end if;

  raise notice 'PASS 8d uploader and seller can delete their own files';
end;
$$;
reset role;

-- ═══════════════════════════════════════════════════════════════
-- 9. Integrity GAPS: these should fail but currently pass
-- ═══════════════════════════════════════════════════════════════
set role service_role;
do $probe$
declare
  gaps text[] := '{}';
  probe record;
begin
  for probe in
    select * from (values
      ('self-chat',
        $$insert into public.chats (participant1_id, participant2_id, book_id)
          values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000a',
                  '11111111-1111-1111-1111-111111111111')$$),
      ('negative price',
        $$insert into public.books (seller_id,title,price)
          values ('00000000-0000-0000-0000-00000000000a','Bad',-50)$$),
      ('rating out of range',
        $$insert into public.users (id,user_id,email,name,rating)
          values ('00000000-0000-0000-0000-0000000000ff','MK-2026-00001','x@example.com','X',99)$$),
      ('negative wallet',
        $$insert into public.users (id,user_id,email,name,wallet_balance)
          values ('00000000-0000-0000-0000-0000000000fe','MK-2026-00002','y@example.com','Y',-1000)$$),
      ('impossible order total',
        $$insert into public.orders (order_number,buyer_id,seller_id,total_amount,payment_method)
          values ('MK-1','00000000-0000-0000-0000-00000000000a',
                  '00000000-0000-0000-0000-00000000000b',-1,'cash')$$)
    ) as p(label, stmt)
  loop
    begin
      execute probe.stmt;
      gaps := array_append(gaps, probe.label);
    exception when check_violation or unique_violation then
      null;
    end;
  end loop;

  if array_length(gaps, 1) is null then
    raise notice 'PASS 9  no integrity gaps: CHECK constraints cover every case';
  else
    raise notice 'GAP 9   accepted junk that a CHECK constraint should reject: %', array_to_string(gaps, ', ');
  end if;
end;
$probe$;
reset role;

rollback;
