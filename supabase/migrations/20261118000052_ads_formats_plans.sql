-- Formats de pubs (statiques et vidéos), avec description et exemples pour l'IA.
create table public.ads_formats (
  id text primary key,
  type text not null check (type in ('statique','video')),
  nom text not null,
  description text,
  exemples text[] not null default '{}',
  sort_order int not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);
insert into public.ads_formats (id, type, nom, description, sort_order) values
  ('whatsapp', 'statique', 'Conversation WhatsApp', 'Capture d''une conversation WhatsApp (bulles vertes et blanches) qui raconte un problème et amène l''app.', 1),
  ('notes', 'statique', 'Notes iPhone', 'Capture de l''app Notes d''Apple (fond jaune ou blanc, liste, texte manuscrit) : une liste, une astuce, un avant/après.', 2),
  ('ugc-ia', 'video', 'UGC (IA) réaction → démo', 'Visage (souvent généré par IA) qui réagit face caméra, puis démonstration de l''app à l''écran.', 10),
  ('ugc-parle', 'video', 'UGC / influenceur qui parle', 'Une vraie personne parle face caméra et présente l''app, ton créateur de contenu.', 11),
  ('founder', 'video', 'Founder ad', 'Le fondateur parle face caméra : pourquoi il a créé l''app, son histoire.', 12),
  ('screen-texte', 'video', 'Enregistrement d''écran + texte', 'Enregistrement de l''écran d''accueil ou de l''app, avec du texte en surimpression, sans visage.', 13),
  ('broll-voix', 'video', 'B-roll + voix', 'Plans d''illustration (b-roll) avec une voix off qui raconte.', 14),
  ('broll-sans-voix', 'video', 'B-roll sans voix', 'Plans d''illustration avec texte à l''écran et musique, sans voix.', 15);

-- La bibliothèque de pubs : pubs importées des concurrents (statut « nouveau ») et créas ajoutées à la main.
alter table public.ads_veille drop constraint if exists ads_veille_statut_check;
alter table public.ads_veille add constraint ads_veille_statut_check check (statut in ('nouveau','a_recreer','inspiration','recree'));
alter table public.ads_veille
  add column if not exists logo text,
  add column if not exists format_id text,
  add column if not exists media text,
  add column if not exists langue text,
  add column if not exists source text not null default 'recherche';

alter table public.ads_assets add column if not exists formats text[] not null default '{}';

-- Plans de campagne : préparés dans le QG, lancés à la main dans le Gestionnaire de pubs.
create table public.ads_plans (
  id text primary key,
  app_slug text not null,
  nom text not null,
  objectif text not null default 'installs',
  phase text not null default 'test' check (phase in ('test','scale')),
  pays text[] not null default '{}',
  budget_jour numeric,
  formats text[] not null default '{}',
  creas text[] not null default '{}',
  etapes jsonb not null default '{}',
  notes text,
  statut text not null default 'brouillon' check (statut in ('brouillon','prete','lancee','terminee')),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['ads_formats','ads_plans'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
