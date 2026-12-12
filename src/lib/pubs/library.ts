import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Recherche libre dans la bibliothèque publicitaire de Meta (lecture seule), pour la veille créa.
 * Jeton : META_ADLIB_TOKEN (variable Vercel). Il ne quitte jamais le serveur : les visuels sont extraits côté serveur.
 */
const GRAPH = "https://graph.facebook.com/v21.0";
const EU = ["FR", "DE", "ES", "IT", "NL", "BE", "PT", "PL", "SE", "AT", "IE", "DK"];
const tok = () => (process.env.META_ADLIB_TOKEN ?? "").trim();
const DAY = 864e5;

type Raw = {
  id: string; page_id: string; page_name: string; ad_creation_time?: string; ad_delivery_start_time?: string; ad_delivery_stop_time?: string;
  ad_creative_bodies?: string[]; ad_creative_link_titles?: string[]; ad_creative_link_captions?: string[]; publisher_platforms?: string[]; languages?: string[]; eu_total_reach?: number;
};
export type LibAd = {
  id: string; page_id: string; page_name: string; debut: string; fin: string | null; active: boolean; jours: number;
  texte: string; titre: string | null; lien: string | null; plateformes: string[]; langues: string[]; portee: number | null; variantes: number;
};

const FIELDS = "id,page_id,page_name,ad_creation_time,ad_delivery_start_time,ad_delivery_stop_time,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_captions,publisher_platforms,languages,eu_total_reach";

export async function searchLibrary(q: { terms?: string; page_id?: string; pays?: string; actives?: boolean }): Promise<{ ads: LibAd[]; plus: boolean }> {
  if (!tok()) throw new Error("Bibliothèque Meta non branchée (META_ADLIB_TOKEN).");
  const params: Record<string, string> = {
    ad_type: "ALL",
    ad_reached_countries: JSON.stringify(q.pays && q.pays !== "EU" ? [q.pays] : EU),
    ad_active_status: q.actives ? "ACTIVE" : "ALL",
    limit: "100",
    fields: FIELDS,
    access_token: tok(),
  };
  if (q.page_id) params.search_page_ids = JSON.stringify([q.page_id]);
  else if (q.terms?.trim()) params.search_terms = q.terms.trim().slice(0, 100);
  else throw new Error("Tape un nom d'annonceur ou des mots-clés.");
  const raw: Raw[] = [];
  let url: string | null = `${GRAPH}/ads_archive?${new URLSearchParams(params)}`;
  for (let i = 0; url && i < 4; i++) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { data?: Raw[]; paging?: { next?: string }; error?: { message: string; code?: number } };
    if (!res.ok || body.error) {
      const msg = body.error?.message ?? `réponse ${res.status}`;
      throw new Error(/expired|session|190/i.test(`${msg} ${body.error?.code}`) ? "Le jeton Meta a expiré, renouvelle META_ADLIB_TOKEN." : `Meta : ${msg.slice(0, 200)}`);
    }
    raw.push(...(body.data ?? []));
    url = body.paging?.next ?? null;
  }
  const now = Date.now();
  // Une même créa est souvent déclinée en dizaines de pubs : on regroupe par page + texte.
  const groups = new Map<string, LibAd>();
  for (const a of raw) {
    const start = new Date(a.ad_delivery_start_time ?? a.ad_creation_time ?? now).getTime();
    const stop = a.ad_delivery_stop_time ? new Date(a.ad_delivery_stop_time).getTime() : null;
    const active = !stop || stop > now;
    const texte = (a.ad_creative_bodies?.[0] ?? "").slice(0, 1200);
    const key = `${a.page_id}|${texte.toLowerCase().replace(/\W+/g, "").slice(0, 160) || a.id}`;
    const jours = Math.max(0, Math.round(((active ? now : stop!) - start) / DAY));
    const g = groups.get(key);
    if (g) {
      g.variantes++;
      g.portee = (g.portee ?? 0) + (a.eu_total_reach ?? 0) || g.portee;
      if (jours > g.jours) Object.assign(g, { id: a.id, jours, debut: new Date(start).toISOString().slice(0, 10) });
      if (active) { g.active = true; g.fin = null; }
      continue;
    }
    groups.set(key, {
      id: a.id, page_id: String(a.page_id), page_name: a.page_name, debut: new Date(start).toISOString().slice(0, 10), fin: active || !stop ? null : new Date(stop).toISOString().slice(0, 10), active, jours,
      texte, titre: a.ad_creative_link_titles?.[0]?.slice(0, 200) ?? null, lien: a.ad_creative_link_captions?.[0]?.slice(0, 120) ?? null,
      plateformes: (a.publisher_platforms ?? []).map((p) => p.toLowerCase()), langues: a.languages ?? [], portee: a.eu_total_reach ?? null, variantes: 1,
    });
  }
  return { ads: [...groups.values()], plus: Boolean(url) };
}

