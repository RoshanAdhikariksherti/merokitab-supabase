-- ─────────────────────────────────────────────────────────────────────────────
-- MeroKitab — RPC execute privileges (2026-10-29)
--
-- Why this migration exists
-- -------------------------
-- This project's pg_default_acl grants EXECUTE on every future function in the
-- public schema to anon, authenticated and service_role:
--
--   postgres | f | {postgres=X, anon=X, authenticated=X, service_role=X}
--
-- So `grant execute on function … to service_role` never *restricted* anything: the
-- implicit PUBLIC/anon/authenticated grant stayed in place. Probing the running project
-- with only the anon key confirmed two reachable holes in functions this migration set
-- introduced:
--
--   * mk_message_json(<uuid>)  SECURITY DEFINER, no caller check → returned another
--     user's private message content, sender name and avatar. RLS on public.messages
--     was bypassed entirely.
--   * mk_queue_push(kind, payload) → 204 for anon. The queued job is hydrated later by
--     mk_push_payload, which does enforce the service role, so the payload text cannot be
--     forged — but an anonymous caller could still enqueue work and trigger pushes that
--     carry a real message body to a real device.
--
-- The guard triggers (mk_guard_*), the sync triggers (mk_sync_*), the policy helpers
-- (mk_is_admin, mk_is_chat_participant, mk_is_service_role) and the shaping helpers used
-- inside RLS policies keep their caller-facing grants: policies are evaluated as the
-- querying role, so restricting those would break every read.
-- ─────────────────────────────────────────────

-- ─────────────────────────────────────────────
-- 1. Internal-only helpers: no HTTP caller at all.
--    They are invoked from SECURITY DEFINER functions, which run as the owner (postgres),
--    so revoking the caller-facing grants does not break those call chains.
-- ─────────────────────────────────────────────
do $$
declare
  sig text;
begin
  for sig in
    select unnest(array[
      'public.mk_message_json(uuid)',
      'public.mk_queue_push(text, jsonb)',
      'public.mk_push_payload(text, uuid)',
      'public.mk_mark_payment_completed(uuid, text, text, jsonb, text)',
      'public.mk_mark_payment_failed(uuid, text, text, jsonb, text)',
      'public.mk_json_object(text)',
      'public.mk_provider_data(text)',
      'public.mk_payment_event_json(public.payment_events)',
      'public.mk_payment_event_summary(jsonb)',
      'public.mk_generate_display_user_id()'
    ])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', sig);
    execute format('grant execute on function %s to service_role', sig);
  end loop;
end
$$;

-- ─────────────────────────────────────────────
-- 2. Client-facing functions that the legacy API only allowed for a signed-in user.
--    mk_validate_coupon was a POST /api/coupons/validate behind authMiddleware, and
--    mk_refresh_seller_rating writes to public.users, so neither belongs to anon.
--    The explicit `to authenticated` grants from the earlier migrations stay in force;
--    only the inherited PUBLIC/anon access is being removed. Revoking `from anon` alone is
--    not enough: the =X/postgres PUBLIC aclitem keeps resolving to anon until it is dropped.
-- ─────────────────────────────────────────────
revoke all on function public.mk_validate_coupon(text) from public, anon;
revoke all on function public.mk_refresh_seller_rating(uuid) from public, anon;

-- ─────────────────────────────────────────────
-- 3. mk_message_json gets its own participant check.
--    Step 1 removes the anonymous call path, but this function returns private message
--    bodies, so it should refuse a caller who is not in the conversation even if a future
--    migration hands the grant back. The service role bypasses the check because the notify
--    function hydrates a push from a message row without a user JWT.
--    Output shape is unchanged: same jsonb keys, same inner join on the sender row.
-- ─────────────────────────────────────────────
create or replace function public.mk_message_json(p_message_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_chat_id uuid;
  v_payload jsonb;
begin
  select chat_id into v_chat_id from public.messages where id = p_message_id;
  if not found then
    raise exception 'Message not found';
  end if;

  if not public.mk_is_service_role() and not public.mk_is_chat_participant(v_chat_id) then
    raise exception 'Message not found' using errcode = '42501';
  end if;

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
    into v_payload
  from public.messages m
  join public.users u on u.id = m.sender_id
  where m.id = p_message_id;

  return v_payload;
end;
$$;

-- ─────────────────────────────────────────────
-- 4. Future functions start closed.
--    Without this, every `create function` added later is anon-executable again and the
--    hole this migration closes simply reopens. Anything new that must be callable from
--    the client needs an explicit grant, which is how the catalog and commerce RPCs are
--    already written.
-- ─────────────────────────────────────────────
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 5. Prove the restriction took, before telling PostgREST to reload.
-- ─────────────────────────────────────────────
do $$
declare
  v_bad text;
  v_missing text;
begin
  select string_agg(p.proname, ', ' order by p.proname)
    into v_bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('mk_message_json', 'mk_queue_push', 'mk_push_payload', 'mk_mark_payment_completed',
                      'mk_mark_payment_failed', 'mk_json_object', 'mk_provider_data',
                      'mk_payment_event_json', 'mk_payment_event_summary', 'mk_generate_display_user_id')
    and (has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute'));

  if v_bad is not null then
    raise exception 'internal functions still callable from a client role: %', v_bad;
  end if;

  if not has_function_privilege('service_role', 'public.mk_message_json(uuid)'::regprocedure, 'execute') then
    raise exception 'service_role lost execute on mk_message_json';
  end if;

  -- The client surface must survive: these are the ones the app calls with a user JWT.
  select string_agg(need.name, ', ' order by need.name)
    into v_missing
  from (
    select 'mk_send_chat_message' as name
    union all select 'mk_chat_messages'
    union all select 'mk_chat_list'
    union all select 'mk_create_chat'
    union all select 'mk_public_stats'
    union all select 'mk_search_books'
    union all select 'mk_validate_coupon'
    union all select 'mk_refresh_seller_rating'
  ) need
  where not has_function_privilege(
    'authenticated',
    (select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = need.name limit 1),
    'execute'
  );

  if v_missing is not null then
    raise exception 'client-facing RPC grants were damaged by the revoke pass: %', v_missing;
  end if;

  if has_function_privilege('anon', (select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'mk_validate_coupon' limit 1), 'execute') then
    raise exception 'mk_validate_coupon is still reachable by anon';
  end if;
end
$$;

notify pgrst, 'reload schema';
