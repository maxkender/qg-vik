-- Radar des pubs concurrentes : toutes les 4 h, la couverture en Europe de chaque créa active des concurrents suivis
-- (Meta Ad Library, eu_total_reach). Une hausse soudaine = un format qui gagne, à recréer.
-- Une ligne par créa (une même créa est déclinée en plusieurs pubs Meta : on additionne leur couverture).
create table public.ads_radar (
  cle text primary key,                      -- page_id + texte normalisé (ou id de pub)
  page_id text not null,
  page_name text,
  app_slugs text[] not null default '{}',    -- nos apps qui suivent ce concurrent
  ad_id text not null,                       -- la pub Meta la plus ancienne de la créa
  ids text[] not null default '{}',          -- toutes ses pubs Meta
  texte text,
  titre text,
  debut date,
  active boolean not null default true,
  variantes integer not null default 1,
  portee bigint,                             -- couverture UE au dernier relevé
  gain_4h bigint,
  gain_24h bigint,
  rythme numeric,                            -- gain sur 24 h ÷ gain moyen par jour depuis le début
  score numeric not null default 0,
  decolle_at timestamptz,                    -- dernière fois qu'elle a décollé
  statut text not null default 'suivi' check (statut in ('suivi', 'decolle', 'vu', 'ignore', 'recree')),
  veille_id text,                            -- la pub copiée dans la bibliothèque (visuel, format)
  vu_at timestamptz,
  first_seen timestamptz not null default now(),
  releve_at timestamptz not null default now()
);
create index ads_radar_score on public.ads_radar (score desc);
create index ads_radar_page on public.ads_radar (page_id);

create table public.ads_radar_releves (
  cle text not null references public.ads_radar (cle) on delete cascade,
  at timestamptz not null,
  portee bigint,
  variantes integer,
  primary key (cle, at)
);
create index ads_radar_releves_at on public.ads_radar_releves (at desc);

-- Un relevé = un passage du radar (pour l'écran : dernier passage, erreurs).
create table public.ads_radar_runs (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  par text not null default 'cron',
  pages integer not null default 0,
  creas integer not null default 0,
  decollages integer not null default 0,
  erreur text
);

alter table public.ads_radar enable row level security;
alter table public.ads_radar_releves enable row level security;
alter table public.ads_radar_runs enable row level security;
revoke all on public.ads_radar, public.ads_radar_releves, public.ads_radar_runs from anon, authenticated;
grant select on public.ads_radar, public.ads_radar_releves, public.ads_radar_runs to authenticated;
grant update (statut, vu_at) on public.ads_radar to authenticated;
create policy "membres : tout" on public.ads_radar for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
create policy "membres : tout" on public.ads_radar_releves for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
create policy "membres : tout" on public.ads_radar_runs for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_radar;
alter publication supabase_realtime add table public.ads_radar_runs;
