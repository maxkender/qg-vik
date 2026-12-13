import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apifyReady, searchVisuals } from "@/lib/pubs/apify";
import { guessLang } from "@/lib/pubs/lang";

/**
 * Recherche libre dans la bibliothèque publicitaire de Meta (lecture seule), pour la veille créa.
 * Jeton : META_ADLIB_TOKEN (variable Vercel). Il ne quitte jamais le serveur.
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
  texte: string; titre: string | null; lien: string | null; plateformes: string[]; langues: string[]; portee: number | null; variantes: number; ids: string[];
  logo?: string | null; likes?: number | null; categorie?: string | null;
};
/** Le logo public d'une page Facebook (redirection vers l'image de profil). */
export const pageLogo = (page_id: string) => `https://graph.facebook.com/${page_id}/picture?type=square&width=80&height=80`;

const FIELDS = "id,page_id,page_name,ad_creation_time,ad_delivery_start_time,ad_delivery_stop_time,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_captions,publisher_platforms,languages,eu_total_reach";

export async function searchLibrary(q: { terms?: string; page_id?: string; pays?: string; actives?: boolean }): Promise<{ ads: LibAd[]; plus: boolean }> {
  if (!tok()) throw new Error("Bibliothèque Meta non branchée (META_ADLIB_TOKEN).");
  // L'API de Meta ne couvre que les pubs diffusées en Europe : hors Europe, seul Apify répond.
  if (q.pays && q.pays !== "EU" && q.pays !== "ALL" && !EU.includes(q.pays)) return { ads: [], plus: false };
  const params: Record<string, string> = {
    ad_type: "ALL",
    ad_reached_countries: JSON.stringify(q.pays && q.pays !== "EU" && q.pays !== "ALL" ? [q.pays] : EU),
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
      g.ids.push(a.id);
      g.portee = (g.portee ?? 0) + (a.eu_total_reach ?? 0) || g.portee;
      if (jours > g.jours) Object.assign(g, { id: a.id, jours, debut: new Date(start).toISOString().slice(0, 10) });
      if (active) { g.active = true; g.fin = null; }
      continue;
    }
    groups.set(key, {
      id: a.id, page_id: String(a.page_id), page_name: a.page_name, debut: new Date(start).toISOString().slice(0, 10), fin: active || !stop ? null : new Date(stop).toISOString().slice(0, 10), active, jours,
      texte, titre: a.ad_creative_link_titles?.[0]?.slice(0, 200) ?? null, lien: a.ad_creative_link_captions?.[0]?.slice(0, 120) ?? null,
      plateformes: (a.publisher_platforms ?? []).map((p) => p.toLowerCase()), langues: a.languages ?? [], portee: a.eu_total_reach ?? null, variantes: 1, ids: [a.id],
    });
  }
  return { ads: [...groups.values()], plus: Boolean(url) };
}

export type PageCand = { page_id: string; nom: string; pubs: number; actives: number; logo: string; likes: number | null; categorie: string | null; exemple: string | null };

/** Les pages Facebook qui ont des pubs pour un nom donné : pour ajouter un concurrent. Les pages au nom exact passent devant. */
export async function findPages(terms: string): Promise<PageCand[]> {
  const [meta, apify] = await Promise.all([
    searchLibrary({ terms, actives: false }).then((r) => r.ads).catch(() => [] as LibAd[]),
    apifyReady() ? searchVisuals({ terms, actives: false, limit: 120 }).then((r) => r.ads).catch(() => [] as LibAd[]) : Promise.resolve([] as LibAd[]),
  ]);
  const m = new Map<string, PageCand>();
  const seen = new Set<string>();
  for (const a of [...apify, ...meta]) {
    if (!a.page_id || seen.has(a.id)) continue;
    seen.add(a.id);
    const p = m.get(a.page_id) ?? { page_id: a.page_id, nom: a.page_name, pubs: 0, actives: 0, logo: pageLogo(a.page_id), likes: null, categorie: null, exemple: null };
    p.pubs += a.variantes;
    if (a.active) p.actives += a.variantes;
    if (a.logo) p.logo = a.logo;
    if (a.likes) p.likes = a.likes;
    if (a.categorie) p.categorie = a.categorie;
    if (!p.exemple && (a.titre || a.texte)) p.exemple = (a.titre || a.texte).slice(0, 90);
    m.set(a.page_id, p);
  }
  const n = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const q = n(terms);
  const rank = (p: PageCand) => { const x = n(p.nom); return x === q ? 3 : x.startsWith(q) || (x.length >= 3 && q.startsWith(x)) ? 2 : x.includes(q) ? 1 : 0; };
  return [...m.values()].filter((p) => rank(p) > 0).sort((a, b) => rank(b) - rank(a) || (b.likes ?? 0) - (a.likes ?? 0) || b.pubs - a.pubs).slice(0, 10);
}

/** Garde une pub dans la veille. */
export async function saveAd(db: SupabaseClient, ad: LibAd, opts: { statut: string; app_slug: string | null; who: string; image?: string | null; video?: string | null }) {
  // Les liens des visuels Meta expirent : on garde une copie de l'image.
  let fichier: string | null = null;
  if (opts.image && /^https:\/\/[a-z0-9.-]+\.(fbcdn\.net|facebook\.com)\//.test(opts.image)) {
    const img = await fetch(opts.image, { cache: "no-store" }).catch(() => null);
    const type = img?.headers.get("content-type") ?? "";
    if (img?.ok && type.startsWith("image/")) {
      const path = `veille/${ad.id}.${type.includes("png") ? "png" : "jpg"}`;
      const { error } = await db.storage.from("creas").upload(path, Buffer.from(await img.arrayBuffer()), { contentType: type, upsert: true });
      if (!error) fichier = path;
    }
  }
  const row = {
    id: ad.id, page_id: ad.page_id, page_name: ad.page_name, texte: ad.texte, titre: ad.titre, debut: ad.debut, fin: ad.fin, jours: ad.jours, active: ad.active,
    plateformes: ad.plateformes, langues: ad.langues, portee: ad.portee, variantes: ad.variantes, fichier, video_url: opts.video ?? null, logo: ad.logo ?? null, media: opts.video ? "video" : "image", langue: guessLang(`${ad.titre ?? ""} ${ad.texte}`, ad.langues) || null, source: "recherche", statut: opts.statut, app_slug: opts.app_slug, created_by: opts.who,
  };
  const { error } = await db.from("ads_veille").upsert(row);
  if (error) throw new Error(error.message);
  return row;
}
