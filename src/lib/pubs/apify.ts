import "server-only";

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
export async function searchVisuals(q: { terms?: string; page_id?: string; pays?: string; actives?: boolean; brut?: boolean }): Promise<Record<string, Visuel>> {
  if (!tok()) throw new Error("Visuels non branchés (APIFY_TOKEN).");
  const p = new URLSearchParams({ active_status: q.actives ? "active" : "all", ad_type: "all", country: q.pays && q.pays !== "EU" ? q.pays : "ALL", media_type: "all" });
  if (q.page_id) { p.set("view_all_page_id", q.page_id); p.set("search_type", "page"); }
  else { p.set("q", (q.terms ?? "").trim().slice(0, 100)); p.set("search_type", "keyword_unordered"); }
  const url = `https://www.facebook.com/ads/library/?${p}`;
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=240`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok()}` },
    body: JSON.stringify({ startUrls: [{ url }], resultsLimit: q.brut ? 3 : 150, isDetailsPerAd: false, onlyTotal: false }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(res.status === 401 ? "Apify : jeton refusé (APIFY_TOKEN)." : `Apify : réponse ${res.status} ${t.slice(0, 160)}`);
  }
  const items = (await res.json().catch(() => [])) as Obj[];
  if (q.brut) return { __brut: JSON.stringify(items[0] ?? null).slice(0, 6000) } as unknown as Record<string, Visuel>;
  const out: Record<string, Visuel> = {};
  for (const it of Array.isArray(items) ? items : []) {
    const r = parse(it);
    if (r && (r[1].image || r[1].video)) out[r[0]] = r[1];
  }
  return out;
}
