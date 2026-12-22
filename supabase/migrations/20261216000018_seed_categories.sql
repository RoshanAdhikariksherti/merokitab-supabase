-- Seed the expanded book category list (24 categories).
-- Idempotent: safe to re-run. `public.categories.name` is UNIQUE, so we upsert.
-- Books store category/categories as free text (no CHECK constraint), so this table is the
-- canonical directory the app's Categories screen and Sell dropdown mirror.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  icon text not null default '',
  status text not null default 'active',
  listings_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.categories (name, description, icon, status)
values
  ('Fiction',      'Stories, novels, and classics',        'book-outline',           'active'),
  ('Science',      'Science and research books',           'flask-outline',          'active'),
  ('Education',    'Academic and entrance books',          'school-outline',         'active'),
  ('Technology',   'Programming and IT books',             'laptop-outline',         'active'),
  ('Literature',   'Poetry and literary works',            'reader-outline',         'active'),
  ('Children',     'Books for kids and teens',             'happy-outline',          'active'),
  ('History',      'History and biographies',              'time-outline',           'active'),
  ('Self-Help',    'Growth and motivation books',          'sparkles-outline',       'active'),
  ('Biography',    'Life stories and memoirs',             'person-outline',         'active'),
  ('Comics',       'Comics, manga, and graphic novels',    'albums-outline',         'active'),
  ('Religion',     'Spiritual and religious books',        'moon-outline',           'active'),
  ('Philosophy',   'Thinking, ethics, and ideas',          'bulb-outline',           'active'),
  ('Psychology',   'Mind and behaviour books',             'analytics-outline',      'active'),
  ('Business',     'Management and entrepreneurship',      'briefcase-outline',      'active'),
  ('Finance',      'Money, investing, and accounting',     'wallet-outline',         'active'),
  ('Health',       'Medical, fitness, and wellness',       'medkit-outline',         'active'),
  ('Travel',       'Guides and travel writing',            'airplane-outline',       'active'),
  ('Art',          'Art, design, and photography',         'color-palette-outline',  'active'),
  ('Language',     'Language learning and grammar',        'globe-outline',          'active'),
  ('Cooking',      'Recipes and cookbooks',                'restaurant-outline',     'active'),
  ('Sports',       'Sports and games books',               'barbell-outline',        'active'),
  ('Music',        'Music theory and artists',             'musical-notes-outline',  'active'),
  ('Law',          'Law, constitution, and exams',         'scale-outline',          'active'),
  ('Softcopy',     'PDF and digital books',                'cloud-download-outline', 'active')
on conflict (name) do update
  set description = excluded.description,
      icon        = excluded.icon,
      status      = excluded.status,
      updated_at  = now();
