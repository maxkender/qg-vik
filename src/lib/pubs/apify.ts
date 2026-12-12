import "server-only";
import type { LibAd } from "@/lib/pubs/library";

/**
 * Visuels des pubs de la bibliothèque Meta, via Apify (l'API officielle de Meta ne donne que le texte).
 * Variable Vercel : APIFY_TOKEN. Lecture seule.
 */
const ACTOR = "apify~facebook-ads-scraper";
const tok = () => (process.env.APIFY_TOKEN ?? "").trim();
export const apifyReady = () => Boolean(tok());
export type Visuel = { image: string | null; video: string | null };

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const num = (v: unknown) => { const x = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^0-9]/g, "")) : NaN; return Number.isFinite(x) && x > 0 ? x : null; };
const str = (...v: unknown[]) => (v.find((x) => typeof x === "string" && x.startsWith("http")) as string | undefined) ?? null;

function parse(item: Obj): [string, Visuel] | null {
  const id = String(item.adArchiveID ?? item.adArchiveId ?? item.ad_archive_id ?? item.adId ?? item.id ?? "");
  if (!id) return null;
  const s = o(item.snapshot);
  const img = o((s.images as unknown[])?.[0]);
  const card = o((s.cards as unknown[])?.[0]);
  const vid = o((s.videos as unknown[])?.[0]);
  const image = str(img.originalImageUrl, img.original_image_url, img.resizedImageUrl, img.resized_image_url, card.originalImageUrl, card.original_image_url, card.resizedImageUrl, card.videoPreviewImageUrl, card.video_preview_image_url, vid.videoPreviewImageUrl, vid.video_preview_image_url);
  const video = str(vid.videoHdUrl, vid.video_hd_url, vid.videoSdUrl, vid.video_sd_url, card.videoHdUrl, card.video_hd_url, card.videoSdUrl, card.video_sd_url);
  return [id, { image, video }];
}

/** Les visuels d'une recherche : même requête que la bibliothèque, faite par Apify. */
export async function searchVisuals(q: { terms?: string; page_id?: string; pays?: string; actives?: boolean; limit?: number }): Promise<{ visuels: Record<string, Visuel>; ads: LibAd[] }> {
  if (!tok()) throw new Error("Visuels non branchés (APIFY_TOKEN).");
  const p = new URLSearchParams({ active_status: q.actives ? "active" : "all", ad_type: "all", country: q.pays && q.pays !== "EU" ? q.pays : "ALL", media_type: "all" });
  if (q.page_id) { p.set("view_all_page_id", q.page_id); p.set("search_type", "page"); }
  else { p.set("q", (q.terms ?? "").trim().slice(0, 100)); p.set("search_type", "keyword_unordered"); }
  const url = `https://www.facebook.com/ads/library/?${p}`;
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=240`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok()}` },
    body: JSON.stringify({ startUrls: [{ url }], resultsLimit: q.limit ?? 150, isDetailsPerAd: false, onlyTotal: false }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(res.status === 401 ? "Apify : jeton refusé (APIFY_TOKEN)." : `Apify : réponse ${res.status} ${t.slice(0, 160)}`);
  }
  const items = (await res.json().catch(() => [])) as Obj[];
  const out: Record<string, Visuel> = {};
  const ads: LibAd[] = [];
  const now = Date.now();
  for (const it of Array.isArray(items) ? items : []) {
    const r = parse(it);
    if (!r) continue;
    if (r[1].image || r[1].video) out[r[0]] = r[1];
    const sn = o(it.snapshot);
    const card = o((sn.cards as unknown[])?.[0]);
    const body = o(sn.body);
    const texte = String(body.text ?? card.body ?? "").slice(0, 1200);
    const start = new Date(String(it.startDateFormatted ?? "") || now).getTime() || now;
    const endRaw = it.endDateFormatted ? new Date(String(it.endDateFormatted)).getTime() : null;
    const active = q.actives === true || it.isActive === true || (it.isActive !== false && (!endRaw || endRaw >= now - 864e5 * 2));
    ads.push({
      id: r[0], page_id: String(it.pageID ?? it.pageId ?? sn.pageId ?? ""), page_name: String(sn.pageName ?? it.pageName ?? ""),
      debut: new Date(start).toISOString().slice(0, 10), fin: active || !endRaw ? null : new Date(endRaw).toISOString().slice(0, 10), active,
      jours: Math.max(0, Math.round(((active || !endRaw ? now : endRaw) - start) / 864e5)),
      texte, titre: (typeof sn.title === "string" && sn.title) || (typeof card.title === "string" && card.title) || null, lien: typeof sn.caption === "string" ? sn.caption : null,
      plateformes: (Array.isArray(it.publisherPlatform) ? it.publisherPlatform : []).map((x) => String(x).toLowerCase()), langues: [], portee: null,
      variantes: Number(it.collationCount) || 1, ids: [r[0]],
      logo: str(sn.pageProfilePictureUrl, sn.page_profile_picture_url, it.pageProfilePictureUrl),
      likes: Number(sn.pageLikeCount ?? sn.page_like_count ?? it.pageLikeCount) || null,
      categorie: (Array.isArray(sn.pageCategories) ? String(sn.pageCategories[0] ?? "") : Array.isArray(sn.page_categories) ? String(sn.page_categories[0] ?? "") : "") || null,
    });
    const last = ads[ads.length - 1];
    last.portee = num(it.reachEstimate) ?? num(it.euTotalReach) ?? num(o(it.impressionsWithIndex).impressionsText) ?? null;
  }
  return { visuels: out, ads };
}
