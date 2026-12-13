-- Générateur de créas : recettes des formats, sources des assets, accroches et créas générées.
alter table public.ads_formats add column if not exists recette jsonb;
alter table public.ads_assets add column if not exists source text, add column if not exists licence text, add column if not exists meta jsonb;
create unique index if not exists ads_assets_source_uniq on public.ads_assets (source) where source is not null;
create table public.gen_hooks (id text primary key, app_slug text not null, langue text not null, code text not null, texte text not null, actif boolean not null default true, created_by text, created_at timestamptz not null default now(), unique (app_slug, code));
create table public.gen_creas (
  id text primary key, app_slug text not null, format_id text not null, nom text not null, langue text not null,
  hook_id text, hook_texte text, mot text, mot_def text, tableaux text[] not null default '{}', musique text, props jsonb not null default '{}',
  statut text not null default 'en_attente' check (statut in ('en_attente','rendu','gardee','jetee','erreur')),
  fichier text, apercu text, asset_id text, erreur text, lot text, created_by text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index gen_creas_mot_uniq on public.gen_creas (app_slug, langue, mot) where mot is not null and statut <> 'jetee';
create unique index gen_creas_nom_uniq on public.gen_creas (nom);
-- RLS « membres : tout » et temps réel sur gen_hooks et gen_creas ; 10 accroches FR de départ pour Bovary ;
-- format « lockscreen » (POV écran de verrouillage) avec sa recette. Voir la migration appliquée « gen_creas ».
