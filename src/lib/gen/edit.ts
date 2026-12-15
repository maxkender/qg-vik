import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import { drawArtworks, renderProps } from "@/lib/gen/plan";
import type { PlanMontage, Recipe, Reglage } from "@/lib/gen/recipe";

type Art = { slug: string; titre: string; artiste: string; annee: string; texte: string; image: string };
export type Changes = {
  accroche?: string | null; musique?: string | null; demo?: "plein" | "main" | "coupes" | "zoom" | "filmee" | "ecran";
  remplacer_oeuvres?: number[]; retirer_oeuvres?: number[]; ordre_oeuvres?: number[];
  durees?: Record<string, number>; texte?: Reglage | null;
  tableaux?: string[];
  histoire?: string; pseudo?: string; points?: string[]; /** La vidéo ou photo de réaction (UGC). */ reaction?: string; outro?: { texte?: string; sous?: string } | false;
  voix?: { id?: string; texte?: string } | null; reponse?: string;
  /** Le montage fait dans la timeline de l'éditeur. */ montage?: PlanMontage[] | null;
};

/**
 * Modifie une créa sur commande, en langage naturel (« mets du Satie », « texte plus gros », « remplace la 3e œuvre »).
 * Gemini traduit la commande en changements précis ; la créa repasse « en attente » pour être rendue de nouveau.
 */
/** Date posée sur une créa à rendre en priorité : la file prend d'abord les plus anciennes (fenêtre de 7 jours). */
export const PRIORITE = () => new Date(Date.now() - 6.5 * 86_400_000).toISOString();

export async function commander(db: SupabaseClient, q: { id: string; ordre: string }) {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const { data: c } = await db.from("gen_creas").select("*").eq("id", q.id).single();
  if (!c) throw new Error("Créa introuvable.");
  const [{ data: fmt }, { data: sons }] = await Promise.all([
    db.from("ads_formats").select("nom, recette").eq("id", c.format_id).single(),
    db.from("ads_assets").select("id, nom").eq("type", "son").order("nom"),
  ]);
  const recipe = fmt?.recette as Recipe;
  const props = (c.props ?? {}) as { oeuvres?: Art[]; durees?: Record<string, number>; texte?: Changes["texte"]; [k: string]: unknown };
  const oeuvres = props.oeuvres ?? [];
  const etat = {
    format: fmt?.nom, langue: c.langue, accroche: c.hook_texte,
    musique: (sons ?? []).find((s) => s.id === c.musique)?.nom ?? null,
    plans: recipe.plans.map((p, i) => ({ index: i, style: p.style, duree: props.durees?.[i] ?? p.duree })),
    oeuvres: oeuvres.map((o, i) => ({ numero: i + 1, titre: o.titre, artiste: o.artiste, annee: o.annee })),
    texte: props.texte ?? { taille: 1, position: "auto" },
    histoire: props.histoire ?? null, pseudo: props.pseudo ?? null, points: props.points ?? null, outro: props.outro ?? "par défaut",
    voix_off: (props.voix as { texte?: string } | undefined)?.texte ?? null,
  };
  // Les plans de base et les vidéos de démo disponibles, pour réorganiser le montage (ajouter une démo IRL, couper un plan…).
  const rp = await renderProps(db, c.id).catch(() => null);
  const montageEtat = rp ? {
    plans_de_base: rp.base.map((p, i) => ({ base: i, style: p.style, duree: p.duree })),
    montage_actuel: rp.montage ?? rp.base.map((_, i) => ({ base: i })),
    videos_demo: rp.sources.map((x) => ({ source: x.id, type: x.kind === "irl" ? "démo IRL filmée" : "screen recording", nom: x.nom, secondes: x.secondes })),
  } : null;
  const prompt = `Tu modifies une pub vidéo générée, selon la commande d'un membre de l'équipe.
État actuel : ${JSON.stringify(etat)}
${montageEtat ? `Montage (timeline) : ${JSON.stringify(montageEtat)}` : ""}
Musiques disponibles (id → nom) : ${JSON.stringify((sons ?? []).map((s) => [s.id, s.nom]))}
Commande : « ${q.ordre} »
Réponds en JSON avec seulement les champs à changer :
{"accroche": nouveau texte d'accroche dans la langue de la créa (sans emoji),
 "musique": id d'une musique disponible,
 "demo": mise en scène de la démo, "plein" (écran plein filmé à la main), "main" (téléphone tenu en main), "coupes" (coupes rapides sur la musique) "zoom" (zoom sur le tableau) ou "filmee" (une de nos démos filmées à la main),
 "remplacer_oeuvres": [numéros des œuvres à remplacer par de nouvelles],
 "retirer_oeuvres": [numéros à enlever],
 "ordre_oeuvres": [nouvel ordre complet des numéros],
 "durees": {"index du plan": secondes entre 1 et 15},
 "texte": {"taille": coefficient entre 0.6 et 1.6, "position": "haut"|"centre"|"bas", "style": "boite" (boîte noire Instagram) | "classique" (blanc simple) | "boite_blanche" | "contour"},
 "histoire": nouveau texte d'histoire (paragraphes séparés par \n, mots clés entre *astérisques*), "pseudo": nouveau pseudo du tweet,
 "points": [3 phrases courtes de la démo], "outro": {"texte": phrase de fin, "sous": petit bouton} ou false pour l'enlever,
 "voix": {"texte": nouveau texte de voix-off} (seulement si la créa a déjà une voix-off), ou null pour l'enlever,
 "montage": seulement si la commande touche à l'ordre ou au nombre de plans (ajouter une démo IRL ou un screen recording, enlever, déplacer, couper un plan) : la liste COMPLÈTE des plans dans l'ordre, chacun {"base": index d'un plan de base (-1 pour une démo ajoutée), "duree": secondes, "texte": texte du plan, "source": une source de videos_demo pour une démo, "debut": seconde de départ dans la vidéo source, "transition": UNIQUEMENT si la commande demande une transition sur ce plan : coupe, fondu, swipe_haut, swipe_gauche, zoom, whip ou flash ; sinon garde la transition actuelle du plan, n'en ajoute jamais d'office} ; garde l'outro à la fin,
 "reponse": "ce que tu as changé, en français, une phrase courte"}
Si la commande est impossible, ne renvoie que "reponse" avec l'explication.`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.2 } });
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  let ch: Changes;
  try { ch = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as Changes; } catch { throw new Error("Commande pas comprise, reformule."); }

  return applyChanges(db, c, recipe, ch, q.ordre);
}

