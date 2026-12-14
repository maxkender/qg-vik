-- Formats inspirés de la veille GenK, et la catégorie de photos « Génies en noir et blanc ».
insert into public.ads_image_cats (id, nom, usage, sort_order, description, recherches) values
  ('genies-nb', 'Génies en noir et blanc', 'montage', 1, 'Portraits d''archives en noir et blanc de grands esprits (Einstein, Tesla, Curie, écrivains, philosophes), grain de pellicule, regard caméra ou pensif.',
   array['albert einstein black and white portrait', 'vintage black and white scientist portrait', 'black and white historical genius photo', 'old black and white philosopher writer portrait', 'black and white archive photo thinker'])
on conflict (id) do nothing;

insert into public.ads_formats (id, type, nom, description, sort_order, recette) values
  ('montage-nb', 'video', 'Photos noir et blanc qui défilent', 'Portraits noir et blanc (catégorie de photos) qui montent sur les temps forts de la musique, grain de pellicule, accroche par-dessus, puis l''app filmée.', 19,
   '{"duree_max":14,"son":"musique","plans":[{"style":"montage","fond":"tableau","duree":7.5,"anim":"aucune","textes":{"texte":"accroche"},"oeuvres":12,"look":"nb"},{"style":"demo","fond":"enregistrement","duree":5.5,"anim":"aucune","textes":{"texte":"cta"},"optionnel":true}]}'::jsonb),
  ('histoire', 'video', 'Histoire (texte long)', 'Une image en haut, une histoire en plusieurs paragraphes sur fond noir, mots clés en orange, puis l''app filmée.', 20,
   '{"duree_max":16,"son":"musique","plans":[{"style":"story","fond":"oeuvre","duree":10,"anim":"aucune","textes":{"texte":"histoire"}},{"style":"demo","fond":"enregistrement","duree":5,"anim":"aucune","textes":{"texte":"cta"},"optionnel":true}]}'::jsonb),
  ('tweet', 'video', 'Faux tweet + démo', 'Un post façon X (pseudo « Génie>>>Elon M ») avec la phrase choc et une œuvre, puis l''app filmée.', 21,
   '{"duree_max":12,"son":"musique","plans":[{"style":"tweet","fond":"oeuvre","duree":4,"anim":"aucune","textes":{"texte":"accroche","pseudo":"pseudo"}},{"style":"demo","fond":"enregistrement","duree":6,"anim":"aucune","textes":{"texte":"cta"},"optionnel":true}]}'::jsonb),
  ('reaction', 'video', 'Réaction UGC + démo', 'Une personne (vidéo ou photo de réaction) avec l''accroche en légende, puis l''app filmée.', 22,
   '{"duree_max":12,"son":"musique","plans":[{"style":"reaction","fond":"reaction","duree":3.5,"anim":"aucune","textes":{"texte":"accroche"}},{"style":"demo","fond":"enregistrement","duree":6.5,"anim":"aucune","textes":{"texte":"cta"},"optionnel":true}]}'::jsonb)
on conflict (id) do update set recette = excluded.recette, nom = excluded.nom, description = excluded.description;

insert into public.ads_image_cats (id, nom, usage, sort_order, description, recherches) values
  ('reaction', 'Réactions (UGC)', 'ads', 2, 'Une personne seule, façon UGC : regard levé ou pensif, ambiance ville néon la nuit, bibliothèque, café ; cadrage vertical, lumière de cinéma.',
   array['woman looking up neon city night aesthetic', 'cyberpunk city girl portrait vertical', 'student reading library aesthetic portrait', 'young man thinking cafe aesthetic portrait', 'girl looking at phone surprised aesthetic'])
on conflict (id) do nothing;
