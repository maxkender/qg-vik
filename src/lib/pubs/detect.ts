import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import type { Recipe, RecipePlan } from "@/lib/gen/recipe";

/** Ce que le Générateur sait fabriquer : Gemini compose les nouveaux formats avec ces briques seulement. */
const BRIQUES = `Styles de plan disponibles (style → fonds possibles → textes) :
- centered_text : accroche centrée sur une image plein écran. fond: oeuvre|tableau. textes {"texte":"accroche"}
- montage : images qui s'enchaînent sur les temps forts de la musique (zoom, détail, glissé). fond: oeuvre (œuvres de l'app) | tableau (photos d'une catégorie). textes {"texte":"accroche"}. options: "oeuvres" (nombre d'images, 6-14), "look":"nb" (noir et blanc, grain, les photos montent).
- story : image en haut, long texte en paragraphes sur fond noir, mots clés en orange. fond: oeuvre|tableau. textes {"texte":"histoire"}
- tweet : faux post X (pseudo du type « Génie>>>Elon M ») avec phrase choc et image dessous. fond: oeuvre|tableau. textes {"texte":"accroche","pseudo":"pseudo"}
- reaction : une personne plein écran (vidéo ou photo de réaction) avec l'accroche en légende. fond: reaction. textes {"texte":"accroche"}. options: "bulle": true (légende dans une bulle blanche), "position": haut|centre|bas.
- demo : la vraie app filmée, dans un iPhone. fond: enregistrement. textes {"texte":"cta"}. Toujours "optionnel": true.
- homescreen : écran d'accueil iPhone qui défile jusqu'au widget de l'app. fond: oeuvre.
- lockscreen : écran de verrouillage avec un widget. fond: tableau. textes {"mot":"mot","definition":"definition"}
Chaque plan : {"style","fond","duree" (s),"anim":"zoom_lent"|"fondu"|"aucune","textes",...options}. Durée totale 6 à 16 s.`;

const STYLES: Record<string, string[]> = { centered_text: ["oeuvre", "tableau"], montage: ["oeuvre", "tableau"], story: ["oeuvre", "tableau"], tweet: ["oeuvre", "tableau"], reaction: ["reaction"], demo: ["enregistrement"], homescreen: ["oeuvre"], lockscreen: ["tableau"] };
const TEXTES = new Set(["accroche", "histoire", "pseudo", "cta", "mot", "definition"]);

/** Garde d'une recette proposée par Gemini seulement ce que le rendu sait faire. */
function clean(r: unknown): Recipe | null {
  const plans = ((r as { plans?: unknown[] })?.plans ?? []).flatMap((x): RecipePlan[] => {
    const p = x as Record<string, unknown>;
    const style = String(p.style ?? "");
    if (!STYLES[style]) return [];
    const fond = STYLES[style].includes(String(p.fond)) ? String(p.fond) : STYLES[style][0];
    const textes = Object.fromEntries(Object.entries((p.textes as Record<string, string>) ?? {}).filter(([k, v]) => ["texte", "pseudo", "mot", "definition"].includes(k) && TEXTES.has(v)));
    return [{
      style: style as RecipePlan["style"], fond: fond as RecipePlan["fond"], duree: Math.min(12, Math.max(1, Number(p.duree) || 3)),
      anim: (["zoom_lent", "fondu", "aucune"].includes(String(p.anim)) ? p.anim : "aucune") as RecipePlan["anim"], textes: textes as RecipePlan["textes"],
      ...(style === "montage" ? { oeuvres: Math.min(14, Math.max(6, Number(p.oeuvres) || 10)), ...(p.look === "nb" ? { look: "nb" as const } : {}) } : {}),
      ...(style === "reaction" && p.bulle ? { bulle: true } : {}), ...(["haut", "centre", "bas"].includes(String(p.position)) ? { position: p.position as "haut" } : {}),
      ...(style === "demo" ? { optionnel: true } : {}),
    }];
  });
  if (!plans.length || plans.reduce((s, p) => s + p.duree, 0) > 20) return null;
  return { duree_max: Math.ceil(plans.reduce((s, p) => s + p.duree, 0)), son: "musique", plans };
}

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/**
 * Regarde toutes les pubs gardées d'un concurrent (aperçus + textes), les regroupe par format avec Gemini,
 * et ajoute au Générateur les formats nouveaux, avec quelques accroches adaptées à l'app.
 */
