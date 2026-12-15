import "server-only";
import { choisirMoment, type Candidat, type Moment } from "@/lib/gen/moments";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adSafe, appIcon, artworkTeaser, loadArtworks, loadWords, translateArtworks, type CatalogArtwork } from "@/lib/gen/sources";
import { appliquerMontage, type Plan, type PlanMontage, type Plaque, type Recipe, type RenderProps, type SourceDemo } from "@/lib/gen/recipe";

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const shuffle = <T,>(list: T[]) => [...list].sort(() => Math.random() - 0.5);
const code = (v: string) => v.toUpperCase().normalize("NFD").replace(/[^A-Z0-9]+/g, "");

/** La date du jour dans la langue de la créa, comme sur un écran de verrouillage (« samedi 13 décembre »). */
export function lockDate(langue: string, d = new Date()) {
  const s = new Intl.DateTimeFormat(langue.replace("_", "-"), { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

type ArtPick = { slug: string; titre: string; artiste: string; annee: string; texte: string; image: string };

/**
 * Tire les œuvres de N créas « écran d'accueil » : 3 par créa (une par jour du widget), la première jamais sortie
 * pour l'app et la langue. Chaque œuvre a une leçon dans le dépôt et passe le contrôle « pas de nu ni de violence ».
 */
export async function drawArtworks(db: SupabaseClient, app: string, langue: string, n: number, takenSlugs: string[], per = 3): Promise<ArtPick[][]> {
  const cat = await loadArtworks(db, app).catch((e: unknown) => e as Error);
  if (cat instanceof Error) return drawFromQg(db, langue, n, per, cat);
  const { repo, list } = cat;
  const taken = new Set(takenSlugs);
  const pool = shuffle(list.filter((a) => !taken.has(a.slug)));
  if (pool.length < n * per) throw new Error(`Plus que ${pool.length} œuvres jamais sorties en ${langue}.`);
  const ok: (CatalogArtwork & { teaser: string })[] = [];
  for (let i = 0; i < pool.length && ok.length < n * per; i += 8) {
    const batch = await Promise.all(pool.slice(i, i + 8).map(async (a) => {
      const teaser = await artworkTeaser(repo, a.slug);
      if (!teaser) return null;
      const img = await fetch(a.thumb, { cache: "no-store" }).catch(() => null);
      if (!img?.ok) return null;
      const safe = await adSafe(Buffer.from(await img.arrayBuffer()), img.headers.get("content-type") ?? "image/jpeg");
      return safe?.ok ? { ...a, teaser } : null;
    }));
    ok.push(...batch.filter((x): x is CatalogArtwork & { teaser: string } => Boolean(x)));
  }
  if (ok.length < n * per) throw new Error("Pas assez d'œuvres utilisables (leçon manquante ou refusée par le contrôle).");
  const tr = await translateArtworks(ok.map((a) => ({ slug: a.slug, title: a.title, artist: a.artist, teaser: a.teaser })), langue);
  // Chaque œuvre est copiée dans le stockage du QG : le rendu ne dépend plus du stockage de l'app.
  const picks = (await Promise.all(ok.map(async (a) => {
    const path = `assets/${app}/oeuvres/${a.slug}.jpg`;
    // Déjà copiée : on n'y touche pas (la réécrire pendant un rendu le fait échouer).
    const { data: la } = await db.storage.from("creas").list(`assets/${app}/oeuvres`, { search: `${a.slug}.jpg` });
    if (la?.some((f) => f.name === `${a.slug}.jpg`)) return { slug: a.slug, titre: tr.get(a.slug)?.titre ?? a.title, artiste: a.artist, annee: a.year, texte: tr.get(a.slug)?.texte ?? a.teaser, image: path };
    const res = await fetch(a.large, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const { error } = await db.storage.from("creas").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: res.headers.get("content-type") ?? "image/jpeg", upsert: true });
    if (error) return null;
    return { slug: a.slug, titre: tr.get(a.slug)?.titre ?? a.title, artiste: a.artist, annee: a.year, texte: tr.get(a.slug)?.texte ?? a.teaser, image: path };
  }))).filter((x): x is ArtPick => Boolean(x));
  if (picks.length < n * per) throw new Error("Copie des œuvres impossible.");
  return Array.from({ length: n }, (_, i) => picks.slice(i * per, i * per + per));
}

/**
 * Repli quand le dépôt de l'app est illisible : les tableaux vérifiés du QG (titre et artiste connus).
 * Chaque créa en tire un jeu mélangé ; un même tableau peut revenir d'une créa à l'autre.
 */
async function drawFromQg(db: SupabaseClient, langue: string, n: number, per: number, cause: Error): Promise<ArtPick[][]> {
  const { data } = await db.from("ads_assets").select("id, fichier, meta").eq("type", "image").contains("tags", ["tableau"]);
  const ok = (data ?? []).filter((a) => { const m = a.meta as { verifie?: boolean; statut?: string; titre?: string } | null; return m?.verifie && m.statut !== "proposee" && m.titre; });
  if (ok.length < per) throw cause;
  const items = ok.map((a) => { const m = a.meta as { titre: string; artiste?: string; annee?: string }; return { slug: a.id as string, title: m.titre, artist: m.artiste ?? "", year: m.annee ?? "", image: a.fichier as string }; });
  const tr = await translateArtworks(items.map((i) => ({ slug: i.slug, title: i.title, artist: i.artist, teaser: "" })), langue);
  const picks: ArtPick[] = items.map((i) => ({ slug: i.slug, titre: tr.get(i.slug)?.titre ?? i.title, artiste: i.artist, annee: i.year, texte: "", image: i.image }));
  return Array.from({ length: n }, () => shuffle(picks).slice(0, per));
}

/** La phrase du plan « démo », sous l'accroche, dans la langue de la créa. */
const CTA: Record<string, string> = { fr: "Une œuvre, son histoire, 2 minutes par jour", en: "One artwork, its story, 2 minutes a day", es: "Una obra, su historia, 2 minutos al día", de: "Ein Kunstwerk, seine Geschichte, 2 Minuten am Tag", it: "Un'opera, la sua storia, 2 minuti al giorno", pt: "Uma obra, a sua história, 2 minutos por dia", nl: "Eén kunstwerk, zijn verhaal, 2 minuten per dag" };

// La fin de chaque pub, par app et par langue (repli sur l'anglais, puis sur une phrase générique).
const OUTRO: Record<string, Record<string, [string, string]>> = {
  artura: {
    fr: ["Télécharge Artura et cultive-toi sur tous les tableaux", "Gratuit sur l'App Store"],
    en: ["Download Artura and learn the story behind every painting", "Free on the App Store"],
    es: ["Descarga Artura y descubre la historia de cada cuadro", "Gratis en la App Store"],
    de: ["Lade Artura und entdecke die Geschichte hinter jedem Gemälde", "Kostenlos im App Store"],
    it: ["Scarica Artura e scopri la storia di ogni quadro", "Gratis sull'App Store"],
    pt: ["Descarrega o Artura e descobre a história de cada quadro", "Grátis na App Store"],
    nl: ["Download Artura en ontdek het verhaal achter elk schilderij", "Gratis in de App Store"],
  },
};
const OUTRO_ANY: Record<string, [string, string]> = { fr: ["Télécharge {app}", "Gratuit sur l'App Store"], en: ["Download {app}", "Free on the App Store"], es: ["Descarga {app}", "Gratis en la App Store"], de: ["Lade {app}", "Kostenlos im App Store"], it: ["Scarica {app}", "Gratis sull'App Store"], pt: ["Descarrega {app}", "Grátis na App Store"], nl: ["Download {app}", "Gratis in de App Store"] };
// Les phrases de la démo : ce que l'app apporte, dit en une ligne. Chaque créa en tire trois, différentes.
const POINTS: Record<string, Record<string, string[]>> = {
  artura: {
    fr: ["Chaque jour, un chef-d'œuvre", "Les détails que personne ne remarque", "Toute son histoire, en 2 minutes", "Le musée dans ta poche", "Tu swipes, tu apprends", "Enfin regarder vraiment un tableau", "Ce qu'on ne t'a jamais raconté", "2 minutes par jour, et tu deviens incollable", "Zoome sur chaque détail", "Plus de 1 000 tableaux expliqués"],
    en: ["A masterpiece every day", "The details nobody notices", "Its whole story, in 2 minutes", "The museum in your pocket", "Swipe, learn, repeat", "Finally really look at a painting", "What nobody ever told you", "2 minutes a day to know it all", "Zoom into every detail", "Over 1,000 paintings explained"],
    es: ["Una obra maestra cada día", "Los detalles que nadie ve", "Toda su historia, en 2 minutos", "El museo en tu bolsillo", "Deslizas y aprendes", "Mirar de verdad un cuadro", "Lo que nadie te contó"],
    de: ["Jeden Tag ein Meisterwerk", "Die Details, die niemand bemerkt", "Seine ganze Geschichte, in 2 Minuten", "Das Museum in deiner Tasche", "Wischen, lernen, wiederholen", "Endlich ein Bild wirklich sehen", "Was dir nie jemand erzählt hat"],
    it: ["Un capolavoro ogni giorno", "I dettagli che nessuno nota", "Tutta la sua storia, in 2 minuti", "Il museo in tasca", "Scorri e impari", "Guardare davvero un quadro", "Quello che nessuno ti ha mai detto"],
    pt: ["Uma obra-prima por dia", "Os detalhes que ninguém repara", "Toda a sua história, em 2 minutos", "O museu no teu bolso", "Desliza e aprende", "Olhar mesmo para um quadro", "O que nunca te contaram"],
    nl: ["Elke dag een meesterwerk", "De details die niemand ziet", "Het hele verhaal, in 2 minuten", "Het museum in je broekzak", "Swipen en leren", "Eindelijk echt naar een schilderij kijken", "Wat niemand je ooit vertelde"],
  },
};
/** Un nombre stable tiré de l'id d'une créa : le même rendu à chaque fois, mais des créas toutes différentes. */
const seed = (id: string, salt = 0) => { let h = 2166136261 ^ salt; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const pickN = <T,>(arr: T[], n: number, id: string) => arr.map((x, i) => [seed(id, i + 7), x] as const).sort((a, b) => a[0] - b[0]).slice(0, n).map((p) => p[1]);
const DEMOS = ["plein", "main", "coupes", "zoom", "filmee", "ecran"] as const;
/** Les moments forts du cours filmé (s) : le titre et le tableau, le texte, le détail encadré, le détail cerclé. */
const MOMENTS = [0.6, 1.9, 3.8, 5.8];
/** Le temps qu'il faut pour lire un texte à l'écran (s) : ~3,3 mots par seconde, plus le temps de le repérer. */
export const lecture = (t: string) => { const w = t.trim() ? t.trim().split(/\s+/).length : 0; return w ? Math.max(1.6, w / 3.3 + 0.8) : 0; };

/** La capture d'écran d'accueil réelle d'une app (tag « plaque-accueil »), signée, avec le rectangle du widget. */
async function plaqueAccueil(db: SupabaseClient, app: string, lg: string): Promise<Plaque | null> {
  const { data } = await db.from("ads_assets").select("fichier, meta").eq("app_slug", app).contains("tags", ["plaque-accueil"]);
  const rows = (data ?? []) as { fichier: string; meta: Omit<Plaque, "url"> & { langue?: string } }[];
  const row = rows.find((r) => r.meta?.langue === lg) ?? rows[0];
  if (!row?.meta?.widget) return null;
  const { data: u } = await db.storage.from("creas").createSignedUrl(row.fichier, 6 * 3600);
  if (!u?.signedUrl) return null;
  const { w, h, widget, coupe, rayon } = row.meta;
  return { url: u.signedUrl, w, h, widget, coupe, rayon };
}

const WIDGET: Record<string, string> = { fr: "ŒUVRE DU JOUR", en: "ARTWORK OF THE DAY", es: "OBRA DEL DÍA", de: "KUNSTWERK DES TAGES", it: "OPERA DEL GIORNO", pt: "OBRA DO DIA", nl: "KUNSTWERK VAN DE DAG" };
const weekdays = (langue: string, count: number) => Array.from({ length: count }, (_, i) => {
  const s = new Intl.DateTimeFormat(langue.replace("_", "-"), { weekday: "long", timeZone: "Europe/Paris" }).format(new Date(Date.now() + i * 86_400_000));
  return s.charAt(0).toUpperCase() + s.slice(1);
});

/** Ce que fait chaque app, pour écrire les textes des pubs. */
const PITCH: Record<string, string> = {
  artura: "Artura : chaque jour une œuvre d'art (peinture, sculpture) et son histoire racontée en 2 minutes, un quiz pour retenir, un widget « Œuvre du jour » sur l'écran d'accueil. Pour devenir cultivé en art sans effort, au lieu de scroller.",
  bovary: "Bovary : un mot de vocabulaire rare par jour sur l'écran de verrouillage, avec sa définition, pour parler mieux.",
};

/** Une phrase courte par passage de la démo, qui dit ce qu'on y voit (accroche publicitaire, dans la langue de la créa). */
async function legendesDemo(app: string, langue: string, quoi: string[]): Promise<string[] | null> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key || !quoi.length) return null;
  const { callGemini } = await import("@/lib/assistant/gemini");
  const prompt = `${PITCH[app] ?? app}
Voici ${quoi.length} passage(s) d'une vidéo de l'app, décrits : ${quoi.map((q, i) => `${i + 1}. ${q}`).join(" ")}
Pour chacun, écris une légende de pub TikTok en langue « ${langue} », 3 à 7 mots, qui dit exactement ce qu'on voit à ce moment-là et pourquoi c'est bien (ex. « Zoome dans chaque détail », « L'histoire derrière le tableau »). Pas d'emoji, pas de guillemets.
Réponds en JSON : un tableau de ${quoi.length} chaînes.`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.7 } }).catch(() => null);
  if (!res?.ok) return null;
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, quoi.length) : null;
  } catch { return null; }
}

