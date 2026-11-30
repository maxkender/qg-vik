-- Calendrier : durée d'un événement. Productivité : créneaux de 30 minutes et leurs catégories.
alter table public.items add column duration_min integer check (duration_min is null or (duration_min between 15 and 1440));

create table public.time_slots (
  who text not null check (who in ('max', 'adrien')),
  date date not null,
  slot text not null check (slot ~ '^[0-2][0-9]:(00|30)$'),
  plan text,
  done text,
  category text,
  updated_at timestamptz not null default now(),
  primary key (who, date, slot)
);
create table public.time_categories (
  name text primary key,
  color text not null default '#8b8f98',
  sort_order double precision not null default 0
);
insert into public.time_categories (name, color, sort_order) values
  ('Deep work', '#2f6fed', 1), ('Réunion', '#e8590c', 2), ('Recrutement', '#12925a', 3), ('Contenu', '#b7791f', 4),
  ('Produit', '#7c5cff', 5), ('Admin', '#6b7280', 6), ('Support', '#d6336c', 7), ('Pause', '#9ca3af', 8), ('Perso', '#0ea5a4', 9);

do $$
declare t text;
begin
  foreach t in array array['time_slots', 'time_categories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "membres : tout" on public.%I for all to authenticated using ((select private.is_member())) with check ((select private.is_member()))', t);
  end loop;
end $$;
alter publication supabase_realtime add table public.time_slots, public.time_categories;
