alter table public.promo_codes add column url text check (url is null or url ~ '^https://');
comment on column public.promo_codes.url is 'Le lien d''utilisation fourni avec le code (codes d''offre Apple), s''il y en a un.';
