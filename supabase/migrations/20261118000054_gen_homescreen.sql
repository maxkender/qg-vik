-- Format « Écran d'accueil + widget » (Artura) et ses 10 accroches FR de départ.
insert into public.ads_formats (id, type, nom, description, sort_order, recette) values
  ('homescreen', 'video', 'Écran d''accueil + widget', 'Écran d''accueil d''iPhone qui défile jusqu''au widget de l''app ; le widget change de jour en jour.', 17,
   '{"duree_max":9,"son":"musique","plans":[{"style":"centered_text","fond":"oeuvre","duree":2.5,"anim":"zoom_lent","textes":{"texte":"accroche"}},{"style":"homescreen","fond":"oeuvre","duree":5,"anim":"aucune"},{"style":"image","fond":"capture","duree":1.5,"anim":"fondu","optionnel":true}]}'::jsonb)
on conflict (id) do update set recette = excluded.recette, nom = excluded.nom, description = excluded.description;

insert into public.gen_hooks (id, app_slug, langue, code, texte) values
  ('art-fr-h1', 'artura', 'fr', 'h1', 'POV : ton écran d''accueil t''apprend l''histoire de l''art'),
  ('art-fr-h2', 'artura', 'fr', 'h2', 'Mon fond d''écran me fait découvrir un chef-d''œuvre par jour'),
  ('art-fr-h3', 'artura', 'fr', 'h3', 'J''ai remplacé une appli de réseau social par un tableau par jour'),
  ('art-fr-h4', 'artura', 'fr', 'h4', 'Comment je suis devenue incollable en peinture, 2 minutes par jour'),
  ('art-fr-h5', 'artura', 'fr', 'h5', 'Le widget qui rend ton iPhone plus cultivé que toi'),
  ('art-fr-h6', 'artura', 'fr', 'h6', 'Chaque matin, un nouveau chef-d''œuvre sur mon écran'),
  ('art-fr-h7', 'artura', 'fr', 'h7', 'POV : tu reconnais enfin les tableaux au musée'),
  ('art-fr-h8', 'artura', 'fr', 'h8', 'L''app qui m''a fait aimer la peinture'),
  ('art-fr-h9', 'artura', 'fr', 'h9', 'Ce que je vois chaque fois que je déverrouille mon téléphone'),
  ('art-fr-h10', 'artura', 'fr', 'h10', 'Un tableau, son histoire, 2 minutes. Tous les jours.')
on conflict (id) do nothing;
