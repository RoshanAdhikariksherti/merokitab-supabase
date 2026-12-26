-- =============================================================================
-- DRAFT — wallet POINTS ledger: move device-local points to Supabase (Postgres).
-- Status: DRAFT ONLY. Not applied. Do not `supabase db push` until reviewed.
--
-- Context: lib/wallet-points.ts today keeps the reward/donation points balance in
-- AsyncStorage (device-local). The money wallet (users.wallet_balance / wallet_pending
-- + public.transactions) is already server-owned; this migration gives the SEPARATE
-- points ledger the same treatment so balances survive reinstall / follow the account
-- across devices. Mirrors the existing transactions + mk_withdraw_wallet conventions:
-- append-only ledger, security-definer RPCs, auth.uid() guard, predicate-as-lock debit.
--
-- Idempotent: safe to re-run.
-- =============================================================================

-- ─────────────────────────────────────────────
-- 1. Aggregate row per user (fast balance reads)
-- ─────────────────────────────────────────────
create table if not exists public.user_points (
  user_id             uuid primary key references public.users (id) on delete cascade,
  available_points    integer not null default 0,
  total_earned_points integer not null default 0,
  total_donated_points integer not null default 0,
  updated_at          timestamptz not null default now(),
  constraint user_points_available_nonneg check (available_points >= 0),
  constraint user_points_earned_nonneg    check (total_earned_points >= 0),
  constraint user_points_donated_nonneg   check (total_donated_points >= 0)
);

-- ─────────────────────────────────────────────
-- 2. Append-only ledger (audit + history rendering)
-- ─────────────────────────────────────────────
create table if not exists public.points_ledger (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users (id) on delete cascade,
  kind         text not null,
  points       integer not null,
  source       text not null default '',
  recipient    text not null default '',
  note         text not null default '',
  external_ref text not null default '',
  created_at   timestamptz not null default now(),
  constraint points_ledger_kind_enum   check (kind in ('earn', 'donate')),
  constraint points_ledger_points_pos  check (points > 0)
);

create index if not exists idx_points_ledger_user_time
  on public.points_ledger (user_id, created_at desc);

-- Idempotency key for server-verified rewards (e.g. AdMob SSV transaction_id).
create unique index if not exists idx_points_ledger_user_external_ref
  on public.points_ledger (user_id, external_ref)
  where external_ref <> '';

-- ─────────────────────────────────────────────
-- 3. RLS — clients read their own ledger/balance, never write directly.
--    All mutations go through the security-definer RPCs below (which bypass RLS).
-- ─────────────────────────────────────────────
alter table public.user_points  enable row level security;
alter table public.points_ledger enable row level security;

drop policy if exists "user_points_own_select" on public.user_points;
create policy "user_points_own_select" on public.user_points
  for select to authenticated
  using (user_id = auth.uid() or public.mk_is_admin());

-- No insert/update/delete policies: a client that could write here could mint points.

drop policy if exists "points_ledger_own_select" on public.points_ledger;
create policy "points_ledger_own_select" on public.points_ledger
  for select to authenticated
  using (user_id = auth.uid() or public.mk_is_admin());

