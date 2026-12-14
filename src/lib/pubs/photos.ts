import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";

/**
 * Bibliothèque photo des pubs, à partir de Pinterest uniquement (lecture seule, via Apify) :
 * - on range des photos exemples dans une catégorie (liens d'épingles, ou envoi direct depuis le QG) ;
 * - l'IA décrit leur style commun et en tire des recherches Pinterest ;
 * - « similaires » : Apify cherche sur Pinterest, l'IA ne garde que le même style, sans nu ni violence (règles Meta),
 *   et les photos arrivent « proposées » : un membre les garde ou les rejette.
 * Les photos Pinterest appartiennent à leurs auteurs : elles sont marquées « droits à vérifier ».
 */
const ACTOR = "epctex~pinterest-scraper";
const LICENCE = "Pinterest : droits à vérifier";
const UA = { "User-Agent": "QG-Vik/1.0 (outil interne)" };

type Obj = Record<string, unknown>;
type Pin = { key: string; url: string; lien: string | null; auteur: string | null; titre: string | null };

function images(o: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 4 || !o) return out;
  if (typeof o === "string") {
    if (/^https:\/\/i\.pinimg\.com\//.test(o) && /\.(jpe?g|png|webp)$/i.test(o.split("?")[0])) out.push(o);
    return out;
  }
  if (Array.isArray(o)) { for (const x of o.slice(0, 20)) images(x, depth + 1, out); return out; }
  if (typeof o === "object") for (const [k, v] of Object.entries(o as Obj)) if (!/avatar|profile|user|creator|pinner|board|logo|icon/i.test(k)) images(v, depth + 1, out);
  return out;
}
const size = (u: string) => (/\/originals\//.test(u) ? 9999 : Number(/\/(\d{2,4})x/.exec(u)?.[1] ?? 0));
const s = (...v: unknown[]) => (v.find((x) => typeof x === "string" && x.trim()) as string | undefined) ?? null;

async function apify(input: Obj): Promise<Obj[]> {
  const tok = (process.env.APIFY_TOKEN ?? "").trim();
  if (!tok) throw new Error("APIFY_TOKEN absente.");
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=240`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` }, body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`Apify : réponse ${res.status} (${(await res.text()).slice(0, 160)})`);
  return ((await res.json()) as unknown[]).filter((x): x is Obj => Boolean(x) && typeof x === "object");
}

function toPins(items: Obj[]): Pin[] {
  const out = new Map<string, Pin>();
  for (const it of items) {
    const url = images(it).sort((a, b) => size(b) - size(a))[0];
    if (!url) continue;
    const id = s(it.id, it.pinId) ?? url;
    const user = (it.pinner ?? it.user ?? it.creator) as Obj | undefined;
    out.set(id, { key: `pinterest:${id}`, url, lien: s(it.url, it.link, it.pinUrl) ?? (it.id ? `https://www.pinterest.com/pin/${it.id}/` : null), auteur: s(user?.fullName, user?.username, user?.name), titre: s(it.title, it.gridTitle, it.description, it.altText)?.slice(0, 160) ?? null });
  }
  return [...out.values()];
}

async function gemini(parts: unknown[]): Promise<Obj | null> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) return null;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json", temperature: 0.2 } }).catch(() => null);
  const out = (await res?.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try { return JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "") as Obj; } catch { return null; }
}

async function save(db: SupabaseClient, p: Pin, buf: Buffer, type: string, q: { categorie: string; app_slug: string | null; who: string }, meta: Obj) {
  const id = crypto.randomUUID();
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const path = `assets/${q.app_slug ?? "commun"}/photos/${id}.${ext}`;
  const { error } = await db.storage.from("creas").upload(path, buf, { contentType: type });
  if (error) return false;
  const { error: e2 } = await db.from("ads_assets").insert({ id, app_slug: q.app_slug, type: "image", nom: (p.titre || "Pinterest").slice(0, 160), fichier: path, taille: buf.length, tags: [q.categorie], formats: [], source: p.key, licence: LICENCE, meta: { lien: p.lien, auteur: p.auteur, origine: "pinterest", ...meta }, created_by: q.who });
  return !e2;
}

