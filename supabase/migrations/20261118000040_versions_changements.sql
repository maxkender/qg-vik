-- Chaque changement appartient à une version de l'app (null = simple proposition).
alter table public.dev_changes add column if not exists version text;
create index if not exists dev_changes_version_idx on public.dev_changes (app_slug, version);
