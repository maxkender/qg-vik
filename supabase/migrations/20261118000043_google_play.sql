-- Google Play : suivi de la publication en production d'une version (sur clic d'un membre).
alter table dev_releases add column if not exists play_statut text check (play_statut in ('envoye', 'erreur')),
  add column if not exists play_erreur text, add column if not exists play_le timestamptz,
  add column if not exists play_par text, add column if not exists play_code text;
