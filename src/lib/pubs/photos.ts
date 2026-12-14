import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adSafe } from "@/lib/gen/sources";

/**
 * Import en lot de la bibliothèque photo (pour les ads et les montages), lecture seule chez les sources :
 * - Pinterest (une recherche, ou le lien d'un tableau, d'un profil ou d'une épingle), via Apify — droits à vérifier ;
 * - Pexels (photos libres de droits), via Apify ;
 * - une liste de liens d'images collés.
 * Chaque photo est copiée dans le stockage « creas », rangée dans une catégorie (tag), sans doublon (source unique).
 */
export type PhotoSource = "pinterest" | "pexels" | "liens";
const ACTORS: Record<Exclude<PhotoSource, "liens">, string> = { pinterest: "epctex~pinterest-scraper", pexels: "memo23~pexels-scraper" };
const LICENCE: Record<PhotoSource, string> = { pinterest: "Pinterest : droits à vérifier", pexels: "Licence Pexels (libre, usage commercial)", liens: "Droits à vérifier" };

type Obj = Record<string, unknown>;
type Found = { key: string; url: string; lien: string | null; auteur: string | null; titre: string | null };

/** Toutes les URLs d'images d'un objet (profondeur limitée), la plus grande en premier. */
function images(o: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 4 || !o) return out;
  if (typeof o === "string") {
    if (/^https?:\/\/\S+\.(jpe?g|png|webp)(\?\S*)?$/i.test(o) || /^https:\/\/(i\.pinimg\.com|images\.pexels\.com)\//.test(o)) out.push(o);
    return out;
  }
  if (Array.isArray(o)) { for (const x of o.slice(0, 20)) images(x, depth + 1, out); return out; }
  if (typeof o === "object") for (const [k, v] of Object.entries(o as Obj)) if (!/avatar|profile|user|creator|pinner|logo|icon/i.test(k)) images(v, depth + 1, out);
  return out;
}
const score = (u: string) => (/\/originals\//.test(u) ? 100 : 0) + (/original|large2x|full/i.test(u) ? 50 : 0) + (Number(/\/(\d{3,4})x\//.exec(u)?.[1] ?? 0) / 10) + (/w=(\d+)/.test(u) ? Number(/w=(\d+)/.exec(u)?.[1]) / 20 : 0);
const s = (...v: unknown[]) => (v.find((x) => typeof x === "string" && x.trim()) as string | undefined) ?? null;

async function runActor(actor: string, input: Obj): Promise<Obj[]> {
  const tok = (process.env.APIFY_TOKEN ?? "").trim();
  if (!tok) throw new Error("APIFY_TOKEN absente.");
  const res = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=240`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` }, body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`Apify : réponse ${res.status} (${(await res.text()).slice(0, 160)})`);
  return ((await res.json()) as unknown[]).filter((x): x is Obj => Boolean(x) && typeof x === "object");
}

async function find(source: PhotoSource, requete: string, n: number): Promise<Found[]> {
  const q = requete.trim();
  if (source === "liens") {
    return q.split(/\s+/).filter((u) => /^https?:\/\//.test(u)).slice(0, n).map((u) => ({ key: `url:${u.split("?")[0]}`, url: u, lien: u, auteur: null, titre: null }));
  }
  const isUrl = /^https?:\/\//.test(q);
  const input: Obj = source === "pinterest"
    ? { ...(isUrl ? { startUrls: [q] } : { search: q }), maxItems: n, getDetails: false, endPage: Math.ceil(n / 20) + 1 }
    : { ...(isUrl ? { startUrls: [q] } : { searchQuery: q }), mediaType: "photos", maxItems: n };
  const items = await runActor(ACTORS[source], input);
  const out: Found[] = [];
  for (const it of items) {
    const url = images(it).sort((a, b) => score(b) - score(a))[0];
    if (!url) continue;
    const id = s(it.id, it.pinId, it.photoId, String(it.id ?? "")) ?? url;
    const user = (it.pinner ?? it.user ?? it.photographer ?? it.creator) as Obj | string | undefined;
    out.push({
      key: `${source}:${id}`, url,
      lien: s(it.url, it.link, it.pinUrl, it.pageUrl, source === "pinterest" && it.id ? `https://www.pinterest.com/pin/${it.id}/` : null),
      auteur: typeof user === "string" ? user : s(user?.name, user?.fullName, user?.username, it.photographer, it.photographerName),
      titre: s(it.title, it.alt, it.description, it.gridTitle)?.slice(0, 160) ?? null,
    });
    if (out.length >= n) break;
  }
  return out;
}

/** Importe jusqu'à n photos dans une catégorie. Le contrôle (pas de nu ni de violence) est fait par l'IA si demandé. */
export async function importPhotos(db: SupabaseClient, q: { source: PhotoSource; requete: string; n: number; categorie: string; app_slug: string | null; controle: boolean; who: string }) {
  const n = Math.max(1, Math.min(100, q.n));
  const found = await find(q.source, q.requete, n);
  const { data: known } = await db.from("ads_assets").select("source").in("source", found.map((f) => f.key).length ? found.map((f) => f.key) : ["-"]);
  const have = new Set((known ?? []).map((k) => k.source as string));
  let ajoutees = 0, refusees = 0, doublons = 0;
  const todo = found.filter((f) => (have.has(f.key) ? (doublons++, false) : true));
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async (f) => {
      const res = await fetch(f.url, { cache: "no-store", headers: { "User-Agent": "QG-Vik/1.0 (outil interne)" } }).catch(() => null);
      const type = res?.headers.get("content-type") ?? "";
      if (!res?.ok || !type.startsWith("image/")) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 5_000 || buf.length > 15_000_000) return;
      const safe = q.controle ? await adSafe(buf, type) : null;
      if (safe && !safe.ok) { refusees++; return; }
      const id = crypto.randomUUID();
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      const path = `assets/${q.app_slug ?? "commun"}/photos/${id}.${ext}`;
      const { error } = await db.storage.from("creas").upload(path, buf, { contentType: type });
      if (error) return;
      const { error: e2 } = await db.from("ads_assets").insert({
        id, app_slug: q.app_slug, type: "image", nom: (f.titre || `${q.source} ${q.requete}`).slice(0, 160), fichier: path, taille: buf.length,
        tags: [q.categorie], formats: [], source: f.key, licence: LICENCE[q.source],
        meta: { lien: f.lien, auteur: f.auteur, origine: q.source, recherche: q.requete, ...(safe ? { verifie: true } : {}) }, created_by: q.who,
      });
      if (!e2) ajoutees++;
    }));
  }
  return { trouvees: found.length, ajoutees, refusees, doublons };
}
