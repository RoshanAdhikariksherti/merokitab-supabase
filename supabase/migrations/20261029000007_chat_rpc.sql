-- ═══════════════════════════════════════════════════════════════════════════
-- 20261029000007_chat_rpc.sql
--
-- Chat data plane moved from server/routes/chats.ts + server/routes/websocket.ts
-- into SECURITY DEFINER RPCs so the Expo app can talk to PostgREST directly and no
-- Express process is required.
--
-- Why RPCs instead of table policies: RLS answers "may this row be touched", never
-- "which column" and never "is the other participant entitled to this peer's name".
-- A chat list needs peer display names (users RLS hides them) and message mutations
-- need per-column ownership, so both live in definer functions that run checks the
-- Express handlers used to run.
--
-- Posture change, stated plainly: message text is stored in the clear.
-- The legacy server encrypted chat content with AES-256-GCM at rest, and the client
-- stub in lib/encryption.ts was already a no-op, so the ciphertext only ever existed
-- server-side. A client-direct architecture cannot keep that property without
-- shipping the key inside the app bundle, which the migration constraints forbid.
-- Confidentiality now comes from RLS (participant-only reads, including for Realtime).
--
-- Every statement is re-runnable. No rows are modified.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- 1. Trusted-write channel
--
-- A definer RPC inherits the caller's JWT claims, so the column guards from
-- 20261029000005 would silently revert the very counters these RPCs own (review
-- averages, wallet totals, reserved→sold, view counts). Each RPC announces itself
-- with a transaction-local GUC and the guards allow only the named writers.
-- A client cannot set this GUC: PostgREST exposes no set_config and no header path
-- for arbitrary settings, and the value is dropped at end of transaction.
-- ─────────────────────────────────────────────
create or replace function public.mk_trusted_rpc()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('mk.trusted_rpc', true), ''), '');
$$;

comment on function public.mk_trusted_rpc() is
  'Name of the mk_* RPC that claimed write authority for this transaction, or the empty string';

-- Redefine the guards from 20261029000005 with the allow-lists. Column reverts are
-- unchanged; only the early-exit condition grows.
create or replace function public.mk_guard_users_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role()
     or public.mk_trusted_rpc() in (
       'mk_update_avatar', 'mk_submit_review', 'mk_update_review', 'mk_delete_review',
       'mk_place_order', 'mk_mark_payment_completed', 'mk_mark_payment_failed',
       'mk_withdraw_wallet'
     )
  then
    return new;
  end if;

  new.id                  := old.id;
  new.user_id             := old.user_id;
  new.email               := old.email;
  new.password            := old.password;
  new.auth_provider       := old.auth_provider;
  new.email_verified      := old.email_verified;
  new.email_verified_at   := old.email_verified_at;
  new.role                := old.role;
  new.is_admin            := old.is_admin;
  new.is_verified         := old.is_verified;
  new.seller_level        := old.seller_level;
  new.rating              := old.rating;
  new.review_count        := old.review_count;
  new.total_sold          := old.total_sold;
  new.total_bought        := old.total_bought;
  new.total_earned        := old.total_earned;
  new.total_spent         := old.total_spent;
  new.wallet_balance      := old.wallet_balance;
  new.wallet_pending      := old.wallet_pending;
  new.token_version       := old.token_version;
  new.created_at          := old.created_at;

  return new;
end;
$$;

create or replace function public.mk_guard_books_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role()
     or public.mk_trusted_rpc() in (
       'mk_book_detail', 'mk_update_book', 'mk_place_order', 'mk_cancel_order',
       'mk_mark_payment_completed', 'mk_mark_payment_failed'
     )
  then
    return new;
  end if;

  new.id            := old.id;
  new.seller_id     := old.seller_id;
  new.views         := old.views;
  new.ml_confidence := old.ml_confidence;
  new.created_at    := old.created_at;

  return new;
end;
$$;

create or replace function public.mk_guard_orders_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.mk_is_service_role()
     or public.mk_trusted_rpc() in (
       'mk_place_order', 'mk_cancel_order', 'mk_mark_payment_completed', 'mk_mark_payment_failed'
     )
  then
    return new;
  end if;

  new.id                    := old.id;
  new.order_number          := old.order_number;
  new.buyer_id              := old.buyer_id;
  new.seller_id             := old.seller_id;
  new.total_amount          := old.total_amount;
  new.commission            := old.commission;
  new.payment_method        := old.payment_method;
  new.payment_status        := old.payment_status;
  new.payment_reference     := old.payment_reference;
  new.payment_provider_data := old.payment_provider_data;
  new.payment_verified_at   := old.payment_verified_at;
  new.created_at            := old.created_at;

  return new;
