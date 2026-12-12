-- Pubs : où en est la mesure de chaque app, et la bibliothèque d'assets (images, vidéos, sons).
create table public.ads_setup (
  app_slug text not null,
  cle text not null,
  ok boolean not null default false,
  note text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (app_slug, cle)
);
create table public.ads_assets (
  id uuid primary key default gen_random_uuid(),
  app_slug text,
  type text not null check (type in ('image','video','son')),
  nom text not null,
  fichier text not null,
  taille bigint,
  tags text[] not null default '{}',
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.ads_setup enable row level security;
alter table public.ads_assets enable row level security;
create policy "membres : tout" on public.ads_setup for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
create policy "membres : tout" on public.ads_assets for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_setup;
alter publication supabase_realtime add table public.ads_assets;
update storage.buckets set file_size_limit = null where id = 'creas';