export async function detectFormats(db: SupabaseClient, q: { page_id: string; app: string; who: string }) {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const [{ data: ads }, { data: formats }, { data: app }] = await Promise.all([
    db.from("ads_veille").select("id, fichier, media, texte, titre, jours, active, variantes").eq("page_id", q.page_id).not("fichier", "is", null).order("jours", { ascending: false }).limit(48),
    db.from("ads_formats").select("id, nom, description, recette"),
    db.from("apps").select("name").eq("key", q.app).maybeSingle(),
  ]);
  if (!ads?.length) throw new Error("Aucune pub de ce concurrent : importe-les d'abord (↻).");
  const parts: Record<string, unknown>[] = [];
  for (const a of ads) {
    const { data: blob } = await db.storage.from("creas").download(a.fichier as string);
    if (!blob || blob.size > 900_000) continue;
    parts.push({ text: `Pub ${a.id} · ${a.media} · ${a.jours} jours en ligne${a.active ? " · active" : ""} · ${a.variantes} variantes` });
    parts.push({ inlineData: { mimeType: blob.type || "image/jpeg", data: Buffer.from(await blob.arrayBuffer()).toString("base64") } });
  }
  const existants = (formats ?? []).filter((f) => f.recette).map((f) => ({ id: f.id, nom: f.nom, description: f.description }));
  const prompt = `Voici les pubs d'un concurrent (image d'aperçu de chaque pub ; pour une vidéo, c'est sa première image). Les pubs restées longtemps en ligne et avec beaucoup de variantes sont celles qui marchent.
Regroupe-les par FORMAT (même structure visuelle, même mise en page du texte, même type d'image), du plus performant au moins performant.
Formats que nous savons déjà faire : ${JSON.stringify(existants)}
${BRIQUES}
Pour notre app ${app?.name ?? q.app}, réponds en JSON : {"formats":[{"nom":"nom court en français","description":"une phrase : ce qu'on voit, le rythme, le style du texte","exemples":["id de pub",...],"existant":"id d'un format déjà fait s'il correspond, sinon null","recette":{"plans":[...]} (seulement si nouveau, avec les briques ci-dessus, en finissant par un plan demo),"accroches":["5 accroches en français dans ce style, adaptées à ${app?.name ?? q.app}, sans emoji"]}]}`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }, ...parts] }], generationConfig: { responseMimeType: "application/json", temperature: 0.3 } });
  if (!res.ok) throw new Error(`Gemini : ${res.status} ${(await res.text()).slice(0, 200)}`);
  const out = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  let found: { nom?: string; description?: string; exemples?: string[]; existant?: string | null; recette?: unknown; accroches?: string[] }[] = [];
  try { found = (JSON.parse(out.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as { formats?: typeof found }).formats ?? []; } catch { throw new Error("Réponse de Gemini illisible, réessaie."); }

  const ids = new Set((formats ?? []).map((f) => f.id as string));
  const adIds = new Set(ads.map((a) => a.id as string));
  const { data: hooks } = await db.from("gen_hooks").select("code, texte").eq("app_slug", q.app).eq("langue", "fr");
  let nextCode = Math.max(0, ...(hooks ?? []).map((h) => Number(String(h.code).replace(/\D/g, "")) || 0)) + 1;
  const seen = new Set((hooks ?? []).map((h) => String(h.texte).toLowerCase()));
  const created: string[] = [], matched: string[] = [];
  let order = 30;
  for (const f of found.slice(0, 8)) {
    const exemples = (f.exemples ?? []).filter((x) => adIds.has(x));
    let id = f.existant && ids.has(f.existant) ? f.existant : null;
    if (!id) {
      const recette = clean(f.recette);
      if (!recette || !f.nom) continue;
      id = slug(`${f.nom}`) || `format-${Date.now()}`;
      while (ids.has(id)) id = `${id}-2`;
      const { error } = await db.from("ads_formats").insert({ id, type: "video", nom: f.nom.slice(0, 60), description: f.description?.slice(0, 300) ?? null, exemples, sort_order: order++, recette, created_by: q.who });
      if (error) continue;
      ids.add(id); created.push(f.nom);
    } else matched.push(id);
    if (exemples.length) await db.from("ads_veille").update({ format_id: id }).in("id", exemples).is("format_id", null);
    const fresh = (f.accroches ?? []).filter((t) => typeof t === "string" && t.trim() && !seen.has(t.toLowerCase())).slice(0, 5);
    if (fresh.length) {
      await db.from("gen_hooks").insert(fresh.map((t) => ({ id: `${q.app}-fr-h${nextCode}`, app_slug: q.app, langue: "fr", code: `h${nextCode++}`, texte: t.trim().slice(0, 160), actif: true, created_by: q.who })));
      fresh.forEach((t) => seen.add(t.toLowerCase()));
    }
  }
  return { nouveaux: created, existants: matched, analysees: parts.length / 2 };
}
