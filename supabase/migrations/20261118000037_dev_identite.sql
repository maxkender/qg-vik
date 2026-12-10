-- Identité visuelle des apps : brief, palette, noms, slogans, et icônes générées.
create table public.dev_brand (
  app_slug text primary key,
  brief text,
  style text,
  couleur text,
  palette jsonb not null default '[]',
  noms jsonb not null default '[]',
  slogans jsonb not null default '[]',
  ton text,
  updated_at timestamptz not null default now()
);
create table public.dev_icons (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  path text not null,
  url text not null,
  prompt text,
  parent_id uuid references public.dev_icons (id) on delete set null,
  chosen boolean not null default false,
  created_by text,
  created_at timestamptz not null default now()
);
create index dev_icons_app_idx on public.dev_icons (app_slug, created_at desc);
create index dev_icons_parent_idx on public.dev_icons (parent_id);
do $$ declare t text; begin
  foreach t in array array['dev_brand','dev_icons'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
-- Icônes : bucket public en lecture (des images de marque, rien de secret), écriture par le serveur.
insert into storage.buckets (id, name, public, file_size_limit) values ('identite', 'identite', true, 10485760) on conflict (id) do nothing;

-- Bovary dans les apps, et les apps archivées de la page Développement.
insert into public.apps (slug, name, active, phase, sort_order, owner) values ('bovary', 'Bovary', true, 'preparation', 8, 'both') on conflict (slug) do nothing;
alter table public.dev_app_settings add column if not exists archived boolean not null default false;
insert into public.dev_app_settings (app_slug, archived) values ('micabo', true), ('unswap', true) on conflict (app_slug) do update set archived = true;
