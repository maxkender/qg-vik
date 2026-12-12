-- Concurrents suivis dans la bibliothèque de pubs : une page Facebook par concurrent, par app.
create table public.ads_concurrents (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null,
  nom text not null,
  page_id text not null,
  created_by text,
  created_at timestamptz not null default now(),
  unique (app_slug, page_id)
);
alter table public.ads_concurrents enable row level security;
create policy "membres : tout" on public.ads_concurrents for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.ads_concurrents;
