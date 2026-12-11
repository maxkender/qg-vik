-- Fiches lues depuis App Store Connect et Google Play, modifiables dans le QG et renvoyées sur clic.
alter table dev_listings add column if not exists play_titre text, add column if not exists importe_le timestamptz, add column if not exists envoye_asc_le timestamptz, add column if not exists envoye_play_le timestamptz;
