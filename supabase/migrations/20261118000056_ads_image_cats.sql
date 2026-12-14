-- Bibliothèque photo des pubs : catégories (pour les ads, pour les montages, ou les deux). Les photos sont des ads_assets
-- de type image, avec l'identifiant de la catégorie dans leurs tags.
create table if not exists public.ads_image_cats (
  id text primary key,
  nom text not null,
  usage text not null default 'les-deux' check (usage in ('ads','montage','les-deux')),
  sort_order int not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.ads_image_cats enable row level security;
create policy "membres : tout" on public.ads_image_cats for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_image_cats;
insert into public.ads_image_cats (id, nom, usage, sort_order) values ('tableau', 'Tableaux', 'montage', 0) on conflict (id) do nothing;
alter table public.ads_image_cats add column if not exists description text, add column if not exists recherches text[] not null default '{}';