/** Le visuel d'une pub : extrait de sa page d'aperçu Meta, côté serveur. */
export async function adMedia(id: string): Promise<{ image: string | null; video: string | null }> {
  const res = await fetch(`https://www.facebook.com/ads/archive/render_ad/?${new URLSearchParams({ id, access_token: tok() })}`, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": "fr-FR,fr;q=0.9" },
  }).catch(() => null);
  if (!res?.ok) return { image: null, video: null };
  const html = await res.text();
  const un = (s: string) => s.replace(/\\\//g, "/").replace(/\\u0025/g, "%").replace(/&amp;/g, "&");
  const pick = (re: RegExp) => { const m = re.exec(html); return m ? un(m[1]) : null; };
  const video = pick(/"video_hd_url":"([^"]+)"/) ?? pick(/"video_sd_url":"([^"]+)"/) ?? pick(/<video[^>]+src="([^"]+)"/);
  const image = pick(/"original_image_url":"([^"]+)"/) ?? pick(/"resized_image_url":"([^"]+)"/) ?? pick(/"video_preview_image_url":"([^"]+)"/) ?? pick(/<video[^>]+poster="([^"]+)"/) ?? pick(/<img[^>]+src="(https:\/\/scontent[^"]+)"/);
  return { image, video };
}

/** Diagnostic temporaire : ce que renvoie la page d'aperçu (jeton retiré). */
export async function adMediaDebug(id: string) {
  const a = (await fetch(`${GRAPH}/ads_archive?${new URLSearchParams({ search_terms: id, ad_type: "ALL", ad_reached_countries: JSON.stringify(EU), limit: "1", fields: "id,ad_snapshot_url", access_token: tok() })}`, { cache: "no-store" }).then((r) => r.json()).catch((e) => ({ e: String(e) }))) as { data?: { ad_snapshot_url?: string }[] };
  const g = a.data?.[0] ?? a;
  const snap = (g as { ad_snapshot_url?: string }).ad_snapshot_url ?? "";
  const graph = JSON.stringify(g).split(tok()).join("[jeton]").slice(0, 300);
  const res = await fetch(snap, {
    cache: "no-store", redirect: "manual",
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": "fr-FR,fr;q=0.9" },
  }).catch((e) => ({ status: 0, text: async () => String(e), headers: new Headers() }) as unknown as Response);
  const html = (await res.text()).split(tok()).join("[jeton]").replace(/access_token=[^&"'\s]+/g, "access_token=[x]");
  const keys = [...new Set(html.match(/"[a-z_]*(image|video)[a-z_]*"/g) ?? [])].slice(0, 40);
  return { graph, status: res.status, location: res.headers.get("location")?.replace(/access_token=[^&]+/, "access_token=[x]") ?? null, len: html.length, keys, scontent: (html.match(/scontent[^"'\s]{0,80}/g) ?? []).slice(0, 5), title: /<title>([^<]*)/.exec(html)?.[1] ?? null, body: html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 400) };
}

/** Garde une pub dans la veille, avec une copie du visuel dans le stockage (les liens Meta expirent). */
export async function saveAd(db: SupabaseClient, ad: LibAd, opts: { statut: string; app_slug: string | null; who: string }) {
  const media = await adMedia(ad.id);
  let fichier: string | null = null;
  const src = media.image;
  if (src) {
    const img = await fetch(src, { cache: "no-store" }).catch(() => null);
    if (img?.ok) {
      const type = img.headers.get("content-type") ?? "image/jpeg";
      const path = `veille/${ad.id}.${type.includes("png") ? "png" : "jpg"}`;
      const { error } = await db.storage.from("creas").upload(path, Buffer.from(await img.arrayBuffer()), { contentType: type, upsert: true });
      if (!error) fichier = path;
    }
  }
  const row = {
    id: ad.id, page_id: ad.page_id, page_name: ad.page_name, texte: ad.texte, titre: ad.titre, debut: ad.debut, fin: ad.fin, jours: ad.jours, active: ad.active,
    plateformes: ad.plateformes, langues: ad.langues, portee: ad.portee, variantes: ad.variantes, fichier, video_url: media.video, statut: opts.statut, app_slug: opts.app_slug, created_by: opts.who,
  };
  const { error } = await db.from("ads_veille").upsert(row);
  if (error) throw new Error(error.message);
  return row;
}
