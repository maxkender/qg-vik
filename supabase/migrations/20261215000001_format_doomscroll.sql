-- Format façon Kiku : un plan filmé « IRL » de quelqu'un qui scrolle, puis l'app filmée dans la main.
insert into ads_formats (id, type, nom, description, sort_order, recette) values (
  'doomscroll', 'video', 'Doomscroll IRL + démo',
  'Quelqu''un scrolle son téléphone dans la vraie vie, l''accroche en légende, puis l''app filmée.',
  23,
  '{"son":"musique","duree_max":12,"plans":[{"anim":"aucune","fond":"reaction","tag":"doomscroll","duree":3,"style":"reaction","textes":{"texte":"accroche"}},{"anim":"aucune","fond":"enregistrement","duree":7,"style":"demo","textes":{"texte":"cta"}}]}'
) on conflict (id) do update set recette = excluded.recette, nom = excluded.nom, description = excluded.description;
