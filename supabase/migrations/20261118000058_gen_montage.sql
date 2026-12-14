-- Format « Montage en rythme » (Artura) : les œuvres s'enchaînent sur la musique, puis la vraie app filmée lit un cours.
insert into public.ads_formats (id, type, nom, description, sort_order, recette) values
  ('montage', 'video', 'Montage en rythme + cours', 'Les œuvres défilent sur les temps forts de la musique, puis l''app filmée lit un cours dans un iPhone.', 18,
   '{"duree_max":14,"son":"musique","plans":[{"style":"montage","fond":"oeuvre","duree":7.5,"anim":"aucune","textes":{"texte":"accroche"},"oeuvres":10},{"style":"demo","fond":"enregistrement","duree":6,"anim":"aucune","textes":{"texte":"cta"},"optionnel":true}]}'::jsonb)
on conflict (id) do update set recette = excluded.recette, nom = excluded.nom, description = excluded.description;
