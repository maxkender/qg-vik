-- Concurrents : pubs Facebook (Meta Ad Library) et fiche Appllama (revenus estimés, offres, parcours).
alter table public.competitors
  add column if not exists ads jsonb,
  add column if not exists ads_at timestamptz,
  add column if not exists appllama jsonb,
  add column if not exists appllama_at timestamptz;
