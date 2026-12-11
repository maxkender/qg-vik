-- « À toujours avoir » : les standards Vik que chaque app doit avoir, modifiables dans le QG.
alter table dev_check_items drop constraint dev_check_items_etape_check;
alter table dev_check_items add constraint dev_check_items_etape_check check (etape in ('toujours', 'avant', 'lancement', 'apres'));
insert into dev_check_items (titre, etape, auto_key, aide, sort_order, created_at) values
  ('CGU accessibles dans l''app et sur le paywall', 'toujours', null, 'vikstudios.com/<app>/terms', -20, now()),
  ('Politique de confidentialité accessible dans l''app', 'toujours', null, 'vikstudios.com/<app>', -19, now()),
  ('CGV / conditions d''abonnement sur le paywall', 'toujours', null, 'prix, durée, renouvellement automatique, comment résilier', -18, now()),
  ('Demande de note dans l''onboarding', 'toujours', null, 'requestReview après un moment positif de l''OB', -17, now()),
  ('Demande de note in-app', 'toujours', null, 'après une action réussie, pas plus de 3 fois par an', -16, now()),
  ('Bouton « Restaurer les achats »', 'toujours', null, null, -15, now()),
  ('Contact support dans les réglages', 'toujours', null, 'mail support', -14, now());
