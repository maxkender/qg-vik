import type { Scan } from "@/lib/dev/scan";

export type DevCheckItem = { id: string; titre: string; etape: "avant" | "lancement" | "apres"; auto_key: string | null; aide: string | null; sort_order: number; created_at: string };
export type DevAppCheck = { id: string; app_slug: string; item_id: string; statut: "a_faire" | "fait" | "na"; qui: string | null; updated_at: string };
export type DevAppSettings = { app_slug: string; repo: string | null; pitch: string | null; locales: string[]; auto_fiche: boolean; auto_rejets: boolean; archived?: boolean; scan: Scan | null; scan_at: string | null; scan_error: string | null; updated_at: string };
export type DevListing = { id: string; app_slug: string; locale: string; nom: string | null; sous_titre: string | null; mots_cles: string | null; promo: string | null; description: string | null; nouveautes: string | null; updated_at: string };
export type DevRejection = {
  id: string; app_slug: string | null; box: string | null; url: string | null; recu_le: string; objet: string | null; texte: string | null; version: string | null; guideline: string | null; resume: string | null;
  categorie: "fiche" | "code" | "reponse" | "bizarre" | null; correction: string | null; reponse: string | null; confiance: number | null; statut: "a_traiter" | "corrige" | "ignore"; erreur: string | null;
};
export const ETAPES: { key: DevCheckItem["etape"]; label: string }[] = [
  { key: "avant", label: "Avant la soumission" },
  { key: "lancement", label: "Au lancement" },
  { key: "apres", label: "Après le lancement" },
];
export const LOCALES = ["en-US", "fr-FR", "es-ES", "de-DE", "it", "pt-BR", "nl-NL", "pl", "tr", "ja", "ko", "zh-Hans", "ro", "hu", "sv", "ar-SA"];
export const LIMITS = { nom: 30, sous_titre: 30, mots_cles: 100, promo: 170, description: 4000 } as const;
export type DevBrand = { app_slug: string; brief: string | null; style: string | null; couleur: string | null; palette: { hex: string; nom: string; role: string }[]; noms: string[]; slogans: string[]; ton: string | null; updated_at: string };
export type DevIcon = { id: string; app_slug: string; path: string; url: string; prompt: string | null; parent_id: string | null; chosen: boolean; created_by: string | null; created_at: string };
