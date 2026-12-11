alter table public.ads_creas add column if not exists langue text, add column if not exists parent_id uuid references public.ads_creas(id) on delete set null, add column if not exists style text;
