-- Projet d'une nouvelle app (idée → spec générée) et concurrents analysés par l'agent.
create table public.dev_projects (
  app_slug text primary key,
  idee text not null,
  fonctionnalites text[] not null default '{}',
  cible text,
  pays text[] not null default '{}',
  stack text not null default 'expo',
  monetisation jsonb not null default '{}',
  locales text[] not null default '{}',
  spec jsonb,
  statut text not null default 'brouillon' check (statut in ('brouillon','generation','pret','erreur')),
  erreur text,
  generated_at timestamptz,
  created_by text,
  updated_at timestamptz not null default now()
);
create table public.competitors (
  id uuid primary key default gen_random_uuid(),
  app_slug text,
  name text not null,
  store_id text,
  store_url text,
  icon_url text,
  store jsonb,
  marketing jsonb,
  sources jsonb not null default '[]',
  statut text not null default 'a_analyser' check (statut in ('a_analyser','analyse','pret','erreur')),
  erreur text,
  analysed_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  unique (app_slug, store_id)
);
do $$ declare t text; begin
  foreach t in array array['dev_projects','competitors'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