/** Applique des changements précis à une créa et la remet en attente de rendu. Partagé par la commande et l'édition manuelle. */
async function applyChanges(db: SupabaseClient, c: Record<string, unknown> & { id: string; app_slug: string; langue: string; props: unknown }, recipe: Recipe, ch: Changes, label: string) {
  const { data: sons } = await db.from("ads_assets").select("id").eq("type", "son");
  const props = (c.props ?? {}) as { oeuvres?: Art[]; durees?: Record<string, number>; texte?: Changes["texte"]; [k: string]: unknown };
  const oeuvres = props.oeuvres ?? [];
  const patch: Record<string, unknown> = {};
  const next = { ...props };
  if (typeof ch.accroche === "string" && ch.accroche.trim()) { patch.hook_texte = ch.accroche.trim().slice(0, 160); patch.hook_id = null; }
  if (ch.musique && (sons ?? []).some((s) => s.id === ch.musique)) patch.musique = ch.musique;
  let list = [...oeuvres];
  const valid = (arr?: number[]) => (arr ?? []).map(Number).filter((n) => n >= 1 && n <= list.length);
  if (ch.ordre_oeuvres?.length) { const o = valid(ch.ordre_oeuvres); if (o.length) list = o.map((n) => oeuvres[n - 1]); }
  const swap = valid(ch.remplacer_oeuvres);
  if (swap.length) {
    const { data: used } = await db.from("gen_creas").select("props").eq("app_slug", c.app_slug).eq("langue", c.langue).neq("statut", "jetee");
    const taken = [...list.map((o) => o.slug), ...(used ?? []).flatMap((u) => ((u.props as { oeuvres?: Art[] })?.oeuvres ?? []).map((o) => o.slug))];
    const [fresh] = await drawArtworks(db, c.app_slug, c.langue, 1, taken, swap.length);
    swap.forEach((n, j) => { if (fresh[j]) list[n - 1] = fresh[j]; });
  }
  const drop = new Set(valid(ch.retirer_oeuvres));
  if (drop.size) list = list.filter((_, i) => !drop.has(i + 1));
  if (list.length !== oeuvres.length || list.some((o, i) => o !== oeuvres[i])) {
    if (!list.length) throw new Error("Il faut garder au moins une œuvre.");
    next.oeuvres = list;
    patch.mot = list[0].titre; patch.mot_def = list[0].texte;
  }
  if (ch.durees) {
    const d = { ...(props.durees ?? {}) };
    for (const [k, v] of Object.entries(ch.durees)) if (recipe.plans[Number(k)] && Number(v) >= 1 && Number(v) <= 15) d[k] = Math.round(Number(v) * 10) / 10;
    next.durees = d;
  }
  if (ch.texte) {
    const t = { ...(props.texte ?? {}) };
    if (ch.texte.taille) t.taille = Math.min(1.6, Math.max(0.6, Number(ch.texte.taille)));
    if (ch.texte.position && ["haut", "centre", "bas"].includes(ch.texte.position)) t.position = ch.texte.position;
    if (ch.texte.apparition === "tout" || ch.texte.apparition === "progressif") t.apparition = ch.texte.apparition;
    if (ch.texte.image != null && Number.isFinite(Number(ch.texte.image))) t.image = Math.min(0.6, Math.max(0.2, Number(ch.texte.image)));
    if (ch.texte.rythme != null && Number.isFinite(Number(ch.texte.rythme))) t.rythme = Math.min(6, Math.max(0.5, Number(ch.texte.rythme)));
    if (typeof ch.texte.accent === "string" && /^#[0-9a-f]{6}$/i.test(ch.texte.accent)) t.accent = ch.texte.accent;
    next.texte = t;
  }
  // Textes de la créa, modifiés à la main.
  if (typeof ch.histoire === "string" && ch.histoire.trim()) next.histoire = ch.histoire.trim().slice(0, 1600);
  if (typeof ch.pseudo === "string" && ch.pseudo.trim()) next.pseudo = ch.pseudo.trim().slice(0, 40);
  if (typeof ch.reaction === "string" && /^[\w-]{8,64}$/.test(ch.reaction)) next.reaction = ch.reaction;
  if (Array.isArray(ch.points)) { const pts = ch.points.map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 3); if (pts.length) next.points = pts; else delete next.points; }
  if (ch.demo && ["plein", "main", "coupes", "zoom", "filmee", "ecran"].includes(ch.demo)) next.demo = ch.demo;
  // Montage de la timeline : nettoyé (bornes, types), 40 plans au plus ; null = retour au montage de la recette.
  if (ch.montage === null) delete next.montage;
  else if (Array.isArray(ch.montage)) {
    const num = (v: unknown, a: number, b: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(b, Math.max(a, Math.round(v * 100) / 100)) : undefined);
    const m = ch.montage.slice(0, 40).map((x) => ({
      base: Math.max(-1, Math.floor(Number(x.base))),
      ...(typeof x.source === "string" && /^(rec|filmee):[\w-]+$/.test(x.source) ? { source: x.source } : {}),
      ...(num(x.duree, 0.3, 60) != null ? { duree: num(x.duree, 0.3, 60) } : {}),
      ...(num(x.debut, 0, 3600) != null ? { debut: num(x.debut, 0, 3600) } : {}),
      ...(num(x.vitesse, 0.25, 4) != null ? { vitesse: num(x.vitesse, 0.25, 4) } : {}),
      ...(num(x.y, 0, 1) != null ? { y: num(x.y, 0, 1) } : {}),
      ...(num(x.taille, 0.5, 2) != null ? { taille: num(x.taille, 0.5, 2) } : {}),
      ...(typeof x.texte === "string" ? { texte: x.texte.slice(0, 1600) } : {}),
      ...(typeof x.transition === "string" && ["fondu", "coupe", "swipe_haut", "swipe_gauche", "zoom", "whip", "flash"].includes(x.transition) ? { transition: x.transition } : {}),
    })).filter((x) => Number.isFinite(x.base));
    if (m.length) next.montage = m;
  }
  if (ch.outro === false) next.outro = false;
  else if (ch.outro && typeof ch.outro === "object") next.outro = { ...(ch.outro.texte?.trim() ? { texte: ch.outro.texte.trim().slice(0, 120) } : {}), ...(ch.outro.sous?.trim() ? { sous: ch.outro.sous.trim().slice(0, 60) } : {}) };
  if (ch.texte?.style && ["boite", "classique", "boite_blanche", "contour"].includes(ch.texte.style)) next.texte = { ...((next.texte as object | undefined) ?? {}), style: ch.texte.style };
  if (ch.voix === null && props.voix) delete next.voix;
  else if (ch.voix && (ch.voix.texte?.trim() || ch.voix.id)) {
    const v = { ...((props.voix as { id?: string; texte?: string } | undefined) ?? {}) };
    if (ch.voix.id) v.id = ch.voix.id;
    if (ch.voix.texte?.trim()) v.texte = ch.voix.texte.trim().slice(0, 600);
    if (v.id && v.texte) next.voix = v;
  }
  // Photos d'un montage (catégorie de photos) : réordonner ou retirer, jamais en ajouter d'inconnues.
  const tabs = (c.tableaux as string[] | undefined) ?? [];
  if (ch.tableaux?.length) { const t = ch.tableaux.filter((id) => tabs.includes(id)); if (t.length && JSON.stringify(t) !== JSON.stringify(tabs)) patch.tableaux = t; }
  const changed = Object.keys(patch).length > 0 || JSON.stringify(next) !== JSON.stringify(props);
  if (!changed) return { reponse: ch.reponse || "Rien à changer.", change: false };
  const hist = [...((props.commandes as string[] | undefined) ?? []), label].slice(-20);
  await db.from("gen_creas").update({ ...patch, props: { ...next, commandes: hist }, statut: "en_attente", erreur: null, rendu_job: null, rendu_claim: null, updated_at: PRIORITE() }).eq("id", c.id);
  return { reponse: ch.reponse || "C'est fait.", change: true };
}

/** Édition manuelle : mêmes changements que la commande, choisis à la main. */
export async function modifier(db: SupabaseClient, q: { id: string; changes: Changes }) {
  const { data: c } = await db.from("gen_creas").select("*").eq("id", q.id).single();
  if (!c) throw new Error("Créa introuvable.");
  const { data: fmt } = await db.from("ads_formats").select("recette").eq("id", c.format_id).single();
  const ch: Changes = { ...q.changes, reponse: undefined };
  return applyChanges(db, c, fmt?.recette as Recipe, ch, "modif manuelle");
}
