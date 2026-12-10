-- Prochaine version (changements à faire, venus des mails, avis, rejets et de la checklist), versions envoyées à Apple,
-- pages légales sur vikstudios.com, et fiche Google Play.
alter table public.dev_listings add column if not exists play_courte text, add column if not exists play_longue text;

create table public.dev_changes (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  titre text not null,
  detail text,
  source text not null check (source in ('avis','mail','rejet','checklist','manuel')),
  source_id text,
  nombre integer not null default 1,
  prioritaire boolean not null default false,
  dans_version boolean not null default false,
  statut text not null default 'a_faire' check (statut in ('a_faire','fait','refuse')),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (app_slug, source, source_id)
);
create table public.dev_releases (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  version text not null,
  build_id text,
  build_number text,
  notes jsonb not null default '{}',
  changes uuid[] not null default '{}',
  statut text not null default 'brouillon' check (statut in ('brouillon','envoye','erreur')),
  erreur text,
  envoye_le timestamptz,
  envoye_par text,
  created_at timestamptz not null default now(),
  unique (app_slug, version)
);
create table public.dev_web (
  app_slug text primary key,
  entry jsonb,
  pr_url text,
  statut text not null default 'brouillon' check (statut in ('brouillon','pr','erreur')),
  erreur text,
  updated_at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['dev_changes','dev_releases','dev_web'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
