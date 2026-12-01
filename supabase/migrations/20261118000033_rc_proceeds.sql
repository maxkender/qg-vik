-- Proceeds : ce que les stores reversent réellement (après remboursements, taxes et commission), par jour et par pays.
alter table public.rc_daily add column proceeds numeric(14, 2);
alter table public.rc_country_weekly add column proceeds numeric(14, 2);
