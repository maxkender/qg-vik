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
