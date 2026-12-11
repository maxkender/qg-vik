import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import type { AdsInfo } from "@/lib/competitors-types";

/**
 * Bibliothèque publicitaire de Meta (Ad Library API), en lecture seule : les pubs Facebook et Instagram d'un concurrent.
 * Variable Vercel : META_ADLIB_TOKEN (jeton d'un compte Facebook dont l'identité est confirmée, valable 60 jours).
 * Hors pubs politiques, Meta ne donne que les pubs diffusées dans l'Union européenne : on interroge donc les pays de l'UE.
 */
const GRAPH = "https://graph.facebook.com/v21.0";
const EU = ["FR", "DE", "ES", "IT", "NL", "BE", "PT", "PL", "SE", "AT", "IE", "DK"];
const tok = () => (process.env.META_ADLIB_TOKEN ?? "").trim();
export const adlibReady = () => Boolean(tok());

type Ad = {
  id: string; page_id: string; page_name: string; ad_creation_time?: string; ad_delivery_start_time?: string; ad_delivery_stop_time?: string;
  ad_creative_bodies?: string[]; ad_creative_link_titles?: string[]; publisher_platforms?: string[]; languages?: string[]; eu_total_reach?: number;
};
async function archive(params: Record<string, string>, pages = 1): Promise<Ad[]> {
  const out: Ad[] = [];
  let url: string | null = `${GRAPH}/ads_archive?${new URLSearchParams({ ad_type: "ALL", ad_reached_countries: JSON.stringify(EU), limit: "100", ...params, access_token: tok() })}`;
  for (let i = 0; url && i < pages; i++) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { data?: Ad[]; paging?: { next?: string }; error?: { message: string; code?: number } };
    if (!res.ok || body.error) {
      const msg = body.error?.message ?? `réponse ${res.status}`;
      throw new Error(/expired|session|190/i.test(`${msg} ${body.error?.code}`) ? "Ad Library : le jeton Meta a expiré, renouvelle META_ADLIB_TOKEN." : `Ad Library : ${msg.slice(0, 200)}`);
    }
    out.push(...(body.data ?? []));
    url = body.paging?.next ?? null;
  }
  return out;
}

const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Le nom court d'une app : « Elevate - Brain Training Games » → « Elevate ». */
const shortName = (name: string) => name.split(/\s[-–:|]\s|:\s/)[0].trim();

/** La page Facebook qui fait les pubs de l'app : celle dont le nom ressemble le plus et qui a le plus de pubs actives. */
export async function findPage(name: string): Promise<{ id: string; name: string } | null> {
  const short = norm(shortName(name));
  const full = norm(name);
  if (short.length < 3) return null;
  const fields = "page_id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_captions";
  const terms = [...new Set([name.replace(/[-–:|]/g, " ").replace(/\s+/g, " ").trim(), shortName(name)])];
  const ads = (await Promise.all(terms.map((t) => archive({ search_terms: t, ad_active_status: "ALL", fields }, 2).catch(() => [] as Ad[])))).flat();
  // Plusieurs marques partagent souvent un nom (« Elevate » l'app et « Elevate » les compléments) :
  // on préfère la page au nom le plus proche, et dont les pubs parlent d'une app (App Store, Google Play, télécharger).
  const APP = /(apps\.apple|app store|appstore|play\.google|google play|download|télécharg|descarga|herunterladen|\bapp\b|\bios\b|android)/i;
  const counts = new Map<string, { id: string; name: string; n: number; app: number }>();
  for (const a of ads) {
    const p = norm(a.page_name ?? "");
    if (!p || !(p.startsWith(short) || short.startsWith(p) || p.includes(short))) continue;
    const c = counts.get(a.page_id) ?? { id: String(a.page_id), name: a.page_name, n: 0, app: 0 };
    c.n++;
    const text = [...(a.ad_creative_bodies ?? []), ...(a.ad_creative_link_titles ?? []), ...((a as { ad_creative_link_captions?: string[] }).ad_creative_link_captions ?? [])].join(" ");
    if (APP.test(text)) c.app++;
    counts.set(a.page_id, c);
  }
  // Proximité avec le nom complet de l'app : « Elevate - Brain Training » bat « Elevate Supplements ».
  const prefix = (p: string) => { let i = 0; while (i < p.length && i < full.length && p[i] === full[i]) i++; return i; };
  const close = (p: string) => full.startsWith(p) || p.startsWith(full);
  const score = (c: { name: string; n: number; app: number }) => {
    const p = norm(c.name);
    const k = prefix(p);
    return k * 3 - (p.length - k) * 2 + Math.min(c.n, 20) + Math.min(c.app, 10) * 4;
  };
  const best = [...counts.values()].sort((a, b) => score(b) - score(a))[0];
  return best && (best.app > 0 || close(norm(best.name))) ? { id: best.id, name: best.name } : null;
}

