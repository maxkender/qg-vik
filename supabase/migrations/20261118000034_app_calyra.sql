insert into public.apps (slug, name, sort_order, phase, active, asc_app_id) values ('calyra', 'Calyra', 7, 'preparation', true, '6748324995') on conflict (slug) do nothing;
