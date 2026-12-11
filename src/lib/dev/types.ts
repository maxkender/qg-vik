import type { Scan } from "@/lib/dev/scan";

export type DevCheckItem = { id: string; titre: string; etape: "toujours" | "avant" | "lancement" | "apres"; auto_key: string | null; aide: string | null; sort_order: number; created_at: string };
export type DevAppCheck = { id: string; app_slug: string; item_id: string; statut: "a_faire" | "fait" | "na"; qui: string | null; updated_at: string };
export type DevAppSettings = { app_slug: string; repo: string | null; pitch: string | null; locales: string[]; auto_fiche: boolean; auto_rejets: boolean; archived?: boolean; scan: Scan | null; scan_at: string | null; scan_error: string | null; updated_at: string };
export type DevListing = { id: string; app_slug: string; locale: string; nom: string | null; sous_titre: string | null; mots_cles: string | null; promo: string | null; description: string | null; nouveautes: string | null; play_courte?: string | null; play_longue?: string | null; play_titre?: string | null; importe_le?: string | null; envoye_asc_le?: string | null; envoye_play_le?: string | null; updated_at: string };
export type DevChange = { id: string; app_slug: string; titre: string; detail: string | null; source: "avis" | "mail" | "rejet" | "checklist" | "manuel"; source_id: string | null; nombre: number; prioritaire: boolean; dans_version: boolean; version: string | null; statut: "a_faire" | "fait" | "refuse"; created_by: string | null; created_at: string; updated_at: string };
export type DevRelease = { id: string; app_slug: string; version: string; build_id: string | null; build_number: string | null; notes: Record<string, string>; changes: string[]; statut: "brouillon" | "envoye" | "erreur"; erreur: string | null; envoye_le: string | null; envoye_par: string | null; play_statut?: "envoye" | "erreur" | null; play_erreur?: string | null; play_le?: string | null; play_par?: string | null; play_code?: string | null; created_at: string };
export type DevWeb = { app_slug: string; entry: SiteEntry | null; pr_url: string | null; statut: "brouillon" | "pr" | "erreur"; erreur: string | null; updated_at: string };
export type SiteBlock = { t: "h" | "p" | "li"; text: string };
export type SiteEntry = { name: string; heading: string; languages: Record<string, SiteBlock[]>; terms?: { heading: string; languages: Record<string, SiteBlock[]> }; support?: { deletePath: string; deleted: string[] } };
export type DevRejection = {
  id: string; app_slug: string | null; box: string | null; url: string | null; recu_le: string; objet: string | null; texte: string | null; version: string | null; guideline: string | null; resume: string | null;
  categorie: "fiche" | "code" | "reponse" | "bizarre" | null; correction: string | null; reponse: string | null; confiance: number | null; statut: "a_traiter" | "corrige" | "ignore"; erreur: string | null;
};
export const ETAPES: { key: DevCheckItem["etape"]; label: string }[] = [
  { key: "toujours", label: "À toujours avoir" },
  { key: "avant", label: "Avant la soumission" },
  { key: "lancement", label: "Au lancement" },
  { key: "apres", label: "Après le lancement" },
];
export const LOCALES = ["en-US", "fr-FR", "es-ES", "de-DE", "it", "pt-BR", "nl-NL", "pl", "tr", "ja", "ko", "zh-Hans", "ro", "hu", "sv", "ar-SA"];
export const LIMITS = { nom: 30, sous_titre: 30, mots_cles: 100, promo: 170, description: 4000, nouveautes: 4000, play_titre: 30, play_courte: 80, play_longue: 4000 } as const;
export type DevBrand = { app_slug: string; brief: string | null; style: string | null; couleur: string | null; palette: { hex: string; nom: string; role: string }[]; noms: string[]; slogans: string[]; ton: string | null; updated_at: string };
export type DevIcon = { id: string; app_slug: string; path: string; url: string; prompt: string | null; parent_id: string | null; chosen: boolean; created_by: string | null; created_at: string };
export type Competitor = {
  id: string; app_slug: string | null; name: string; store_id: string | null; store_url: string | null; icon_url: string | null;
  store: import("@/lib/competitors-types").StoreInfo | null; marketing: import("@/lib/competitors-types").MarketingInfo | null; sources: { title: string; url: string }[];
  statut: "a_analyser" | "analyse" | "pret" | "erreur"; erreur: string | null; analysed_at: string | null; created_by: string | null; created_at: string;
  ads?: import("@/lib/competitors-types").AdsInfo | null; ads_at?: string | null; appllama?: import("@/lib/competitors-types").AppllamaInfo | null; appllama_at?: string | null;
};
export type DevProject = {
  app_slug: string; idee: string; fonctionnalites: string[]; cible: string | null; pays: string[]; stack: string; monetisation: Monetisation; locales: string[];
  spec: import("@/lib/dev/project-types").ProjectSpec | null; statut: "brouillon" | "generation" | "pret" | "erreur"; erreur: string | null; generated_at: string | null; created_by: string | null; updated_at: string;
};
export type Monetisation = { essai_jours: number; hebdo: number | null; mensuel: number | null; annuel: number | null; paywall: "dur" | "souple"; devise: string };
