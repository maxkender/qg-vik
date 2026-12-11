-- Meta Ads : comptes par app, chiffres par pub et par jour (lecture seule), créas, journal des tests.
create table public.ads_accounts (
  app_slug text primary key,
  account_id text not null,
  devise text not null default 'EUR',
  actif boolean not null default true,
  roas_cible numeric not null default 1.3,
  updated_at timestamptz not null default now()
);
create table public.ads_ads (
  id text primary key,
  app_slug text not null,
  account_id text not null,
  nom text not null,
  campagne_id text, campagne text,
  adset_id text, adset text,
  statut text,
  creative_id text,
  miniature text,
  titre text, texte text,
  updated_at timestamptz not null default now()
);
create table public.ads_daily (
  date date not null,
  ad_id text not null,
  app_slug text not null,
  spend numeric not null default 0,
  impressions integer not null default 0,
  clicks integer not null default 0,
  installs integer not null default 0,
  essais integer not null default 0,
  achats integer not null default 0,
  revenus numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (date, ad_id)
);
create index ads_daily_app_date on public.ads_daily (app_slug, date);
create table public.ads_creas (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  titre text not null,
  fichier text,
  type text not null default 'image' check (type in ('image','video')),
  accroche text, angle text, format text,
  statut text not null default 'idee' check (statut in ('idee','prete','en_ligne','coupee')),
  ad_id text,
  notes text,
  sort_order double precision not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ads_tests (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  date date not null default current_date,
  hypothese text not null,
  resultat text,
  decision text check (decision in ('garder','couper','doubler')),
  created_by text,
  created_at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['ads_accounts','ads_ads','ads_daily','ads_creas','ads_tests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
insert into public.ads_accounts (app_slug, account_id, devise, actif) values
  ('bovary','1206008241850138','EUR',true), ('artura','1213570414481092','EUR',true),
  ('sophia','1369526108446948','EUR',false), ('nutria','1914926779065680','USD',false);
insert into storage.buckets (id, name, public) values ('creas','creas',false) on conflict do nothing;
create policy "qg creas : lire" on storage.objects for select to authenticated
  using (bucket_id = 'creas' and (select private.is_member()));
create policy "qg creas : ajouter" on storage.objects for insert to authenticated
  with check (bucket_id = 'creas' and (select private.is_member()));
create policy "qg creas : supprimer" on storage.objects for delete to authenticated
  using (bucket_id = 'creas' and (select private.is_member()));
