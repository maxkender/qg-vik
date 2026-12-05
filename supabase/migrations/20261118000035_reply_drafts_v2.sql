alter table public.reply_drafts
  add column if not exists traduction text,
  add column if not exists envoyer_le timestamptz,
  add column if not exists motif text check (motif in ('geste', 'remboursement')),
  add column if not exists version int not null default 1;
comment on column public.reply_drafts.envoyer_le is 'Remboursement : la réponse ne part pas avant J+14.';
