import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import { gh, repoOf } from "@/lib/dev/scan";

/**
 * Sources du générateur de créas, en lecture seule :
 * - tableaux du domaine public (CC0) : Metropolitan Museum Open Access et Art Institute of Chicago ;
 * - musiques classiques du domaine public ou CC0 (enregistrements Musopen hébergés sur Wikimedia Commons) ;
 * - mots de Bovary, lus dans le dépôt de l'app (content/<langue>/pilot_words.json).
 * Tout est rangé dans les assets (stockage « creas »), avec la source et la licence.
 */
const UA = { "User-Agent": "QG-Vik/1.0 (outil interne)" };
export const THEMES = ["woman reading", "window", "bed", "interior", "letter"];

type Found = { source: string; titre: string; artiste: string | null; musee: string; lien: string; image: string; theme: string };

async function metSearch(theme: string, max: number): Promise<Found[]> {
  const s = (await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&departmentId=11&q=${encodeURIComponent(theme)}`, { headers: UA, cache: "no-store" }).then((r) => r.json()).catch(() => ({}))) as { objectIDs?: number[] };
  const out: Found[] = [];
  for (const id of (s.objectIDs ?? []).slice(0, max * 3)) {
    if (out.length >= max) break;
    const o = (await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, { headers: UA, cache: "no-store" }).then((r) => r.json()).catch(() => null)) as { isPublicDomain?: boolean; primaryImage?: string; title?: string; artistDisplayName?: string; objectURL?: string; classification?: string } | null;
    if (!o?.isPublicDomain || !o.primaryImage || (o.classification && !/painting/i.test(o.classification))) continue;
    out.push({ source: `met:${id}`, titre: o.title ?? "", artiste: o.artistDisplayName || null, musee: "Metropolitan Museum of Art", lien: o.objectURL ?? `https://www.metmuseum.org/art/collection/search/${id}`, image: o.primaryImage, theme });
  }
  return out;
}

async function aicSearch(theme: string, max: number): Promise<Found[]> {
  const q = new URLSearchParams({ q: theme, limit: "60", fields: "id,title,artist_title,image_id,is_public_domain,artwork_type_title,thumbnail" });
  q.set("query[term][is_public_domain]", "true");
  const s = (await fetch(`https://api.artic.edu/api/v1/artworks/search?${q}`, { headers: UA, cache: "no-store" }).then((r) => r.json()).catch(() => ({}))) as { data?: { id: number; title: string; artist_title: string | null; image_id: string | null; is_public_domain: boolean; artwork_type_title?: string; thumbnail?: { width?: number; height?: number } | null }[] };
  // Peintures seulement, les formats verticaux d'abord (moins de recadrage en 9:16).
  const ratio = (a: { thumbnail?: { width?: number; height?: number } | null }) => (a.thumbnail?.height ?? 1) / (a.thumbnail?.width ?? 1);
  return (s.data ?? [])
    .filter((a) => a.is_public_domain && a.image_id && /painting/i.test(a.artwork_type_title ?? ""))
    .sort((a, b) => ratio(b) - ratio(a))
    .slice(0, max)
    .map((a) => ({ source: `aic:${a.id}`, titre: a.title, artiste: a.artist_title, musee: "Art Institute of Chicago", lien: `https://www.artic.edu/artworks/${a.id}`, image: `https://www.artic.edu/iiif/2/${a.image_id}/full/1686,/0/default.jpg`, theme }));
}

/**
 * Meta refuse la nudité et la violence, même dans la peinture classique : Gemini regarde chaque tableau.
 * Renvoie null si la vérification n'a pas pu se faire (le tableau reste alors hors tirage).
 */
