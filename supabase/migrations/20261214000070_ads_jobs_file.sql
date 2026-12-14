-- Rendus pris par le serveur de montage (Railway) : un travail attend « en file » qu'un serveur le prenne.
alter table public.ads_jobs drop constraint if exists ads_jobs_statut_check;
alter table public.ads_jobs add constraint ads_jobs_statut_check check (statut in ('file','lance','en_cours','fini','erreur'));