/** Les textes longs écrits par Gemini pour chaque créa : l'« histoire » (style GenK) et le pseudo du faux tweet. */
/** Les accroches écrites à partir du prompt du moment (une par créa, toutes différentes). */
async function writeHooks(app: string, langue: string, n: number, consigne: string): Promise<string[]> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const { callGemini } = await import("@/lib/assistant/gemini");
  const prompt = `${PITCH[app] ?? app}
Écris ${n} accroches de pub TikTok/Reels, en langue « ${langue} », toutes différentes, courtes (max 90 caractères), sans emoji, ton naturel de créateur.
Consigne à suivre à la lettre : « ${consigne} »
Réponds par un tableau JSON de chaînes.`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.9 } });
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as unknown[];
    return list.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map((x) => x.trim().slice(0, 160)).slice(0, n);
  } catch { return []; }
}

async function writeTexts(app: string, langue: string, n: number, histoire: boolean, consigne?: string): Promise<{ histoire?: string; pseudo?: string }[]> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const { callGemini } = await import("@/lib/assistant/gemini");
  const prompt = `${PITCH[app] ?? app}
Écris ${n} textes de pub, en langue « ${langue} », différents les uns des autres. Pour chacun :
${histoire ? `- "histoire" : comme les pubs GenK, COURT, tout doit tenir sur un écran : 4 paragraphes de 1 phrase chacun (séparés par \n), 55 à 75 mots AU TOTAL, phrases simples et directes. Ton de révélation : « En 2023, une historienne de l'art a remarqué que… ». 1) le constat (on scrolle des heures sans rien retenir), 2) l'idée et l'app nommée, 3) ce qu'elle fait (une œuvre et son histoire en 2 minutes par jour), 4) « Elle s'appelle Artura, et elle est gratuite sur l'App Store. » (adapte le nom de l'app). Mets 3 à 5 groupes de mots clés entre *astérisques*. Pas d'emoji, pas de chiffre inventé.
` : ""}- "pseudo" : un pseudo de compte X drôle qui compare deux personnes (ex. « Génie>>>Elon M », « Vinci>>>Zuckerberg »).
${consigne ? `Consigne prioritaire, à suivre à la lettre : « ${consigne} »\n` : ""}Réponds par un tableau JSON d'objets.`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.9 } });
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as { histoire?: string; pseudo?: string }[];
    return Array.isArray(list) ? list.map((x) => ({ histoire: typeof x.histoire === "string" ? x.histoire.slice(0, 700) : undefined, pseudo: typeof x.pseudo === "string" ? x.pseudo.slice(0, 40) : undefined })) : [];
  } catch { return []; }
}

