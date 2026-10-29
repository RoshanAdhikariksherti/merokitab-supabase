-- Database functions, triggers and realtime wiring.
-- The helper functions are SECURITY DEFINER because the RLS policies in the next migration
-- need to ask "is this user a participant of this chat?" without recursing back through RLS
-- on chats (a policy on messages that selects from chats would otherwise deadlock itself).

-- ─────────────────────────────────────────────
-- Display code: MK-<year>-<5 digits>, replicated from server/routes/auth.ts:102 and :421
-- ─────────────────────────────────────────────
create or replace function public.mk_generate_display_user_id()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate text;
  year_part integer := extract(year from now())::integer;
  attempts integer := 0;
begin
  loop
    attempts := attempts + 1;
    candidate := 'MK-' || year_part || '-' ||
      lpad(floor(random() * 90000 + 10000)::integer::text, 5, '0');
    if not exists (select 1 from public.users where user_id = candidate) then
      return candidate;
    end if;
    if attempts > 100 then
      raise exception 'could not allocate a unique user_id';
    end if;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────
-- Profile row created alongside every auth.users row
-- ─────────────────────────────────────────────
create or replace function public.mk_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (
    id, user_id, email, name, password, auth_provider,
    email_verified, email_verified_at, role
  )
  values (
    new.id,
    public.mk_generate_display_user_id(),
    coalesce(nullif(new.email, ''), new.id || '@unverified.merokitab.invalid'),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Member'
    ),
    '',
    coalesce(nullif(new.raw_app_meta_data ->> 'provider', ''), 'email'),
    case when new.email_confirmed_at is not null then 1 else 0 end,
    new.email_confirmed_at,
    'user'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists mk_on_auth_user_created on auth.users;
create trigger mk_on_auth_user_created
  after insert on auth.users
  for each row execute function public.mk_handle_new_auth_user();

-- ─────────────────────────────────────────────
-- Authorization helpers
-- ─────────────────────────────────────────────
create or replace function public.mk_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid() and u.is_admin = 1
  );
$$;

create or replace function public.mk_is_chat_participant(p_chat_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.chats c
    where c.id = p_chat_id
      and (c.participant1_id = auth.uid() or c.participant2_id = auth.uid())
  );
$$;

-- The other person in a conversation, computed in the database so a client never has to
-- guess which participant column it is (server/routes/chats.ts did this in application code).
create or replace function public.mk_chat_peer(p_chat_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case
    when c.participant1_id = auth.uid() then c.participant2_id
    else c.participant1_id
  end
  from public.chats c
  where c.id = p_chat_id;
$$;

create or replace function public.mk_unread_count(p_chat_id uuid)
returns integer
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::integer
  from public.messages m
  where m.chat_id = p_chat_id
    and m.sender_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
    and m.is_read = 0
    and m.is_deleted = 0;
$$;

-- ─────────────────────────────────────────────
-- updated_at maintenance
-- ─────────────────────────────────────────────
create or replace function public.mk_touch_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'books', 'orders', 'social_accounts', 'coupons',
    'categories', 'pdf_reviews', 'pending_signups', 'user_preferences'
  ]
  loop
    execute format('drop trigger if exists mk_touch_updated_at on public.%I', t);
    execute format(
      'create trigger mk_touch_updated_at before update on public.%I
         for each row execute function public.mk_touch_updated_at()', t);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────
-- chats.last_message stays in step with the message rows (server/routes/chats.ts:201,304)
-- ─────────────────────────────────────────────
create or replace function public.mk_sync_chat_last_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chats
  set last_message = case when new.is_deleted = 1 then '' else new.content end,
      last_message_at = new.created_at
  where id = new.chat_id;
  return new;
end;
$$;

drop trigger if exists mk_on_message_inserted on public.messages;
create trigger mk_on_message_inserted
  after insert on public.messages
  for each row execute function public.mk_sync_chat_last_message();

-- ─────────────────────────────────────────────
-- Realtime: full row in UPDATE/DELETE payloads
-- ─────────────────────────────────────────────
alter table public.messages replica identity full;
alter table public.chats replica identity full;
alter table public.notifications replica identity full;
alter table public.books replica identity full;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach t in array array['messages', 'chats', 'notifications', 'books']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

grant execute on function public.mk_is_admin() to authenticated, anon;
grant execute on function public.mk_is_chat_participant(uuid) to authenticated;
grant execute on function public.mk_chat_peer(uuid) to authenticated;
grant execute on function public.mk_unread_count(uuid) to authenticated;
