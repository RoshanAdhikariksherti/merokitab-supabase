-- Re-assert realtime publication membership + replica identity for the realtime-backed
-- tables. Supabase project pause/restore can leave the supabase_realtime publication
-- without these tables, silently degrading chat/notifications/books to poll-only.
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