/**
 * Prépare N créas : tire au hasard accroche × mot × tableaux × musique, sans réutiliser un mot déjà sorti
 * pour l'app et la langue, et range chaque créa « en attente » de rendu dans gen_creas.
 */
export async function prepare(db: SupabaseClient, q: { app: string; format: string; langue: string; n: number; who: string; fonds?: string; musique?: string; voix?: string; son?: string; accroches?: string[]; texte?: RenderProps["texte"]; consigne?: string }) {
  const n = Math.max(1, Math.min(50, q.n));
  const consigne = q.consigne?.trim() || undefined;
  const [{ data: fmt }, { data: hooks }, { data: used }, { data: tableauxRaw }, { data: sons }, { data: captures }, { data: names }] = await Promise.all([
    db.from("ads_formats").select("id, recette").eq("id", q.format).single(),
    db.from("gen_hooks").select("id, code, texte").eq("app_slug", q.app).eq("langue", q.langue).eq("actif", true),
    db.from("gen_creas").select("mot, props").eq("app_slug", q.app).eq("langue", q.langue).neq("statut", "jetee"),
    db.from("ads_assets").select("id, meta").eq("type", "image").contains("tags", [q.fonds || "tableau"]),
    q.son ? db.from("ads_assets").select("id, meta").eq("type", "son").eq("id", q.son) : q.musique ? db.from("ads_assets").select("id, tags").eq("type", "son").contains("tags", [q.musique]).not("tags", "cs", "{extrait-remplace}").not("tags", "cs", "{muet}").not("tags", "cs", "{japonais}").not("tags", "cs", "{rejete}").not("tags", "cs", "{a-valider}") : db.from("ads_assets").select("id, tags").eq("type", "son").not("source", "is", null).not("tags", "cs", "{extrait-remplace}").not("tags", "cs", "{muet}").not("tags", "cs", "{japonais}").not("tags", "cs", "{rejete}").not("tags", "cs", "{a-valider}"),
    db.from("ads_assets").select("id").eq("app_slug", q.app).eq("type", "image").contains("tags", ["capture"]),
    db.from("gen_creas").select("nom").like("nom", `${code(q.app)}_${q.format}_%`),
  ]);
  // Les fonds : les photos gardées de la catégorie choisie (« Tableaux » par défaut), jamais les propositions pas encore validées.
  const fonds = (tableauxRaw ?? []).filter((t) => (t.meta as { statut?: string } | null)?.statut !== "proposee" && (q.fonds && q.fonds !== "tableau" ? true : (t.meta as { verifie?: boolean } | null)?.verifie === true));
  const recipe = fmt?.recette as Recipe | null;
  if (!recipe?.plans?.length) throw new Error("Ce format n'a pas encore de recette.");
  const needsHook = recipe.plans.some((p) => Object.values(p.textes ?? {}).includes("accroche"));
  // Un écran verrouillé qui fait défiler des œuvres prend leurs titres : pas de mot du jour.
  const needsWord = recipe.plans.some((p) => !p.oeuvres && Object.values(p.textes ?? {}).some((v) => v === "mot" || v === "definition"));
  // Un montage sur une catégorie de photos en prend une dizaine ; les autres plans, une chacun.
  const nbTableaux = recipe.plans.reduce((n, p) => n + (p.fond === "tableau" ? (p.style === "montage" ? p.oeuvres ?? 10 : 1) : 0), 0);
  const needsArt = recipe.plans.some((p) => p.fond === "oeuvre" || p.style === "homescreen" || (p.style === "montage" && p.fond !== "tableau"));
  const kinds = new Set(recipe.plans.flatMap((p) => Object.values(p.textes ?? {})));
  const { data: reactions } = recipe.plans.some((p) => p.fond === "reaction")
    ? await db.from("ads_assets").select("id, meta").contains("tags", [recipe.plans.find((p) => p.fond === "reaction")?.tag ?? "reaction"]).or(`app_slug.eq.${q.app},app_slug.is.null`)
    : { data: [] as { id: string; meta: unknown }[] };
  // Les photos de réaction encore « à valider » dans Photos ne servent pas.
  const reactionsOk = (reactions ?? []).filter((r) => (r.meta as { statut?: string } | null)?.statut !== "proposee");
  if (recipe.plans.some((p) => p.fond === "reaction" && !p.optionnel) && !reactionsOk.length) throw new Error("Aucune réaction : garde des photos dans Photos › Réactions (UGC), ou ajoute des vidéos dans Assets avec l'étiquette « reaction ».");
  const perCrea = Math.max(3, ...recipe.plans.map((p) => p.oeuvres ?? 0));
  // Un prompt donné à la génération : les accroches sont écrites pour lui.
  if (consigne && needsHook && !q.accroches?.length) {
    const ecrites = await writeHooks(q.app, q.langue, Math.min(n, 10), consigne);
    if (!ecrites.length) throw new Error("Accroches pas écrites, réessaie.");
    q = { ...q, accroches: ecrites };
  }
  if (needsHook && !hooks?.length && !q.accroches?.length) throw new Error("Aucune accroche active pour cette app et cette langue.");
  if (fonds.length < nbTableaux) throw new Error("Pas assez de photos dans cette catégorie de fonds.");
  if (recipe.son === "musique" && !sons?.length) throw new Error(q.musique ? `Aucune musique dans la catégorie « ${q.musique} ».` : "Aucune musique dans les assets : importe-les d'abord.");

  const taken = new Set((used ?? []).map((u) => (u.mot as string | null)?.toLowerCase()).filter(Boolean));
  const words = needsWord ? shuffle((await loadWords(db, q.app, q.langue)).filter((w) => !taken.has(w.lemma.toLowerCase()))) : [];
  if (needsWord && words.length < n) throw new Error(`Plus que ${words.length} mot(s) jamais sortis en ${q.langue}.`);
  const arts = needsArt ? await drawArtworks(db, q.app, q.langue, n, (used ?? []).map((u) => (u.props as { oeuvres?: { slug: string }[] })?.oeuvres?.[0]?.slug).filter((x): x is string => Boolean(x)), perCrea) : [];
  // Les accroches tournent : chacune revient le moins possible.
  // Accroches écrites pour une demande précise (« Nouvelle créa ») : elles passent avant celles de la liste.
  const hookOrder = q.accroches?.length ? q.accroches.map((t, i) => ({ id: null, code: `b${i + 1}`, texte: t })) : shuffle(hooks ?? []);
  // Un extrait de concurrent dont on a retrouvé l'original entier : on prend l'original.
  // Les favoris d'abord (tirés au hasard entre eux), puis les autres.
  const fav = (x: unknown) => ((x as { tags?: string[] }).tags ?? []).includes("favori");
  const sonOrder = [...shuffle((sons ?? []).filter(fav)), ...shuffle((sons ?? []).filter((x) => !fav(x)))].map((x) => { const o = (x as { meta?: { original_id?: string } }).meta?.original_id; return o ? { ...x, id: o } : x; });
  const version = new Map<string, number>();
  for (const r of names ?? []) {
    const m = /^(.*)_v(\d+)$/.exec(r.nom as string);
    if (m) version.set(m[1], Math.max(version.get(m[1]) ?? 0, Number(m[2])));
  }
  const textes = kinds.has("histoire") || kinds.has("pseudo") ? await writeTexts(q.app, q.langue, n, kinds.has("histoire"), consigne) : [];
  const reactOrder = shuffle(reactionsOk);
  // Voix-off : un texte par créa, dit par la voix ElevenLabs choisie ; l'audio est généré au rendu.
  const voixTextes = q.voix ? await (await import("@/lib/gen/voice")).writeVoiceScripts(PITCH[q.app] ?? q.app, q.langue, n, recipe.plans.reduce((s, p) => s + (p.optionnel ? 0 : p.duree), 0), Array.from({ length: n }, (_, i) => (hookOrder.length ? (hookOrder[i % hookOrder.length].texte as string) : null))) : [];
  if (q.voix && !voixTextes.length) throw new Error("Voix-off : textes pas écrits, réessaie.");
  const rows = [];
  const lot = crypto.randomUUID().slice(0, 8);
  for (let i = 0; i < n; i++) {
    const hook = hookOrder.length ? hookOrder[i % hookOrder.length] : null;
    const art = arts[i] ?? null;
    const word = art ? { lemma: art[0].titre, definition: art[0].texte } : words[i] ?? null;
    const pics = shuffle(fonds).slice(0, nbTableaux).map((t) => t.id as string);
    const son = sonOrder.length ? (sonOrder[i % sonOrder.length].id as string) : null;
    const capture = captures?.length ? (pick(captures).id as string) : null;
    const base = `${code(q.app)}_${q.format}_${hook?.code ?? "x"}_${q.langue}`;
    const v = (version.get(base) ?? 0) + 1;
    version.set(base, v);
    rows.push({
      id: crypto.randomUUID(), app_slug: q.app, format_id: q.format, nom: `${base}_v${v}`, langue: q.langue,
      hook_id: hook?.id ?? null, hook_texte: hook?.texte ?? null, mot: word?.lemma ?? null, mot_def: word?.definition ?? null,
      tableaux: pics, musique: son, statut: "en_attente", lot, created_by: q.who,
      props: { capture, ...(art ? { oeuvres: art } : {}), ...(textes[i] ?? {}), ...(reactOrder.length ? { reaction: reactOrder[i % reactOrder.length].id } : {}), ...(q.voix ? { voix: { id: q.voix, texte: voixTextes[i % voixTextes.length] } } : {}), ...(q.texte ? { texte: q.texte } : {}), ...(consigne ? { consigne } : {}) },
    });
  }
  const { error } = await db.from("gen_creas").insert(rows);
  if (error) throw new Error(error.message);
  return { lot, creas: rows.map((r) => ({ id: r.id, nom: r.nom })) };
}

