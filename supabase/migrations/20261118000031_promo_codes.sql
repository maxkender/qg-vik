-- Codes promo App Store et Google Play à offrir en réponse à un mail du support.
create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  app_slug text not null references public.apps (slug) on update cascade on delete cascade,
  store text not null check (store in ('app_store', 'play')),
  code text not null,
  offre text,
  used_at timestamptz,
  used_by text,
  feedback_id text,
  created_at timestamptz not null default now(),
  unique (store, code)
);
create index promo_codes_stock_idx on public.promo_codes (app_slug, store) where used_at is null;
alter table public.promo_codes enable row level security;
revoke all on public.promo_codes from anon;
grant select, insert, update, delete on public.promo_codes to authenticated;
create policy "membres : tout" on public.promo_codes for all to authenticated using ((select private.is_member())) with check ((select private.is_member()));