end;
$$;

-- ─────────────────────────────────────────────
-- 2. Offline push without a Node process
--
-- sendFirebasePush() ran inside the Express request. FCM credentials cannot ship in
-- the app bundle, so mutations record intent here and the `notify` Edge Function
-- drains the queue and re-reads the rows it is about to describe (a queued id is not
-- spoofable the way a client-supplied title would be).
-- ─────────────────────────────────────────────
create table if not exists public.push_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('chat_message', 'order_placed', 'nearby_books', 'payment_status')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts integer not null default 0,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_push_jobs_pending on public.push_jobs (status, created_at)
  where status = 'pending';

alter table public.push_jobs enable row level security;
-- No policy and no grant: only the definer functions below and the service role see this.
revoke all on public.push_jobs from anon, authenticated;

create or replace function public.mk_queue_push(p_kind text, p_payload jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.push_jobs (kind, payload)
  values (p_kind, coalesce(p_payload, '{}'::jsonb));
exception when check_violation then
  -- An unknown kind must not break the user-facing write that queued it.
  null;
end;
$$;

-- ─────────────────────────────────────────────
-- 3. chats.last_message preview
--
-- server/routes/chats.ts wrote the preview by hand at every call site; one trigger
-- now derives it from the message row, so an image never leaves a storage path in the
-- chat list and a deleted message never leaves its text behind.
-- ─────────────────────────────────────────────
create or replace function public.mk_message_preview(p_content text, p_message_type text, p_is_deleted smallint)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_is_deleted, 0) = 1 then 'Message deleted'
    when coalesce(p_message_type, 'text') = 'image' then '[IMG] Photo'
    else coalesce(p_content, '')
  end;
$$;

create or replace function public.mk_sync_chat_last_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.chats
  set last_message = public.mk_message_preview(new.content, new.message_type, new.is_deleted),
      last_message_at = new.created_at
  where id = new.chat_id
    -- A reply to an older message must not drag the conversation order backwards.
    and new.created_at >= chats.last_message_at;
  return new;
end;
$$;

-- The edit / delete / react paths touch chats directly, so the insert trigger alone is
-- not enough: re-run the derivation on message updates too.
create or replace function public.mk_sync_chat_on_message_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.id = (select id from public.messages where chat_id = new.chat_id order by created_at desc limit 1) then
    update public.chats
    set last_message = public.mk_message_preview(new.content, new.message_type, new.is_deleted)
    where id = new.chat_id;
  end if;
  return new;
end;
$$;

drop trigger if exists mk_on_message_updated on public.messages;
create trigger mk_on_message_updated
  after update on public.messages
  for each row execute function public.mk_sync_chat_on_message_update();

-- ─────────────────────────────────────────────
-- 4. Message payload hydration (mapChatMessageForResponse, server/routes/helpers.ts:294)
-- ─────────────────────────────────────────────
create or replace function public.mk_reaction_map(p_reaction_json text)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_raw jsonb;
  v_clean jsonb := '{}'::jsonb;
