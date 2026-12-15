/**
 * Recette d'une créa vidéo : une suite de plans, chacun avec un fond, un style visuel, des textes, une durée et une animation.
 * Partagé entre le QG et le moteur de rendu (renderer/), sans dépendance.
 */
export const FPS = 30;
export type Fond = { type: "image"; url: string } | { type: "video"; url: string } | { type: "couleur"; couleur: string };
export type Style = "centered_text" | "lockscreen" | "image" | "homescreen" | "montage" | "demo" | "story" | "tweet" | "reaction" | "outro";
export type Anim = "zoom_lent" | "fondu" | "aucune";
/** Entrée d'un plan, façon Deepstash : swipe vers le haut ou le côté, zoom punch, whip (filé), flash blanc, fondu, coupe franche. */
export type Transition = "fondu" | "coupe" | "swipe_haut" | "swipe_gauche" | "zoom" | "whip" | "flash";
export const TRANSITIONS: [Transition, string][] = [["coupe", "Coupe"], ["fondu", "Fondu"], ["swipe_haut", "Swipe ↑"], ["swipe_gauche", "Swipe ←"], ["zoom", "Zoom"], ["whip", "Whip"], ["flash", "Flash"]];
/** Une œuvre montrée dans un widget (écran d'accueil Artura). */
export type Plaque = { url: string; w: number; h: number; widget: [number, number, number, number]; coupe: number; rayon: number };
export type Oeuvre = { image: string; titre: string; sous_titre: string; texte: string };
export type Plan = {
  style: Style; fond: Fond; duree: number; anim: Anim; textes: Record<string, string>;
  /** Écran d'accueil : les œuvres du widget, une par jour, le nom des jours, et l'app (nom, icône, titre du widget). */
  oeuvres?: Oeuvre[]; jours?: string[]; app?: { nom: string; icone: string | null; widget: string };
  /** Écran d'accueil réel : une capture de vrai iPhone ; seul l'intérieur du widget change (rectangle en px de la capture). */
  plaque?: Plaque;
  /** Démo : la vidéo de l'app (enregistrée sur le simulateur), et où commencer dedans (s). */
  video?: string; debut?: number;
  /** Démo : le fil de l'app filmé (tableaux qui défilent) et la mise en scène tirée pour cette créa. */ fil?: string | null; variante?: "plein" | "main" | "coupes" | "zoom" | "filmee" | "ecran";
  /** Démo filmée à la main (vraie vidéo, montée telle quelle) et l'endroit où on y entre (s). */ filmee?: string; filmee_debut?: number;
  /** Montage : « nb » = noir et blanc, grain, vignette ; les photos montent sur les temps forts. */ look?: "nb";
  /** Légende dans une bulle blanche plutôt qu'en blanc sur l'image. */ bulle?: boolean; position?: "haut" | "centre" | "bas";
  /** Tweet : pseudo et avatar. */ pseudo?: string; icone?: string | null;
  /** Démo : les petites phrases qui montrent l'intérêt de l'app, une par passage. */ points?: string[];
  /** Réglages du montage, plan par plan : vitesse des vidéos, hauteur du texte (0 = haut, 1 = bas), taille du texte. */
  vitesse?: number; texte_y?: number; texte_taille?: number;
  /** Comment ce plan arrive après le précédent (fondu par défaut). */ transition?: Transition;
  /** Démo « écran » : plusieurs passages de l'enregistrement (s), montés à la suite en coupes franches. */ sequences?: number[];
};
/** Une vidéo qu'on peut mettre dans un plan démo depuis l'éditeur : un enregistrement d'écran ou une démo filmée IRL. */
export type SourceDemo = { id: string; kind: "ecran" | "irl"; nom: string; url: string; secondes: number | null };
/** Le montage choisi à la main : la suite des plans, chacun repris d'un plan de base (index), avec ses réglages. */
export type PlanMontage = { base: number; source?: string; duree?: number; debut?: number; vitesse?: number; texte?: string; y?: number; taille?: number; transition?: Transition };