async function download(url: string) {
  const res = await fetch(url, { cache: "no-store", headers: UA }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/")) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length < 5_000 || buf.length > 15_000_000 ? null : { buf, type };
}

/** Range des épingles Pinterest (liens collés) comme exemples d'une catégorie. */
export async function addPins(db: SupabaseClient, q: { liens: string[]; categorie: string; app_slug: string | null; who: string }) {
  const urls = q.liens.filter((u) => /pinterest\.[a-z.]+\/pin\/|pin\.it\//.test(u)).slice(0, 30);
  if (!urls.length) throw new Error("Colle des liens d'épingles Pinterest (pinterest.com/pin/…).");
  const pins = toPins(await apify({ startUrls: urls, getDetails: true, maxItems: urls.length }));
  const { data: known } = await db.from("ads_assets").select("source").in("source", pins.map((p) => p.key).length ? pins.map((p) => p.key) : ["-"]);
  const have = new Set((known ?? []).map((k) => k.source as string));
  let ajoutees = 0;
  for (const p of pins) {
    if (have.has(p.key)) continue;
    const img = await download(p.url);
    if (img && (await save(db, p, img.buf, img.type, q, { exemple: true }))) ajoutees++;
  }
  return { trouvees: pins.length, ajoutees };
}

/** Décrit le style commun des photos gardées d'une catégorie et en tire des recherches Pinterest. */
export async function analyse(db: SupabaseClient, categorie: string) {
  const { data: rows } = await db.from("ads_assets").select("fichier, meta").eq("type", "image").contains("tags", [categorie]).order("created_at", { ascending: true }).limit(40);
  const kept = (rows ?? []).filter((r) => (r.meta as Obj)?.statut !== "proposee");
  const ex = [...kept.filter((r) => (r.meta as Obj)?.exemple), ...kept.filter((r) => !(r.meta as Obj)?.exemple)].slice(0, 6);
  if (!ex.length) throw new Error("Ajoute d'abord quelques photos exemples dans cette catégorie.");
  const parts: unknown[] = [{ text: "Voici des photos exemples d'une même catégorie, qui serviront de fonds à des pubs Instagram / Facebook pour des apps. Décris en français, en 2 phrases, ce qu'elles ont en commun (sujet, cadrage, lumière, couleurs, ambiance, époque). Puis propose 5 recherches Pinterest courtes, en anglais, qui trouveraient d'autres photos du même style. Réponds en JSON : {\"description\": \"…\", \"recherches\": [\"…\"]}." }];
  for (const r of ex) {
    const { data: blob } = await db.storage.from("creas").download(r.fichier as string);
    if (blob) parts.push({ inlineData: { mimeType: blob.type || "image/jpeg", data: Buffer.from(await blob.arrayBuffer()).toString("base64") } });
  }
  const v = await gemini(parts);
  const description = typeof v?.description === "string" ? v.description : null;
  const recherches = Array.isArray(v?.recherches) ? (v.recherches as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 6) : [];
  if (!description || !recherches.length) throw new Error("L'IA n'a pas pu analyser les exemples.");
  await db.from("ads_image_cats").update({ description, recherches }).eq("id", categorie);
  return { description, recherches };
}

/** Cherche sur Pinterest des photos du même style que la catégorie et les ajoute « proposées ». */
export async function similaires(db: SupabaseClient, q: { categorie: string; n: number; app_slug: string | null; who: string }) {
  const n = Math.max(1, Math.min(60, q.n));
  const { data: cat } = await db.from("ads_image_cats").select("description, recherches").eq("id", q.categorie).single();
  const style = cat?.description && cat.recherches?.length ? { description: cat.description as string, recherches: cat.recherches as string[] } : await analyse(db, q.categorie);
  // Deux fois plus de candidates que demandé : l'IA en écarte une partie.
  const per = Math.ceil((n * 2) / style.recherches.length);
  const lists = await Promise.all(style.recherches.map((r) => apify({ search: r, maxItems: per, getDetails: false, endPage: Math.ceil(per / 20) + 1 }).catch(() => [] as Obj[])));
  const pins = toPins(lists.flat());
  const { data: known } = await db.from("ads_assets").select("source").in("source", pins.map((p) => p.key).length ? pins.map((p) => p.key) : ["-"]);
  const have = new Set((known ?? []).map((k) => k.source as string));
  let proposees = 0, ecartees = 0;
  const todo = pins.filter((p) => !have.has(p.key));
  for (let i = 0; i < todo.length && proposees < n; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async (p) => {
      if (proposees >= n) return;
      const img = await download(p.url);
      if (!img) return;
      const v = await gemini([
        { text: `Style recherché : ${style.description}\nCette photo servira de fond à une pub Meta. Note de 0 à 10 sa ressemblance avec ce style. Elle est refusée si : nudité ou poses suggestives, violence, armes, sang, texte incrusté ou filigrane visible, logo de marque, visage de célébrité, capture d'écran. Réponds en JSON : {"style": 0-10, "ok": true|false, "raison": "quelques mots"}.` },
        { inlineData: { mimeType: img.type, data: img.buf.toString("base64") } },
      ]);
      if (!v || v.ok !== true || Number(v.style) < 7) { ecartees++; return; }
      if (proposees >= n) return;
      proposees++;
      if (!(await save(db, p, img.buf, img.type, q, { statut: "proposee", verifie: true, note: Number(v.style) }))) proposees--;
    }));
  }
  return { trouvees: pins.length, proposees, ecartees };
}
