-- Veille créa : pubs trouvées dans la bibliothèque Meta et gardées par l'équipe.
create table public.ads_veille (
  id text primary key,
  page_id text, page_name text,
  texte text, titre text,
  debut date, fin date, jours int, active boolean,
  plateformes text[], langues text[], portee bigint, variantes int,
  fichier text, video_url text,
  statut text not null default 'a_recreer' check (statut in ('a_recreer','inspiration','recree')),
  app_slug text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ads_veille enable row level security;
create policy "membres : tout" on public.ads_veille for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_veille;
