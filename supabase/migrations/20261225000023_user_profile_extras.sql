-- Persist extended profile fields (gender, education, interests, hobbies) on public.users
-- so Edit Profile is fully backed by Supabase rather than device-only AsyncStorage.
alter table public.users
  add column if not exists gender text not null default '',
  add column if not exists university text not null default '',
  add column if not exists custom_university text not null default '',
  add column if not exists school text not null default '',
  add column if not exists interests text[] not null default '{}'::text[],
  add column if not exists hobbies text not null default '';
