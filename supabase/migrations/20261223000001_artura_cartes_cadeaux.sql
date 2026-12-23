-- Artura : cartes cadeaux (depuis le 23 décembre 2026). L'agent Support ne répond plus que c'est impossible d'offrir Artura.
insert into public.app_faq (app_slug, question, reponse, langue, sort_order)
select 'artura', q, r, 'fr', s
from (values
  ('Puis-je offrir Artura (abonnement cadeau, code cadeau, offrir à quelqu''un sur un autre téléphone) ?',
   'Oui. Achetez la carte cadeau sur artura-app.com/gift : un paiement unique pour un an d''Artura Pro, sans abonnement ni renouvellement. Le prix est celui de l''abonnement annuel dans votre pays (29,99 € en zone euro, 29,99 $ aux États-Unis, 24,99 £ au Royaume-Uni, 99,90 R$ au Brésil…). Paiement par carte, Apple Pay, Google Pay ou Link. Dans l''app, Profil → « Offrir Artura » ouvre la même page.', 10),
  ('Comment envoyer la carte cadeau Artura ?',
   'Juste après le paiement, vous recevez un code ARTU-XXXXX-XXXXX. Vous pouvez ajouter votre prénom et un petit mot, puis l''envoyer avec « Send the gift » ou l''imprimer. Le code n''est pas envoyé par email : il reste sur artura-app.com/gift, dans le navigateur qui a servi à l''achat, sous « Your gift codes ».', 11),
  ('Comment utiliser une carte cadeau Artura ?',
   'Ouvrez le lien reçu, ou allez sur artura-app.com/redeem et tapez le code. Créez votre compte (Apple, Google ou email) : vous avez 1 an d''Artura Pro à partir de ce jour. Connectez-vous ensuite dans l''app avec le même compte. Ça marche sur iPhone, Android et web, quel que soit le téléphone de la personne qui a offert. Si vous avez déjà Pro grâce à un autre cadeau, l''année s''ajoute.', 12),
  ('Mon code cadeau Artura dit « déjà utilisé »',
   'Chaque code ne marche qu''une fois, sur un seul compte. S''il a déjà servi, il est rattaché au compte qui l''a utilisé : connectez-vous avec ce compte-là.', 13),
  ('J''ai utilisé un code cadeau Artura mais je n''ai pas Pro dans l''app',
   'Vérifiez que vous êtes connecté dans l''app avec le même compte que sur artura-app.com/redeem (Profil → Compte). Si c''est un autre compte, déconnectez-vous et reconnectez-vous avec le bon.', 14),
  ('J''ai perdu mon code cadeau Artura',
   'Envoyez-nous le reçu de paiement en réponse à ce mail : nous retrouvons le code et vous le renvoyons.', 15)
) as v(q, r, s)
where not exists (select 1 from public.app_faq f where f.app_slug = 'artura' and f.question = v.q);
