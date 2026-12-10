// La spec d'une nouvelle app, générée à partir de l'idée (partagée client / serveur).
export type ProjectSpec = {
  resume: string;
  promesse: string;
  cible: string;
  ecrans: { nom: string; role: string; contenu: string }[];
  onboarding: { titre: string; contenu: string; but: string }[];
  paywall: { titre: string; sous_titre: string; avantages: string[]; cta: string; essai: string; design: string };
  revenuecat: { entitlement: string; offering: string; produits: { id: string; type: "weekly" | "monthly" | "annual"; prix: number; essai_jours: number }[] };
  asc: { nom: string; sous_titre: string; bundle_id: string; sku: string; categorie: string; categorie_2: string | null; age: string; mots_cles: string };
  evenements: string[];
  donnees: string[];
  risques_review: string[];
  build_prompt: string;
};
