// Types partagés client / serveur pour les concurrents (le calcul est dans competitors.ts, côté serveur).
export type StoreInfo = {
  id: string; nom: string; editeur: string; url: string; icone: string | null; note: number | null; avis: number; pays: { pays: string; avis: number; note: number | null }[];
  prix: string | null; categorie: string | null; version: string | null; sortie: string | null; maj: string | null; nouveautes: string | null; description: string | null;
  captures: string[]; langues: number | null; bundle: string | null; avis_recents?: { nombre: number; note: number } | null;
};
export type MarketingInfo = {
  resume: string; positionnement?: string | null;
  monetisation?: { modele?: string | null; essai?: string | null; offres: { nom: string; prix: string }[]; paywall?: string | null } | null;
  revenus?: { mensuel_usd: number | null; telechargements_mois: number | null; source?: string | null; confiance?: "haute" | "moyenne" | "basse" | null } | null;
  canaux: { canal: string; detail: string; intensite?: "fort" | "moyen" | "faible" | null }[];
  comptes: { reseau: string; compte: string; abonnes: number | null }[];
  hooks: string[]; formats: string[]; pubs?: string | null; forces: string[]; faiblesses: string[]; a_copier: string[];
  avis?: { aime: string[]; deteste: string[]; demandes: string[] } | null;
};
export type AdsInfo = {
  page: { id: string; name: string } | null; actives: number; total: number; nouvelles_30j: number; plus_ancienne_jours: number | null;
  plateformes: { nom: string; n: number }[]; langues: { nom: string; n: number }[];
  top: { id: string; url: string; debut: string; jours: number; texte: string; titre: string | null; plateformes: string[]; portee: number | null }[];
  analyse: { angles: string[]; hooks: string[]; offres: string[]; a_tester: string[] } | null;
};
export type AppllamaInfo = {
  revenus_usd: number | null; revenus_affiche: string | null; telechargements: string | null; au: string | null; rang: string | null;
  offres: { titre: string; duree: string; prix: string }[]; parcours: { nom: string; ecrans: number }[];
};
export type Screen = { id: string; nom: string | null; parcours: string | null; url: string; video: boolean; elements: string[] };
