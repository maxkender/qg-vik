-- Vidéos Veo en cours de génération (une à trois minutes chacune) : la page Photos les suit jusqu'à ce qu'elles soient prêtes.
create table public.ads_video_ops (
  name text primary key,
  categorie text not null,
  prompt text not null default '',
  app_slug text,
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.ads_video_ops enable row level security;
create policy "membres : tout" on public.ads_video_ops for all using ((select private.is_member())) with check ((select private.is_member()));
