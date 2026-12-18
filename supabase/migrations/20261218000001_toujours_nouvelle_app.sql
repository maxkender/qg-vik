-- « À toujours avoir » : les points demandés par Max pour chaque nouvelle app (18/12).
-- « Restaurer les achats » et « Politique de confidentialité » existent déjà.
insert into dev_check_items (titre, etape, auto_key, aide, sort_order, created_at)
select v.titre, 'toujours', null, v.aide, v.ord, now()
from (values
  ('Fiche confidentialité App Store et Data safety Google Play à jour', 'ce que l''app collecte, identique aux SDK branchés', -13),
  ('Balises Meta (SDK + Conversions API)', 'événements installation, essai, achat ; visibles dans le Gestionnaire d''événements', -12),
  ('Balises Apple Search Ads', 'attribution AdServices branchée dans RevenueCat', -11),
  ('Achats reliés : iOS, Android et web (Stripe, tunnel web)', 'même compte, même accès partout via RevenueCat', -10),
  ('Cross-promotion des autres apps Vik Studios', null, -9),
  ('Lien join.vikstudios.com', null, -8),
  ('Traductions de l''app et de la fiche store', 'toutes les langues visées, captures comprises', -7),
  ('Réinitialisation du mot de passe', 'si connexion par e-mail : lien de reset qui marche', -6)
) as v(titre, aide, ord)
where not exists (select 1 from dev_check_items d where d.etape = 'toujours' and d.titre = v.titre);