begin
  begin
    v_raw := nullif(coalesce(p_reaction_json, ''), '')::jsonb;
  exception when others then
    v_raw := null;
  end;

  if v_raw is null or jsonb_typeof(v_raw) <> 'object' then
    return '{}'::jsonb;
  end if;

  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    into v_clean
  from jsonb_each(v_raw)
  where jsonb_typeof(value) = 'string'
    and trim(value #>> '{}') <> '';

  return v_clean;
end;
$$;

create or replace function public.mk_reaction_summary(p_reactions jsonb)
returns jsonb
language sql
stable
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('emoji', e.emoji, 'count', e.cnt) order by e.emoji),
    '[]'::jsonb
  )
  from (
    select trim(value #>> '{}') as emoji, count(*)::int as cnt
    from jsonb_each(coalesce(p_reactions, '{}'::jsonb))
    group by 1
  ) e;
$$;

-- Full payload shape the Express layer used to hand back, including the peer display
-- columns that a client-side join cannot reach through users RLS.
create or replace function public.mk_message_json(p_message_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_strip_nulls(
    jsonb_build_object(
      'id', m.id,
      'chat_id', m.chat_id,
      'sender_id', m.sender_id,
      'sender_name', u.name,
      'sender_avatar', u.avatar_url,
      'content', m.content,
      'image_url', case when m.message_type = 'image' then m.content else '' end,
      'message_type', m.message_type,
      'is_read', m.is_read,
      'is_deleted', m.is_deleted,
      'original_size', case when coalesce(m.original_size, 0) > 0 then m.original_size end,
      'compressed_size', case when coalesce(m.compressed_size, 0) > 0 then m.compressed_size end,
      'reply_to_message_id', nullif(m.reply_to_message_id::text, ''),
      'reply_preview', m.reply_preview,
      'reaction_json', public.mk_reaction_map(m.reaction_json)::text,
      'reaction_by_user', public.mk_reaction_map(m.reaction_json),
      'reactions', public.mk_reaction_summary(public.mk_reaction_map(m.reaction_json)),
      'edited_at', to_jsonb(m.edited_at),
      'deleted_at', to_jsonb(m.deleted_at),
      'created_at', to_jsonb(m.created_at)
    )
  )
  from public.messages m
  join public.users u on u.id = m.sender_id
  where m.id = p_message_id;
$$;

-- ─────────────────────────────────────────────
-- 5. Chat reads
-- ─────────────────────────────────────────────
create or replace function public.mk_chat_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  -- other_online replaces the Redis socket-room lookup: the app now refreshes
  -- users.last_seen_at while it holds a live Realtime connection, so freshness is the
  -- presence signal instead of a socket id.
  return (
    select coalesce(
      jsonb_agg((to_jsonb(t) - 'sort_at') order by t.sort_at desc),
      '[]'::jsonb
    )
    from (
      select
        c.id,
        c.book_id,
        c.last_message,
        to_jsonb(c.last_message_at) as last_message_at,
        to_jsonb(c.created_at) as created_at,
        c.last_message_at as sort_at,
        peer.id as other_id,
        peer.name as other_name,
        peer.avatar_url as other_avatar,
        to_jsonb(peer.last_seen_at) as other_last_seen,
        case when peer.last_seen_at > now() - interval '3 minutes' then 1 else 0 end as other_online,
        b.title as book_title,
        b.price as book_price,
        b.image_url as book_image,
        (
          select count(*)::int
          from public.messages m
          where m.chat_id = c.id
            and m.sender_id <> v_uid
            and m.is_read = 0
            and m.is_deleted = 0
        ) as unread_count
      from public.chats c
      join lateral (
        select u.id, u.name, u.avatar_url, u.last_seen_at
        from public.users u
        where u.id = case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
      ) peer on true
      left join public.books b on b.id = c.book_id
      where c.participant1_id = v_uid or c.participant2_id = v_uid
    ) t
  );
end;
$$;

create or replace function public.mk_chat_messages(
  p_chat_id uuid,
  p_limit integer default 100,
  p_before timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_limit integer;
  v_rows jsonb := '[]'::jsonb;
  v_count integer;
  v_has_more boolean;
  v_read_updated integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  v_limit := least(300, greatest(20, coalesce(p_limit, 100)));

  select count(*) into v_count
  from public.messages m
  where m.chat_id = p_chat_id
    and (p_before is null or m.created_at < p_before);
  v_has_more := v_count > v_limit;

  select coalesce(jsonb_agg(public.mk_message_json(m.id) order by m.created_at asc), '[]'::jsonb)
    into v_rows
  from (
    select m.id, m.created_at
    from public.messages m
    where m.chat_id = p_chat_id
      and (p_before is null or m.created_at < p_before)
    order by m.created_at desc
    limit v_limit
  ) m;

  -- Opening a conversation clears the peer's unread rows for it. The peer's own
  -- Realtime subscription sees those rows flip to is_read = 1, which is how the read
  -- receipt travels now that there is no socket room to push to.
  update public.messages
  set is_read = 1
  where chat_id = p_chat_id
    and sender_id <> v_uid
    and is_read = 0;
  get diagnostics v_read_updated = row_count;

  update public.users
  set last_seen_at = now()
  where id = v_uid;

  return jsonb_build_object(
    'messages', v_rows,
    'hasMore', v_has_more,
    'readMarked', v_read_updated
  );
end;
$$;

-- One negotiation thread per (listing, pair) - the Express layer only got this right by
-- checking both participant orderings at every call site.
create unique index if not exists idx_chats_book_pair on public.chats (
  book_id,
  least(participant1_id, participant2_id),
  greatest(participant1_id, participant2_id)
);

-- ─────────────────────────────────────────────
-- 6. Chat writes
-- ─────────────────────────────────────────────
create or replace function public.mk_create_chat(
  p_recipient_id text,
  p_book_id uuid,
  p_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_recipient uuid;
  v_seller uuid;
  v_chat_id uuid;
  v_text text := trim(coalesce(p_message, ''));
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select u.id into v_recipient
  from public.users u
  where u.id::text = p_recipient_id or u.user_id = p_recipient_id
  limit 1;

  if v_recipient is null then
    raise exception 'Recipient not found';
  end if;
  if v_recipient = v_uid then
    raise exception 'You cannot chat with yourself';
  end if;

  select b.seller_id into v_seller
  from public.books b
  where b.id = p_book_id;

  if v_seller is null then
    raise exception 'Book not found';
  end if;
  if v_uid <> v_seller and v_recipient <> v_seller then
    raise exception 'A chat must include the seller of this book';
  end if;

  select c.id into v_chat_id
  from public.chats c
  where c.book_id = p_book_id
    and ((c.participant1_id = v_uid and c.participant2_id = v_recipient)
      or (c.participant1_id = v_recipient and c.participant2_id = v_uid));

  if v_chat_id is null then
    insert into public.chats (participant1_id, participant2_id, book_id, last_message)
    values (v_uid, v_recipient, p_book_id, v_text)
    on conflict do nothing;

    select c.id into v_chat_id
    from public.chats c
    where c.book_id = p_book_id
      and ((c.participant1_id = v_uid and c.participant2_id = v_recipient)
        or (c.participant1_id = v_recipient and c.participant2_id = v_uid));
  end if;

  if v_text <> '' then
    insert into public.messages (chat_id, sender_id, content, message_type)
    values (v_chat_id, v_uid, v_text, 'text');

    insert into public.notifications (user_id, icon, title, message, type, reference_id)
    values (v_recipient, 'MSG', 'New Message',
            (select name from public.users where id = v_uid) || ': ' || left(v_text, 50),
            'chat', v_chat_id);
  end if;

  return jsonb_build_object('chatId', v_chat_id);
end;
$$;

create or replace function public.mk_send_chat_message(
  p_chat_id uuid,
  p_content text,
  p_message_type text default 'text',
  p_reply_to_message_id uuid default null,
  p_original_size integer default null,
  p_compressed_size integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_sender_name text;
  v_type text := case when coalesce(p_message_type, 'text') = 'image' then 'image' else 'text' end;
  v_text text := coalesce(p_content, '');
  v_reply_preview text := '';
  v_recent integer;
  v_message_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  if v_type = 'image' then
    if btrim(v_text) = '' then
      raise exception 'Image path is required';
    end if;
  elsif btrim(v_text) = '' then
    raise exception 'Message cannot be empty';
  end if;

  -- server/routes/websocket.ts rate-limited 15 sends per 10s per user in Redis.
  select count(*) into v_recent
  from public.messages
  where sender_id = v_uid
    and created_at > now() - interval '10 seconds';
  if v_recent >= 15 then
    raise exception 'Too many chat messages. Please slow down.';
  end if;

  if p_reply_to_message_id is not null then
    select case
             when m.is_deleted = 1 then 'Message deleted'
             when m.message_type = 'image' then 'Photo'
             else left(m.content, 80)
           end
      into v_reply_preview
    from public.messages m
    where m.id = p_reply_to_message_id
      and m.chat_id = p_chat_id;
    if v_reply_preview is null then
      p_reply_to_message_id := null;
      v_reply_preview := '';
    end if;
  end if;

  select name into v_sender_name from public.users where id = v_uid;

  insert into public.messages (
    chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview,
    original_size, compressed_size
  )
  values (
    p_chat_id, v_uid,
    case when v_type = 'image' then v_text else btrim(v_text) end,
    v_type, p_reply_to_message_id, v_reply_preview,
    greatest(0, coalesce(p_original_size, 0)),
    greatest(0, coalesce(p_compressed_size, 0))
  )
  returning id into v_message_id;

  insert into public.notifications (user_id, icon, title, message, type, reference_id)
  values (
    v_peer, 'MSG', 'New Message',
    case when v_type = 'image'
         then v_sender_name || ': Photo'
         else v_sender_name || ': ' || left(btrim(v_text), 50)
    end,
    'chat', p_chat_id
  );

  -- Offline delivery only; an app that is open already sees the insert over Realtime.
  perform public.mk_queue_push('chat_message', jsonb_build_object('messageId', v_message_id));

  return jsonb_build_object(
    'id', v_message_id,
    'chatId', p_chat_id,
    'message', public.mk_message_json(v_message_id)
  );
end;
$$;

create or replace function public.mk_edit_chat_message(
  p_chat_id uuid,
  p_message_id uuid,
  p_content text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_sender uuid;
  v_deleted smallint;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  select sender_id, is_deleted into v_sender, v_deleted
  from public.messages
  where id = p_message_id and chat_id = p_chat_id;

  if v_sender is null then
    raise exception 'Message not found';
  end if;
  if v_sender <> v_uid then
    raise exception 'You can only edit your own messages' using errcode = '42501';
  end if;
  if v_deleted = 1 then
    raise exception 'Deleted messages cannot be edited';
  end if;

  update public.messages
  set content = coalesce(p_content, ''),
      updated_at = now()
  where id = p_message_id;

  return jsonb_build_object('message', public.mk_message_json(p_message_id));
end;
$$;

create or replace function public.mk_delete_chat_message(p_chat_id uuid, p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_sender uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  select sender_id into v_sender
  from public.messages
  where id = p_message_id and chat_id = p_chat_id;

  if v_sender is null then
    raise exception 'Message not found';
  end if;
  if v_sender <> v_uid then
    raise exception 'You can only delete your own messages' using errcode = '42501';
  end if;

  update public.messages
  set is_deleted = 1,
      deleted_at = now(),
      content = '',
      message_type = 'text',
      reaction_json = '{}',
      updated_at = now()
  where id = p_message_id
    and is_deleted = 0;

  return jsonb_build_object('message', public.mk_message_json(p_message_id));
end;
$$;

create or replace function public.mk_react_chat_message(
  p_chat_id uuid,
  p_message_id uuid,
  p_emoji text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_map jsonb;
  v_existing jsonb;
  v_emoji text := btrim(coalesce(p_emoji, ''));
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  select public.mk_reaction_map(m.reaction_json) into v_map
  from public.messages m
  where m.id = p_message_id and m.chat_id = p_chat_id;

  if v_map is null then
    raise exception 'Message not found';
  end if;

  select v_map -> v_uid::text into v_existing;

  if v_emoji = '' or coalesce(v_existing #>> '{}', '') = v_emoji then
    v_map := v_map - v_uid::text;
  else
    v_map := jsonb_set(v_map, array[v_uid::text], to_jsonb(v_emoji), true);
  end if;

  update public.messages
  set reaction_json = coalesce(v_map, '{}'::jsonb)::text,
      updated_at = now()
  where id = p_message_id;

  return jsonb_build_object('message', public.mk_message_json(p_message_id));
end;
$$;

create or replace function public.mk_forward_chat_message(
  p_chat_id uuid,
  p_message_id uuid,
  p_target_chat_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target_peer uuid;
  v_source jsonb;
  v_content text;
  v_type text;
  v_new_id uuid;
  v_sender_name text;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_target_peer
  from public.chats c
  where c.id = p_target_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_target_peer is null then
    raise exception 'Target chat not found';
  end if;

  if not exists (
    select 1 from public.chats c
    where c.id = p_chat_id
      and (c.participant1_id = v_uid or c.participant2_id = v_uid)
  ) then
    raise exception 'Source chat not found';
  end if;

  select jsonb_build_object(
           'content', m.content,
           'type', m.message_type,
           'deleted', m.is_deleted
         )
    into v_source
  from public.messages m
  where m.id = p_message_id and m.chat_id = p_chat_id;

  if v_source is null then
    raise exception 'Message not found';
  end if;
  if (v_source ->> 'deleted')::int = 1 then
    raise exception 'Deleted messages cannot be forwarded';
  end if;

  v_type := case when coalesce(v_source ->> 'type', 'text') = 'image' then 'image' else 'text' end;
  v_content := btrim(coalesce(v_source ->> 'content', ''));

  if v_content = '' then
    raise exception 'Message content unavailable for forwarding';
  end if;

  select name into v_sender_name from public.users where id = v_uid;

  insert into public.messages (chat_id, sender_id, content, message_type, reply_preview)
  values (p_target_chat_id, v_uid, v_content, v_type, 'Forwarded')
  returning id into v_new_id;

  insert into public.notifications (user_id, icon, title, message, type, reference_id)
  values (v_target_peer, 'MSG', 'New Message', v_sender_name || ': ' || left(v_content, 50),
          'chat', p_target_chat_id);

  perform public.mk_queue_push('chat_message', jsonb_build_object('messageId', v_new_id));

  return jsonb_build_object(
    'chatId', p_target_chat_id,
    'message', public.mk_message_json(v_new_id)
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 7. Read receipts without a socket server
--
-- The Express layer pushed messages_read over Socket.IO. PostgREST has no push, so
-- the read state itself travels as a messages UPDATE (replica identity is already
-- FULL) and mk_mark_chat_read is the explicit client call that flips it.
-- ─────────────────────────────────────────────
create or replace function public.mk_mark_chat_read(p_chat_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_peer uuid;
  v_updated integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select case when c.participant1_id = v_uid then c.participant2_id else c.participant1_id end
    into v_peer
  from public.chats c
  where c.id = p_chat_id
    and (c.participant1_id = v_uid or c.participant2_id = v_uid);

  if v_peer is null then
    raise exception 'Chat not found';
  end if;

  update public.messages
  set is_read = 1
  where chat_id = p_chat_id
    and sender_id <> v_uid
    and is_read = 0;
  get diagnostics v_updated = row_count;

  update public.users set last_seen_at = now() where id = v_uid;

  return jsonb_build_object('chatId', p_chat_id, 'updated', v_updated, 'peerId', v_peer);
end;
$$;

-- ─────────────────────────────────────────────
-- 8. Peer contact after payment
--
-- /api/chats exposed the counterpart only to participants; the app needs the same
-- answer for the delivery handoff, so it asks for one chat member by id.
-- ─────────────────────────────────────────────
create or replace function public.mk_chat_peer_profile(p_chat_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', u.id,
    'user_id', u.user_id,
    'name', u.name,
    'avatar_url', u.avatar_url,
    'phone', u.phone,
    'rating', u.rating,
    'review_count', u.review_count,
    'seller_level', u.seller_level,
    'is_verified', u.is_verified
  )
  from public.chats c
  join public.users u
    on u.id = case when c.participant1_id = auth.uid() then c.participant2_id else c.participant1_id end
  where c.id = p_chat_id
    and (c.participant1_id = auth.uid() or c.participant2_id = auth.uid());
$$;

-- ─────────────────────────────────────────────
-- 9. Presence heartbeat
--
-- Replaces markUserSocketOnline/Offline: the app calls this while its Realtime
-- connection is alive, and leaves it alone when it is not.
-- ─────────────────────────────────────────────
create or replace function public.mk_touch_presence(p_online boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  update public.users
  set last_seen_at = case when p_online then now() else last_seen_at end
  where id = v_uid;

  return jsonb_build_object('lastSeenAt', to_jsonb((select last_seen_at from public.users where id = v_uid)));
end;
$$;

-- ─────────────────────────────────────────────
-- Grants
-- ─────────────────────────────────────────────
grant execute on function public.mk_message_preview(text, text, smallint) to authenticated;
grant execute on function public.mk_reaction_map(text) to authenticated;
grant execute on function public.mk_reaction_summary(jsonb) to authenticated;
grant execute on function public.mk_message_json(uuid) to authenticated;
grant execute on function public.mk_chat_list() to authenticated;
grant execute on function public.mk_chat_messages(uuid, integer, timestamptz) to authenticated;
grant execute on function public.mk_create_chat(text, uuid, text) to authenticated;
grant execute on function public.mk_send_chat_message(uuid, text, text, uuid, integer, integer) to authenticated;
grant execute on function public.mk_edit_chat_message(uuid, uuid, text) to authenticated;
grant execute on function public.mk_delete_chat_message(uuid, uuid) to authenticated;
grant execute on function public.mk_react_chat_message(uuid, uuid, text) to authenticated;
grant execute on function public.mk_forward_chat_message(uuid, uuid, uuid) to authenticated;
grant execute on function public.mk_mark_chat_read(uuid) to authenticated;
grant execute on function public.mk_chat_peer_profile(uuid) to authenticated;
grant execute on function public.mk_touch_presence(boolean) to authenticated;
grant execute on function public.mk_trusted_rpc() to authenticated;