-- ─────────────────────────────────────────────
-- 4. Ensure a user_points row exists (called by every writer).
-- ─────────────────────────────────────────────
create or replace function public.mk_ensure_user_points_row(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.user_points (user_id)
  values (p_uid)
  on conflict (user_id) do nothing;
end;
$$;

-- ─────────────────────────────────────────────
-- 5. Snapshot (replaces getWalletData). Returns the same shape the client already maps:
--    { totalEarningPoints, availablePoints, totalDonatedPoints, earningHistory[], donationHistory[] }
-- ─────────────────────────────────────────────
create or replace function public.mk_points_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_agg public.user_points;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  perform public.mk_ensure_user_points_row(v_uid);
  select * into v_agg from public.user_points where user_id = v_uid;

  return jsonb_build_object(
    'totalEarningPoints', v_agg.total_earned_points,
    'availablePoints',    v_agg.available_points,
    'totalDonatedPoints', v_agg.total_donated_points,
    'earningHistory', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id::text,
               'createdAt', to_char(x.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
               'points', x.points,
               'source', x.source,
               'note', nullif(x.note, '')
             ) order by x.seq)
      from (
        select l.*, row_number() over (order by l.created_at desc) as seq
        from public.points_ledger l
        where l.user_id = v_uid and l.kind = 'earn'
      ) x
      where x.seq <= 300
    ), '[]'::jsonb),
    'donationHistory', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id::text,
               'createdAt', to_char(x.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
               'pointsUsed', x.points,
               'recipient', x.recipient,
               'note', nullif(x.note, '')
             ) order by x.seq)
      from (
        select l.*, row_number() over (order by l.created_at desc) as seq
        from public.points_ledger l
        where l.user_id = v_uid and l.kind = 'donate'
      ) x
      where x.seq <= 300
    ), '[]'::jsonb)
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 6. Award points — SERVICE-ROLE ONLY (called by AdMob SSV / verified reward Edge Function).
--    Never grant EXECUTE to authenticated/anon: otherwise any client could mint unlimited points.
--    Enforces per-award cap (<= 500), daily earn cap (<= 2000/UTC day), and external_ref idempotency.
-- ─────────────────────────────────────────────
create or replace function public.mk_award_points(
  p_user_id      uuid,
  p_points       integer,
  p_source       text default 'Rewarded Ad',
  p_note         text default '',
  p_external_ref text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_points integer;
  v_ref text := btrim(coalesce(p_external_ref, ''));
  v_daily_earned integer := 0;
  v_entry public.points_ledger;
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user <> 'postgres' then
    raise exception 'Forbidden: service role required' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'p_user_id is required' using errcode = '22023';
  end if;

  v_points := floor(coalesce(p_points, 0))::integer;
  if v_points <= 0 then
    return null; -- match client: no-op for non-positive awards
  end if;
  if v_points > 500 then
    raise exception 'Single reward exceeds maximum allowed points (500).' using errcode = '22023';
  end if;

  perform public.mk_ensure_user_points_row(p_user_id);

  -- Serialize concurrent awards for this user on the aggregate row.
  perform 1 from public.user_points where user_id = p_user_id for update;

  -- Idempotency: if this external_ref was already credited, return the existing ledger row.
  if v_ref <> '' then
    select * into v_entry
    from public.points_ledger
    where user_id = p_user_id and external_ref = v_ref
    limit 1;
    if found then
      return jsonb_build_object(
        'id', v_entry.id::text,
        'createdAt', to_char(v_entry.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'points', v_entry.points,
        'source', v_entry.source,
        'note', nullif(v_entry.note, ''),
        'alreadyAwarded', true
      );
    end if;
  end if;

  select coalesce(sum(points), 0)::integer into v_daily_earned
  from public.points_ledger
  where user_id = p_user_id
    and kind = 'earn'
    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';

  if v_daily_earned + v_points > 2000 then
    raise exception 'Daily points earning limit reached.' using errcode = 'P0001';
  end if;

  insert into public.points_ledger (user_id, kind, points, source, note, external_ref)
  values (p_user_id, 'earn', v_points, btrim(coalesce(p_source, 'Rewarded Ad')), btrim(coalesce(p_note, '')), v_ref)
  returning * into v_entry;

  update public.user_points
  set available_points     = available_points + v_points,
      total_earned_points  = total_earned_points + v_points,
      updated_at           = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'id', v_entry.id::text,
    'createdAt', to_char(v_entry.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'points', v_entry.points,
    'source', v_entry.source,
    'note', nullif(v_entry.note, ''),
    'alreadyAwarded', false
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 7. Donate points (replaces donatePoints). The available >= p predicate is the lock:
--    two concurrent donations cannot both debit (mirrors mk_withdraw_wallet).
-- ─────────────────────────────────────────────
create or replace function public.mk_donate_points(
  p_points    integer,
  p_recipient text default 'Book Support Fund',
  p_note      text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_points integer;
  v_after public.user_points;
  v_entry public.points_ledger;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_points := floor(coalesce(p_points, 0))::integer;
  if v_points <= 0 then
    raise exception 'Enter valid points to donate.';
  end if;

  perform public.mk_ensure_user_points_row(v_uid);

  update public.user_points
  set available_points     = available_points - v_points,
      total_donated_points = total_donated_points + v_points,
      updated_at           = now()
  where user_id = v_uid and available_points >= v_points
  returning * into v_after;

  if v_after is null then
    raise exception 'Not enough points.';
  end if;

  insert into public.points_ledger (user_id, kind, points, recipient, note)
  values (v_uid, 'donate', v_points, btrim(coalesce(p_recipient, 'Book Support Fund')), btrim(coalesce(p_note, '')))
  returning * into v_entry;

  return jsonb_build_object(
    'id', v_entry.id::text,
    'createdAt', to_char(v_entry.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'pointsUsed', v_entry.points,
    'recipient', v_entry.recipient,
    'note', nullif(v_entry.note, '')
  );
end;
$$;

-- ─────────────────────────────────────────────
-- 8. Grants — explicit least-privilege (closing default PUBLIC execute grants).
--    Clients can read snapshots and donate their own balance; ONLY service_role can award points.
-- ─────────────────────────────────────────────
revoke execute on function public.mk_ensure_user_points_row(uuid) from public, anon, authenticated;
revoke execute on function public.mk_points_snapshot() from public, anon;
revoke execute on function public.mk_donate_points(integer, text, text) from public, anon;
revoke execute on function public.mk_award_points(uuid, integer, text, text, text) from public, anon, authenticated;

grant execute on function public.mk_points_snapshot() to authenticated;
grant execute on function public.mk_donate_points(integer, text, text) to authenticated;
grant execute on function public.mk_award_points(uuid, integer, text, text, text) to service_role;

-- =============================================================================
-- END DRAFT. Rollout order is in the accompanying plan (docs / chat). Do not push
-- until: (a) reviewed, (b) the client switch-over ships in the same release, and
-- (c) the SHOW_REWARDS_UI gate is intentionally flipped AFTER this is live.
-- =============================================================================