export async function adSafe(buf: Buffer, mime: string): Promise<{ ok: boolean; raison: string } | null> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) return null;
  const res = await callGemini(key, "generateContent", {
    contents: [{ role: "user", parts: [
      { text: "Ce tableau va servir de fond à une publicité Facebook / Instagram. Les règles de Meta refusent : toute nudité ou seins / fesses visibles (même en peinture classique), poses suggestives, violence, sang, armes pointées, mort. Réponds en JSON : {\"ok\": true|false, \"raison\": \"quelques mots\"}. ok = false au moindre doute." },
      { inlineData: { mimeType: mime, data: buf.toString("base64") } },
    ] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  }).catch(() => null);
  if (!res?.ok) return null;
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const v = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "") as { ok?: unknown; raison?: unknown };
    return { ok: v.ok === true, raison: String(v.raison ?? "") };
  } catch {
    return null;
  }
}

/** Vérifie les tableaux déjà importés qui ne l'ont pas été : ceux refusés sont supprimés. */
async function checkExisting(db: SupabaseClient) {
  const { data } = await db.from("ads_assets").select("id, fichier, meta").contains("tags", ["tableau"]).is("meta->verifie", null).limit(40);
  let retires = 0;
  for (const a of data ?? []) {
    const { data: blob } = await db.storage.from("creas").download(a.fichier as string);
    if (!blob) continue;
    const v = await adSafe(Buffer.from(await blob.arrayBuffer()), blob.type || "image/jpeg");
    if (!v) continue;
    if (!v.ok) {
      await db.storage.from("creas").remove([a.fichier as string]);
      await db.from("ads_assets").delete().eq("id", a.id);
      retires++;
    } else await db.from("ads_assets").update({ meta: { ...(a.meta as object), verifie: true } }).eq("id", a.id);
  }
  return retires;
}

/** Importe des tableaux CC0 par thèmes dans les assets communs (étiquette « tableau »). Ignore ceux déjà importés. */
export async function importPaintings(db: SupabaseClient, opts: { themes?: string[]; parTheme?: number; who: string }) {
  const retires = await checkExisting(db);
  const themes = opts.themes?.length ? opts.themes : THEMES;
  const per = Math.min(10, opts.parTheme ?? 4);
  // Le Met répond mal depuis certains serveurs : l'Art Institute complète ce qui manque.
  const found = (await Promise.all(themes.map(async (t) => {
    const met = await metSearch(t, Math.ceil(per / 2)).catch(() => []);
    return [...met, ...(await aicSearch(t, per - met.length))];
  }))).flat();
  const { data: known } = await db.from("ads_assets").select("source").in("source", found.map((f) => f.source));
  const have = new Set((known ?? []).map((k) => k.source as string));
  let added = 0;
  let refuses = 0;
  for (const f of found) {
    if (have.has(f.source)) continue;
    have.add(f.source);
    const res = await fetch(f.image, { headers: UA, cache: "no-store" }).catch(() => null);
    const type = res?.headers.get("content-type") ?? "";
    if (!res?.ok || !type.startsWith("image/")) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 15_000_000) continue;
    const safe = await adSafe(buf, type);
    if (safe && !safe.ok) { refuses++; continue; }
    const id = crypto.randomUUID();
    const path = `assets/commun/tableaux/${id}.jpg`;
    const { error } = await db.storage.from("creas").upload(path, buf, { contentType: type });
    if (error) continue;
    const { error: e2 } = await db.from("ads_assets").insert({ id, app_slug: null, type: "image", nom: [f.titre, f.artiste].filter(Boolean).join(" — ").slice(0, 160), fichier: path, taille: buf.length, tags: ["tableau", f.theme.replace(/\s+/g, "-")], formats: [], source: f.source, licence: "CC0 / domaine public", meta: { musee: f.musee, lien: f.lien, artiste: f.artiste, titre: f.titre, theme: f.theme, ...(safe ? { verifie: true } : {}) }, created_by: opts.who });
    if (!e2) added++;
  }
  return { trouves: found.length, ajoutes: added, refuses: refuses + retires };
}

const PIECES = ["Gymnopedie Musopen", "Nocturne Chopin Musopen", "Clair de lune Musopen", "Traumerei Schumann Musopen", "Air Bach Musopen", "Moonlight Sonata Musopen", "Arabesque Debussy Musopen"];

