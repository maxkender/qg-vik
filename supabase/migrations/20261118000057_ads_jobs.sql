-- Travaux lancés sur un Mac de GitHub (enregistrements de l'app). Le jeton à usage unique n'est gardé que haché.
create table if not exists public.ads_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  app_slug text,
  langues text[] not null default '{}',
  statut text not null default 'lance' check (statut in ('lance','en_cours','fini','erreur')),
  token_hash text not null,
  expires_at timestamptz not null default now() + interval '3 hours',
  resultat jsonb,
  erreur text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ads_jobs enable row level security;
create policy "membres : tout" on public.ads_jobs for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_jobs;