const sign = async (db: SupabaseClient, ids: string[]) => {
  const { data } = await db.from("ads_assets").select("id, fichier").in("id", ids.length ? ids : ["-"]);
  const paths = (data ?? []).map((a) => a.fichier as string);
  const { data: urls } = paths.length ? await db.storage.from("creas").createSignedUrls(paths, 6 * 3600) : { data: [] };
  return new Map((data ?? []).map((a, i) => [a.id as string, urls?.[i]?.signedUrl ?? ""]));
};

/** Les données de rendu d'une créa : sa recette remplie, avec des liens signés (6 h) vers les fichiers. */
export async function renderProps(db: SupabaseClient, id: string): Promise<{ nom: string; props: RenderProps; idx: number[]; base: Plan[]; sources: SourceDemo[]; montage: PlanMontage[] | null }> {
  const { data: c } = await db.from("gen_creas").select("*").eq("id", id).single();
  if (!c) throw new Error("Créa introuvable.");
  const { data: fmt } = await db.from("ads_formats").select("recette").eq("id", c.format_id).single();
  const recipe = fmt?.recette as Recipe;
  const capture = (c.props as { capture?: string | null })?.capture ?? null;
  // Copie, et chemin de stockage retrouvé si un lien signé (périmé) a été enregistré à sa place.
  const oeuvres = ((c.props as { oeuvres?: ArtPick[] })?.oeuvres ?? []).map((o) => ({ ...o, image: /\/object\/sign\/creas\//.test(o.image) ? decodeURIComponent(o.image.split("/object/sign/creas/")[1].split("?")[0]) : o.image }));
  const needsApp = recipe.plans.some((p) => p.style === "homescreen" || p.style === "tweet");
  const cp = (c.props ?? {}) as { histoire?: string; pseudo?: string; reaction?: string; voix?: { id: string; texte: string }; points?: string[]; outro?: { texte?: string; sous?: string } | false };
  const lg = c.langue.slice(0, 2);
  // La voix-off est générée une seule fois par texte et par voix (le fichier porte leur empreinte).
  const voixPath = cp.voix?.id && cp.voix.texte?.trim() ? await (await import("@/lib/gen/voice")).speak(db, { voix: cp.voix.id, texte: cp.voix.texte.trim() }) : null;
  const { data: voixUrl } = voixPath ? await db.storage.from("creas").createSignedUrl(voixPath, 6 * 3600) : { data: null };
  const [icon, { data: appRow }] = needsApp || cp.outro !== false ? await Promise.all([appIcon(db, c.app_slug), db.from("apps").select("name").eq("slug", c.app_slug).maybeSingle()]) : [null, { data: null }];
  const { data: iconUrl } = icon ? await db.storage.from("creas").createSignedUrl(icon, 6 * 3600) : { data: null };
  // Écran d'accueil réel : la capture d'un vrai iPhone de l'app (dans la langue de la créa si on l'a), widget repéré dedans.
  const plaque = recipe.plans.some((p) => p.style === "homescreen") ? await plaqueAccueil(db, c.app_slug, lg) : null;
  const { data: artUrls } = oeuvres.length ? await db.storage.from("creas").createSignedUrls(oeuvres.map((o) => o.image), 6 * 3600) : { data: [] };
  for (const [i, o] of oeuvres.entries()) o.image = artUrls?.[i]?.signedUrl ?? o.image;
  const urls = await sign(db, [...c.tableaux, ...(c.musique ? [c.musique] : []), ...(capture ? [capture] : []), ...(cp.reaction ? [cp.reaction] : [])]);
  const { data: reactRow } = cp.reaction ? await db.from("ads_assets").select("type").eq("id", cp.reaction).maybeSingle() : { data: null };
  const fill = { accroche: c.hook_texte ?? "", mot: c.mot ?? "", definition: c.mot_def ?? "", cta: CTA[c.langue.slice(0, 2)] ?? CTA.en, histoire: cp.histoire ?? "", pseudo: cp.pseudo ?? "" } as Record<string, string>;
  // La vraie app filmée sur le simulateur, dans la langue de la créa (la plus récente).
  let clip: string | null = null;
  let clipFil: string | null = null;
  // Les passages découpés par l'IA dans chaque vidéo : la démo montre celui qui colle à ce que dit la créa.
  const candidats: Candidat[] = [];
  const recSources: { id: string; fichier: string; kind: "ecran" | "irl"; nom: string; secondes: number | null; moments: Moment[] }[] = [];
  if (recipe.plans.some((p) => p.fond === "enregistrement")) {
    const { data: recs } = await db.from("ads_assets").select("id, fichier, tags, meta").eq("app_slug", c.app_slug).eq("type", "video").contains("tags", ["enregistrement"]).order("created_at", { ascending: false }).limit(60);
    const lang = (r: { tags: unknown }, exact: boolean) => (r.tags as string[]).some((t) => (exact ? t === c.langue : t.slice(0, 2) === c.langue.slice(0, 2)));
    // Tous les enregistrements de la langue (plusieurs cours, chacun sur une œuvre différente, et le fil).
    const all = (recs ?? []).filter((r) => lang(r, true));
    const mine = all.length ? all : (recs ?? []).filter((r) => lang(r, false));
    const cours = mine.filter((r) => !(r.tags as string[]).includes("fil"));
    const fils = mine.filter((r) => (r.tags as string[]).includes("fil"));
    const want = (c.props as { moment?: { src: string } } | null)?.moment?.src;
    const byId = (src: string | undefined) => mine.find((r) => `rec:${r.id}` === src);
    const rec = (want && byId(want) && !(byId(want)!.tags as string[]).includes("fil") ? byId(want) : null) ?? cours[Math.floor(seed(c.id, 17) * cours.length)];
    const recFil = (want && byId(want) && (byId(want)!.tags as string[]).includes("fil") ? byId(want) : null) ?? fils[0];
    if (rec) clip = (await db.storage.from("creas").createSignedUrl(rec.fichier as string, 6 * 3600)).data?.signedUrl ?? null;
    if (recFil) clipFil = (await db.storage.from("creas").createSignedUrl(recFil.fichier as string, 6 * 3600)).data?.signedUrl ?? null;
    for (const r of mine) for (const m of (r.meta as { moments?: Moment[] } | null)?.moments ?? []) candidats.push({ ...m, src: `rec:${r.id}`, fil: (r.tags as string[]).includes("fil") });
    recSources.push(...mine.map((r) => ({ id: `rec:${r.id}`, fichier: r.fichier as string, kind: "ecran" as const, nom: (r.tags as string[]).includes("fil") ? "Écran · fil" : `Écran · cours ${mine.indexOf(r) + 1}`, secondes: (r.meta as { secondes?: number } | null)?.secondes ?? null, moments: ((r.meta as { moments?: Moment[] } | null)?.moments ?? []) })));
  }
  // Démos filmées à la main (déposées dans le Générateur) : utilisées dès qu'il y en a dans la langue.
  let filmee: { url: string; secondes: number | null } | null = null;
  if (recipe.plans.some((p) => p.style === "demo")) {
    // Seulement les démos filmées dans la langue de la créa (l'IA lit la langue de l'app à l'écran).
    const { data: fvAll } = await db.from("ads_assets").select("id, fichier, meta").eq("app_slug", c.app_slug).eq("type", "video").contains("tags", ["demo-filmee"]).order("created_at");
    // Les démos filmées dans la langue de la créa d'abord ; s'il n'y en a pas, les autres (la musique couvre le son).
    const fvLg = (fvAll ?? []).filter((v) => (v.meta as { langue?: string } | null)?.langue?.slice(0, 2) === c.langue.slice(0, 2));
    const fv = fvLg.length ? fvLg : fvAll ?? [];
    recSources.push(...fv.map((v, i) => ({ id: `filmee:${v.id}`, fichier: v.fichier as string, kind: "irl" as const, nom: `IRL · ${i + 1}`, secondes: (v.meta as { secondes?: number } | null)?.secondes ?? null, moments: ((v.meta as { moments?: Moment[] } | null)?.moments ?? []) })));
    // Écran ou IRL : à peu près 4 créas sur 10 prennent la démo filmée IRL (toujours s'il n'y a pas d'enregistrement d'écran).
    const cm0 = (c.props as { moment?: { src: string } } | null)?.moment;
    const irl = fv.length > 0 && (!clip || (cm0 ? cm0.src.startsWith("filmee:") : seed(c.id, 21) < 0.4));
    if (irl) candidats.splice(0, candidats.length);
    if (irl) for (const v of fv) for (const m of (v.meta as { moments?: Moment[] } | null)?.moments ?? []) candidats.push({ ...m, src: `filmee:${v.id}` });
    const cm = (c.props as { moment?: { src: string } } | null)?.moment;
    if (irl) {
      const pick = (cm?.src.startsWith("filmee:") && fv.find((v) => `filmee:${v.id}` === cm.src)) || fv[Math.floor(seed(c.id, 11) * fv.length)];
      const { data: u } = await db.storage.from("creas").createSignedUrl(pick.fichier as string, 6 * 3600);
      if (u?.signedUrl) filmee = { url: u.signedUrl, secondes: (pick.meta as { secondes?: number } | null)?.secondes ?? null };
    }
  }
  // La mise en scène de la démo et ses phrases changent d'une créa à l'autre (choix stable, modifiable à la main).
  const cpd = c.props as { demo?: (typeof DEMOS)[number]; moment?: Candidat };
  const pool = POINTS[c.app_slug]?.[lg] ?? POINTS[c.app_slug]?.en ?? [];
  let points = cp.points ?? pickN(pool, 3, c.id);
  // Le passage qui illustre l'accroche, choisi une fois par l'IA puis gardé avec la créa (modifiable).
  const demoPlan = recipe.plans.find((p) => p.style === "demo");
  let moment: Candidat | null = cpd.moment ?? null;
  if (!moment && demoPlan && candidats.length) {
    moment = await choisirMoment([c.hook_texte, ...points].filter(Boolean).join(" · "), candidats, demoPlan.duree);
    if (moment) await db.from("gen_creas").update({ props: { ...(c.props ?? {}), moment } }).eq("id", c.id);
  }
  if (moment?.src.startsWith("filmee:") && !filmee) moment = null;
  if (moment?.src.startsWith("rec:") && !candidats.some((k) => k.src === moment!.src)) moment = null;
  if (moment && !moment.src.startsWith("filmee:")) { if (moment.fil) clip = clipFil; clipFil = null; }
  // Plus de maquette d'iPhone : l'enregistrement d'écran brut, ou la démo filmée IRL.
  const auto = filmee && (!clip || moment?.src.startsWith("filmee:")) ? "filmee" : "ecran";
  // Démo « écran » : jusqu'à 3 passages différents du même enregistrement, dans l'ordre.
  const srcRec = recSources.find((r) => r.id === moment?.src) ?? recSources.find((r) => r.kind === "ecran");
  const seqMoments = srcRec ? [...(moment ? [moment] : []), ...srcRec.moments.filter((m) => !moment || Math.abs(m.debut - moment.debut) > 1.5)].slice(0, 3).sort((a, b) => a.debut - b.debut) : [];
  const sequences = seqMoments.length ? seqMoments.map((m) => m.debut) : null;
  // Les phrases de la démo décrivent ce qu'on voit vraiment à l'écran, passage par passage (écrites une fois, gardées).
  let legendes = (c.props as { legendes?: string[] })?.legendes ?? null;
  if (!cp.points && !legendes && seqMoments.length) {
    legendes = await legendesDemo(c.app_slug, c.langue, (auto === "filmee" && moment ? [moment] : seqMoments).map((m) => m.quoi));
    if (legendes?.length) await db.from("gen_creas").update({ props: { ...(c.props ?? {}), ...(moment ? { moment } : {}), legendes } }).eq("id", c.id);
  }
  const variante = cpd.demo && DEMOS.includes(cpd.demo) && (cpd.demo !== "filmee" || filmee) ? cpd.demo : auto;
  if (!cp.points && legendes?.length) points = legendes;
  const durees = (c.props as { durees?: Record<string, number> })?.durees ?? {};
  let t = 0;
  const plans: Plan[] = [];
  const planIdx: number[] = [];
  for (const [pi, p] of recipe.plans.entries()) {
    if (p.fond === "capture" && !capture) { if (p.optionnel) continue; }
    if (p.fond === "reaction" && !cp.reaction) { if (p.optionnel) continue; throw new Error("Pas de réaction pour cette créa."); }
    if (p.fond === "enregistrement" && !clip && !filmee) { if (p.optionnel) continue; throw new Error(`Pas encore d'enregistrement de l'app en ${c.langue} : Assets › Enregistrer l'app.`); }
    // Montage sur une catégorie de photos : il prend ses photos à la suite.
    const photos = p.style === "montage" && p.fond === "tableau" ? c.tableaux.slice(t, (t += p.oeuvres ?? 10)).map((id: string) => ({ image: urls.get(id) ?? "", titre: "", sous_titre: "", texte: "" })).filter((o: { image: string }) => o.image) : null;
    const url = photos ? photos[0]?.image : p.fond === "reaction" ? urls.get(cp.reaction!) : p.fond === "tableau" ? urls.get(c.tableaux[t++]) : p.fond === "oeuvre" || p.fond === "enregistrement" ? oeuvres[0]?.image : p.fond === "capture" && capture ? urls.get(capture) : undefined;
    planIdx.push(pi);
    plans.push({
      style: p.style, duree: durees[pi] ?? p.duree, anim: p.anim,
      fond: url ? { type: p.fond === "reaction" && reactRow?.type === "video" ? "video" : "image", url } : { type: "couleur", couleur: "#111" },
      ...(p.look ? { look: p.look } : {}), ...(p.bulle ? { bulle: true } : {}), ...(p.position ? { position: p.position } : {}),
      ...(p.style === "tweet" ? { pseudo: fill.pseudo || appRow?.name || c.app_slug, icone: iconUrl?.signedUrl ?? null } : {}),
      textes: Object.fromEntries(Object.entries(p.textes ?? {}).map(([k, v]) => [k, fill[v] ?? ""])),
      ...(photos ? { oeuvres: photos } : p.style === "montage" ? { oeuvres: oeuvres.map((o) => ({ image: o.image, titre: o.titre, sous_titre: [o.artiste, o.annee].filter(Boolean).join(" · "), texte: o.texte })) } : {}),
      ...(p.style === "demo" && (clip || filmee) ? { video: clip ?? filmee?.url ?? "", fil: clipFil, variante, ...(variante === "ecran" && sequences ? { sequences } : {}), debut: moment && !moment.src.startsWith("filmee:") ? moment.debut : variante === "zoom" ? 0.6 : MOMENTS[Math.floor(seed(c.id, 3) * MOMENTS.length)], points, ...(variante === "filmee" && filmee ? { filmee: filmee.url, filmee_debut: moment?.src.startsWith("filmee:") ? moment.debut : filmee.secondes ? Math.round(seed(c.id, 13) * Math.max(0, filmee.secondes - (durees[pi] ?? p.duree) - 1) * 10) / 10 : 0 } : {}) } : {}),
      ...(p.style === "story" ? { oeuvres: oeuvres.slice(0, p.oeuvres ?? 6).map((o) => ({ image: o.image, titre: o.titre, sous_titre: "", texte: "" })) } : {}),
      ...(p.style === "lockscreen" && p.oeuvres ? { oeuvres: oeuvres.slice(0, p.oeuvres).map((o) => ({ image: o.image, titre: o.titre, sous_titre: [o.artiste, o.annee].filter(Boolean).join(", "), texte: o.texte })) } : {}),
      ...(p.style === "homescreen" ? {
        oeuvres: oeuvres.map((o) => ({ image: o.image, titre: o.titre, sous_titre: [o.artiste, o.annee].filter(Boolean).join(" · "), texte: o.texte })),
        jours: weekdays(c.langue, Math.max(1, oeuvres.length)),
        app: { nom: appRow?.name ?? c.app_slug, icone: iconUrl?.signedUrl ?? null, widget: WIDGET[c.langue.slice(0, 2)] ?? WIDGET.en },
        ...(plaque ? { plaque } : {}),
      } : {}),
    });
  }
  // Chaque texte reste à l'écran au moins le temps d'être lu (sauf durée choisie à la main).
  for (const [i, pl] of plans.entries()) {
    if (durees[planIdx[i]] != null) continue;
    const txt = Object.entries(pl.textes).filter(([k]) => k !== "pseudo").map(([, v]) => v).join(" ");
    const need = pl.style === "story" ? Math.min(16, lecture(txt) * 0.55 + 2) : pl.style === "demo" ? (pl.points ?? []).reduce((s, x) => s + lecture(x), 0) : pl.style === "montage" ? lecture(txt) + 1 : lecture(txt);
    if (need > pl.duree) pl.duree = Math.round(need * 10) / 10;
  }
  // Outro : toujours, sauf si la créa l'a retirée.
  if (cp.outro !== false && !plans.some((p) => p.style === "outro")) {
    const nom = appRow?.name ?? c.app_slug;
    const [t0, s0] = OUTRO[c.app_slug]?.[lg] ?? OUTRO[c.app_slug]?.en ?? (OUTRO_ANY[lg] ?? OUTRO_ANY.en).map((x) => x.replace("{app}", nom)) as [string, string];
    const texte = cp.outro?.texte || t0;
    const last = [...plans].reverse().find((p) => p.fond.type === "image");
    // Sans œuvre dans la créa (réaction, doomscroll), on prend 9 tableaux du dépôt pour le fond animé de la fin.
    let fondFin = oeuvres.slice(0, 9).map((o) => o.image);
    if (fondFin.length < 6) {
      const { data: liste } = await db.storage.from("creas").list(`assets/${c.app_slug}/oeuvres`, { limit: 200 });
      const noms = (liste ?? []).filter((x) => x.name.endsWith(".jpg")).sort((a, b) => seed(c.id + a.name, 5) - seed(c.id + b.name, 5)).slice(0, 9);
      const { data: su } = noms.length ? await db.storage.from("creas").createSignedUrls(noms.map((x) => `assets/${c.app_slug}/oeuvres/${x.name}`), 6 * 3600) : { data: [] };
      fondFin = [...fondFin, ...(su ?? []).map((x) => x.signedUrl).filter((x): x is string => Boolean(x))].slice(0, 9);
    }
    plans.push({ style: "outro", oeuvres: fondFin.map((image) => ({ image, titre: "", sous_titre: "", texte: "" })), duree: Math.round(Math.max(3.4, lecture(texte)) * 10) / 10, anim: "aucune", fond: last?.fond ?? (oeuvres[0] ? { type: "image", url: oeuvres[0].image } : { type: "couleur", couleur: "#111" }), textes: { texte, sous: cp.outro?.sous ?? s0 }, app: { nom, icone: iconUrl?.signedUrl ?? null, widget: "" } });
  }
  // Sources proposées dans l'éditeur (liens signés) et montage fait à la main.
  const { data: srcUrls } = recSources.length ? await db.storage.from("creas").createSignedUrls(recSources.map((r) => r.fichier), 6 * 3600) : { data: [] };
  const sources: SourceDemo[] = recSources.map((r, i) => ({ id: r.id, kind: r.kind, nom: r.nom, url: srcUrls?.[i]?.signedUrl ?? "", secondes: r.secondes })).filter((x) => x.url);
  const base = plans.slice();
  const montage = (c.props as { montage?: PlanMontage[] })?.montage;
  const finaux = appliquerMontage(base, montage, sources);
  return { nom: c.nom, base, sources, montage: montage ?? null, props: { langue: c.langue, date: lockDate(c.langue), heure: needsApp || recipe.plans.some((p) => p.style === "montage") ? "9:41" : "06:00", musique: c.musique ? urls.get(c.musique) ?? null : null, voix: voixUrl?.signedUrl ?? null, plans: finaux, texte: (c.props as { texte?: RenderProps["texte"] })?.texte }, idx: planIdx };
}