/** Applique le montage aux plans de base (même calcul dans l'aperçu du QG et au rendu final). */
export function appliquerMontage(plans: Plan[], montage: PlanMontage[] | undefined, sources: SourceDemo[] = []): Plan[] {
  if (!montage?.length) return plans;
  const out: Plan[] = [];
  for (const m of montage) {
    // Plan ajouté dans l'éditeur sans équivalent dans la recette (ex. une démo sur un format statique).
    const b = m.base === -1 ? ({ style: "demo", fond: { type: "couleur", couleur: "#000" }, duree: 4, anim: "aucune", textes: {}, points: [] } as Plan) : plans[m.base];
    if (!b) continue;
    const p: Plan = { ...b, textes: { ...b.textes } };
    const src = m.source ? sources.find((s) => s.id === m.source) : undefined;
    if (src && p.style === "demo") {
      if (src.kind === "irl") { p.variante = "filmee"; p.filmee = src.url; p.filmee_debut = m.debut ?? 0; p.video = p.video || src.url; }
      else { p.variante = "ecran"; p.video = src.url; p.fil = null; p.debut = m.debut ?? 0; }
    } else if (m.debut != null) {
      if (p.style === "demo") { if (p.variante === "filmee") p.filmee_debut = m.debut; else p.debut = m.debut; }
      else p.debut = m.debut;
    }
    if (m.duree != null) p.duree = Math.max(0.3, Math.min(60, m.duree));
    if (m.vitesse != null) p.vitesse = Math.max(0.25, Math.min(4, m.vitesse));
    if (m.y != null) p.texte_y = Math.max(0, Math.min(1, m.y));
    if (m.transition) p.transition = m.transition;
    if (m.taille != null) p.texte_taille = Math.max(0.5, Math.min(2, m.taille));
    if (m.texte != null) {
      if (p.style === "demo") p.points = m.texte.split("\n").map((x) => x.trim()).filter(Boolean);
      else { const k = Object.keys(p.textes).find((x) => x !== "pseudo" && x !== "sous") ?? "texte"; p.textes[k] = m.texte; }
    }
    out.push(p);
  }
  return out.length ? out : plans;
}
export type TexteStyle = "boite" | "classique" | "boite_blanche" | "contour";
export type RenderProps = { langue: string; date: string; heure: string; musique: string | null; /** Voix-off ElevenLabs, par-dessus la musique baissée. */ voix?: string | null; plans: Plan[]; /** Temps forts de la musique (s), calculés au rendu. */ beats?: number[]; /** Réglages du texte demandés par commande. */ texte?: Reglage };
/** Réglages modifiables à la main sur une créa (aperçu en direct dans le QG). */
export type Reglage = { taille?: number; position?: "haut" | "centre" | "bas"; style?: TexteStyle; /** Histoire : texte affiché d'un coup ou paragraphe par paragraphe. */ apparition?: "tout" | "progressif"; /** Histoire : part de la hauteur pour les images (0,2 à 0,6). */ image?: number; /** Couleur des mots surlignés. */ accent?: string; /** Histoire : secondes par image du défilé. */ rythme?: number };
export type Ratio = "9:16" | "1:1" | "4:5";
export const SIZES: Record<Ratio, { width: number; height: number }> = { "9:16": { width: 1080, height: 1920 }, "1:1": { width: 1080, height: 1080 }, "4:5": { width: 1080, height: 1350 } };
export const totalFrames = (p: RenderProps) => Math.max(1, Math.round(p.plans.reduce((s, x) => s + x.duree, 0) * FPS));

/** La recette stockée dans ads_formats.recette : les plans à remplir par le tirage. */
export type RecipePlan = { style: Style; fond: "tableau" | "oeuvre" | "capture" | "couleur" | "enregistrement" | "reaction"; duree: number; anim: Anim; textes?: Record<string, "accroche" | "mot" | "definition" | "cta" | "histoire" | "pseudo">; oeuvres?: number; look?: "nb"; bulle?: boolean; position?: "haut" | "centre" | "bas"; optionnel?: boolean; /** Étiquette des vidéos de fond pour « reaction » (par défaut « reaction », ex. « doomscroll »). */ tag?: string };
export type Recipe = { duree_max?: number; son?: "musique" | null; plans: RecipePlan[] };
