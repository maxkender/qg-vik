-- Les candidatures et messages reçus sur vikstudios.com. Le site ne peut qu'en déposer (site_send) ; seuls les membres les lisent.
create table public.site_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('career', 'work')),
  locale text not null default 'en' check (locale in ('en', 'fr')),
  subject text not null default '',
  name text not null,
  email text not null,
  link text,
  message text not null,
  status text not null default 'new' check (status in ('new', 'contact', 'yes', 'no')),
  note text,
  read_at timestamptz
);
create index site_messages_created_at on public.site_messages (created_at desc);
alter table public.site_messages enable row level security;
revoke all on public.site_messages from anon, authenticated;
grant select, delete on public.site_messages to authenticated;
grant update (status, note, read_at) on public.site_messages to authenticated;
create policy "membres : tout" on public.site_messages
  for all to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));
alter publication supabase_realtime add table public.site_messages;

create function public.site_send(p_kind text, p_locale text, p_subject text, p_name text, p_email text, p_link text, p_message text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind not in ('career', 'work')
     or char_length(trim(coalesce(p_name, ''))) not between 1 and 120
     or char_length(coalesce(p_email, '')) > 200 or coalesce(p_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
     or char_length(coalesce(p_subject, '')) > 80
     or char_length(coalesce(p_link, '')) > 500
     or char_length(trim(coalesce(p_message, ''))) not between 1 and 5000 then
    return false;
  end if;
  -- Garde-fou contre les robots : le site propose alors d'écrire par e-mail.
  if (select count(*) from public.site_messages where created_at > now() - interval '1 hour') >= 200 then
    return false;
  end if;
  insert into public.site_messages (kind, locale, subject, name, email, link, message)
  values (p_kind, case when p_locale = 'fr' then 'fr' else 'en' end, trim(coalesce(p_subject, '')), trim(p_name), trim(p_email), nullif(trim(coalesce(p_link, '')), ''), trim(p_message));
  return true;
end;
$$;
revoke all on function public.site_send(text, text, text, text, text, text, text) from public;
grant execute on function public.site_send(text, text, text, text, text, text, text) to anon;