const list = (n: number) => z.array(z.preprocess((v) => (typeof v === "string" ? v : JSON.stringify(v)), z.string().trim().max(240))).max(n).catch([]);
const Analyse = z.object({ angles: list(6), hooks: list(8), offres: list(5), a_tester: list(5) });

const DAY = 864e5;
/** Récupère les pubs d'un concurrent, les résume, et les range dans competitors.ads. */
export async function refreshAds(db: SupabaseClient, id: string): Promise<AdsInfo> {
  if (!adlibReady()) throw new Error("Ad Library non branchée (META_ADLIB_TOKEN).");
  const { data: row } = await db.from("competitors").select("name, ads").eq("id", id).single();
  if (!row) throw new Error("Concurrent introuvable.");
  const page = (row.ads as AdsInfo | null)?.page ?? (await findPage(row.name));
  if (!page) {
    const empty: AdsInfo = { page: null, actives: 0, total: 0, nouvelles_30j: 0, plus_ancienne_jours: null, plateformes: [], langues: [], top: [], analyse: null };
    await db.from("competitors").update({ ads: empty, ads_at: new Date().toISOString() }).eq("id", id);
    return empty;
  }
  const ads = await archive({ search_page_ids: JSON.stringify([page.id]), ad_active_status: "ALL", fields: "id,page_id,page_name,ad_creation_time,ad_delivery_start_time,ad_delivery_stop_time,ad_creative_bodies,ad_creative_link_titles,publisher_platforms,languages,eu_total_reach" }, 3);
  const now = Date.now();
  const start = (a: Ad) => new Date(a.ad_delivery_start_time ?? a.ad_creation_time ?? now).getTime();
  const active = ads.filter((a) => !a.ad_delivery_stop_time || new Date(a.ad_delivery_stop_time).getTime() > now);
  const count = (key: "publisher_platforms" | "languages") => {
    const m = new Map<string, number>();
    active.forEach((a) => (a[key] ?? []).forEach((v) => m.set(v, (m.get(v) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([nom, n]) => ({ nom: nom.toLowerCase(), n }));
  };
  // Les pubs qui tournent depuis longtemps sont celles qui marchent : on garde les plus anciennes encore actives, sans doublon de texte.
  const seen = new Set<string>();
  const top = active
    .sort((a, b) => start(a) - start(b))
    .filter((a) => {
      const k = norm((a.ad_creative_bodies?.[0] ?? a.id).slice(0, 120));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 10)
    .map((a) => ({ id: a.id, url: `https://www.facebook.com/ads/library/?id=${a.id}`, debut: new Date(start(a)).toISOString().slice(0, 10), jours: Math.max(0, Math.round((now - start(a)) / DAY)), texte: (a.ad_creative_bodies?.[0] ?? "").slice(0, 600), titre: a.ad_creative_link_titles?.[0]?.slice(0, 160) ?? null, plateformes: (a.publisher_platforms ?? []).map((p) => p.toLowerCase()), portee: a.eu_total_reach ?? null }));
  const texts = top.map((t) => `[${t.jours} j] ${t.titre ?? ""} — ${t.texte}`).filter((t) => t.length > 12);
  const analyse = texts.length >= 2
    ? await llmJson(Analyse, "Tu analyses les publicités Facebook et Instagram d'une app concurrente pour un studio d'apps à abonnement. Réponds en français, phrases courtes et concrètes.", `Page : ${page.name}. Pubs actives, les plus anciennes d'abord (une pub qui tourne longtemps est rentable) :\n${texts.join("\n").slice(0, 7000)}\nRends {"angles":[les angles marketing utilisés],"hooks":[les accroches qui reviennent, traduites en français],"offres":[les offres et promesses mises en avant : essai, réduction…],"a_tester":[ce qu'on devrait tester chez nous]}`).catch(() => null)
    : null;
  const info: AdsInfo = {
    page,
    actives: active.length,
    total: ads.length,
    nouvelles_30j: ads.filter((a) => now - start(a) < 30 * DAY).length,
    plus_ancienne_jours: top[0]?.jours ?? null,
    plateformes: count("publisher_platforms").slice(0, 5),
    langues: count("languages").slice(0, 6),
    top,
    analyse,
  };
  await db.from("competitors").update({ ads: info, ads_at: new Date().toISOString() }).eq("id", id);
  return info;
}

/** État du jeton : valide, et dans combien de jours il expire. */
export async function adlibStatus() {
  if (!adlibReady()) return { ready: false as const };
  const res = await fetch(`${GRAPH}/debug_token?${new URLSearchParams({ input_token: tok(), access_token: tok() })}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { data?: { is_valid?: boolean; expires_at?: number } } | null;
  const exp = res?.data?.expires_at;
  return { ready: true as const, valide: res?.data?.is_valid ?? null, expire_jours: exp ? Math.max(0, Math.round((exp * 1000 - Date.now()) / DAY)) : null };
}