/** Importe des musiques classiques douces du domaine public / CC0 depuis Wikimedia Commons, dans les assets communs (Sons). */
export async function importMusic(db: SupabaseClient, opts: { who: string; max?: number }) {
  const api = (p: Record<string, string>) => fetch(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ format: "json", origin: "*", ...p })}`, { headers: UA, cache: "no-store" }).then((r) => r.json());
  let added = 0;
  const max = opts.max ?? 6;
  for (const q of PIECES) {
    if (added >= max) break;
    const s = (await api({ action: "query", list: "search", srnamespace: "6", srlimit: "5", srsearch: q }).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
    for (const hit of s.query?.search ?? []) {
      if (!/\.(ogg|oga|flac|mp3|wav)$/i.test(hit.title)) continue;
      const source = `commons:${hit.title}`;
      const { data: known } = await db.from("ads_assets").select("id").eq("source", source).maybeSingle();
      if (known) continue;
      const info = (await api({ action: "query", titles: hit.title, prop: "imageinfo|videoinfo", iiprop: "url|size|extmetadata", viprop: "derivatives" }).catch(() => ({}))) as { query?: { pages?: Record<string, { imageinfo?: { url: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[]; videoinfo?: { derivatives?: { src: string; type: string }[] }[] }> } };
      const page = Object.values(info.query?.pages ?? {})[0];
      const ii = page?.imageinfo?.[0];
      const licence = ii?.extmetadata?.LicenseShortName?.value ?? "";
      if (!ii || !/public domain|cc0|pd/i.test(licence)) continue;
      const mp3 = page?.videoinfo?.[0]?.derivatives?.find((d) => /mpeg|mp3/.test(d.type))?.src ?? (/\.mp3$/i.test(ii.url) ? ii.url : null);
      const url = mp3 ?? (/\.(ogg|oga)$/i.test(ii.url) ? ii.url : null);
      if (!url) continue;
      const res = await fetch(url, { headers: UA, cache: "no-store" }).catch(() => null);
      if (!res?.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 20_000_000) continue;
      const ext = mp3 ? "mp3" : "ogg";
      const id = crypto.randomUUID();
      const path = `assets/commun/sons/${id}.${ext}`;
      const { error } = await db.storage.from("creas").upload(path, buf, { contentType: ext === "mp3" ? "audio/mpeg" : "audio/ogg" });
      if (error) continue;
      const artiste = (ii.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim() || null;
      const nom = hit.title.replace(/^File:/, "").replace(/\.[^.]+$/, "").replace(/_/g, " ").slice(0, 160);
      await db.from("ads_assets").insert({ id, app_slug: null, type: "son", nom, fichier: path, taille: buf.length, tags: ["classique", "musopen"], formats: [], source, licence, meta: { lien: ii.descriptionurl, artiste, hebergeur: "Wikimedia Commons" }, created_by: opts.who });
      added++;
      break;
    }
  }
  return { ajoutes: added };
}

export type Word = { lemma: string; definition: string; part_of_speech?: string; level?: number };

/** Les mots de Bovary dans une langue, lus dans le dépôt de l'app. */
export async function loadWords(db: SupabaseClient, app: string, langue: string): Promise<Word[]> {
  const { data } = await db.from("dev_app_settings").select("repo").eq("app_slug", app).maybeSingle();
  const repo = repoOf(data?.repo) ?? (app === "bovary" ? "adrienmrtn/Vocabulary" : null);
  if (!repo) throw new Error(`Pas de dépôt pour ${app}.`);
  const raw = await gh<string>(`/repos/${repo}/contents/content/${encodeURIComponent(langue)}/pilot_words.json`, true);
  return (JSON.parse(raw) as Word[]).filter((w) => w.lemma && w.definition);
}

/** Un CSV simple (guillemets doublés pris en charge). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  return rest.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export type CatalogArtwork = { slug: string; title: string; artist: string; year: string; large: string; thumb: string };

async function appRepo(db: SupabaseClient, app: string) {
  const { data } = await db.from("dev_app_settings").select("repo").eq("app_slug", app).maybeSingle();
  const repo = repoOf(data?.repo);
  if (!repo) throw new Error(`Pas de dépôt pour ${app}.`);
  return repo;
}

/** Le catalogue d'œuvres d'Artura (catalog/images_manifest.csv du dépôt) : domaine public, peintures et dessins seulement. */
export async function loadArtworks(db: SupabaseClient, app: string): Promise<{ repo: string; list: CatalogArtwork[] }> {
  const repo = await appRepo(db, app);
  const csv = await gh<string>(`/repos/${repo}/contents/catalog/images_manifest.csv`, true);
  const list = parseCsv(csv)
    .filter((r) => r.slug && r.large_url && /public domain|cc0|pd/i.test(r.license ?? "") && (r.kind ?? "2d") === "2d")
    .map((r) => ({ slug: r.slug, title: r.title, artist: r.artist, year: r.year, large: r.large_url, thumb: r.thumb_url || r.large_url }));
  return { repo, list };
}

/** L'accroche courte (teaser) d'une œuvre, lue dans sa leçon. Null si la leçon n'existe pas. */
export async function artworkTeaser(repo: string, slug: string): Promise<string | null> {
  const raw = await gh<string>(`/repos/${repo}/contents/catalog/lessons/${encodeURIComponent(slug)}.json`, true).catch(() => null);
  if (!raw) return null;
  try { return (JSON.parse(raw) as { teaser?: string }).teaser ?? null; } catch { return null; }
}

/** Traduit titres et accroches dans la langue de la créa (titre d'usage : « La Nuit étoilée »). En anglais, rien à faire. */
export async function translateArtworks(items: { slug: string; title: string; artist: string; teaser: string }[], langue: string) {
  const same = new Map(items.map((i) => [i.slug, { titre: i.title, texte: i.teaser }]));
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (langue.startsWith("en") || !key || !items.length) return same;
  const res = await callGemini(key, "generateContent", {
    contents: [{ role: "user", parts: [{ text: `Traduis pour un widget d'app d'art, en langue « ${langue} ». Pour chaque œuvre : "titre" = le titre sous lequel l'œuvre est connue dans cette langue ; "texte" = l'accroche traduite naturellement, moins de 100 caractères, sans guillemets. Réponds par un tableau JSON [{"slug","titre","texte"}].\n${JSON.stringify(items.map(({ slug, title, artist, teaser }) => ({ slug, title, artist, teaser })))}` }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
  }).catch(() => null);
  const out = (await res?.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "[]") as { slug: string; titre: string; texte: string }[];
    for (const t of list) if (same.has(t.slug) && t.titre && t.texte) same.set(t.slug, { titre: t.titre, texte: t.texte });
  } catch { /* on garde l'anglais */ }
  return same;
}

/** L'icône de l'app, copiée une fois depuis son dépôt dans les assets (étiquette « icone »). */
export async function appIcon(db: SupabaseClient, app: string): Promise<string | null> {
  const { data: have } = await db.from("ads_assets").select("fichier").eq("app_slug", app).contains("tags", ["icone"]).limit(1).maybeSingle();
  if (have?.fichier) return have.fichier as string;
  const repo = await appRepo(db, app).catch(() => null);
  if (!repo) return null;
  const dir = await gh<{ name: string; path: string; size: number }[]>(`/repos/${repo}/contents/${encodeURIComponent(app.charAt(0).toUpperCase() + app.slice(1))}/Assets.xcassets/AppIcon.appiconset`).catch(() => []);
  const png = dir.filter((f) => /\.png$/i.test(f.name)).sort((a, b) => b.size - a.size)[0];
  if (!png) return null;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${png.path.split("/").map(encodeURIComponent).join("/")}`, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github.raw" }, cache: "no-store" });
  if (!res.ok) return null;
  const path = `assets/${app}/icone.png`;
  const { error } = await db.storage.from("creas").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: "image/png", upsert: true });
  if (error) return null;
  await db.from("ads_assets").insert({ id: crypto.randomUUID(), app_slug: app, type: "image", nom: "Icône de l'app", fichier: path, tags: ["icone"], formats: [], source: `repo:${repo}:icone`, meta: {}, created_by: "qg" });
  return path;
}
