import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { webJson } from "@/lib/agent/web";
import type { AppllamaInfo } from "@/lib/competitors-types";
import { adlibReady, refreshAds } from "@/lib/integrations/adlibrary";
import { appllamaApp, appllamaReady } from "@/lib/integrations/appllama";

/** Les pays où l'on additionne les notes App Store (l'API publique d'Apple les donne pays par pays). */
const COUNTRIES = ["us", "gb", "fr", "de", "es", "it", "br", "jp", "kr", "ca", "au", "mx"];
/** En dessous, l'app n'est pas assez connue pour être un concurrent à suivre. */
export const MIN_RATINGS = 2000;

type ItunesApp = {
  trackId: number; trackName: string; sellerName: string; trackViewUrl: string; artworkUrl512?: string; artworkUrl100?: string;
  averageUserRating?: number; userRatingCount?: number; formattedPrice?: string; price?: number; primaryGenreName?: string; genres?: string[];
  description?: string; releaseDate?: string; currentVersionReleaseDate?: string; version?: string; releaseNotes?: string; screenshotUrls?: string[];
  contentAdvisoryRating?: string; languageCodesISO2A?: string[]; bundleId?: string; fileSizeBytes?: string;
};
async function itunes(path: string): Promise<ItunesApp[]> {
  const r = await fetch(`https://itunes.apple.com/${path}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`App Store : réponse ${r.status}`);
  return ((await r.json()) as { results: ItunesApp[] }).results.filter((a) => a.trackId);
}
export const searchStore = (term: string, country = "us", limit = 10) => itunes(`search?term=${encodeURIComponent(term)}&entity=software&country=${country}&limit=${limit}`);

/** Les chiffres App Store d'une app : fiche US, et notes additionnées sur les grands pays. */
export async function storeData(id: string) {
  const per = await Promise.all(COUNTRIES.map((c) => itunes(`lookup?id=${id}&country=${c}`).then((r) => ({ c, a: r[0] })).catch(() => ({ c, a: undefined }))));
  const base = per.find((p) => p.c === "us")?.a ?? per.find((p) => p.a)?.a;
  if (!base) throw new Error("App introuvable sur l'App Store.");
  const pays = per.filter((p) => p.a?.userRatingCount).map((p) => ({ pays: p.c.toUpperCase(), avis: p.a!.userRatingCount!, note: p.a!.averageUserRating ?? null }))
    .sort((a, b) => b.avis - a.avis);
  const total = pays.reduce((s, p) => s + p.avis, 0);
  const note = total ? pays.reduce((s, p) => s + (p.note ?? 0) * p.avis, 0) / total : null;
  return {
    id: String(base.trackId), nom: base.trackName, editeur: base.sellerName, url: base.trackViewUrl, icone: base.artworkUrl512 ?? base.artworkUrl100 ?? null,
    note, avis: total, pays, prix: base.formattedPrice ?? null, categorie: base.primaryGenreName ?? null, version: base.version ?? null,
    sortie: base.releaseDate ?? null, maj: base.currentVersionReleaseDate ?? null, nouveautes: base.releaseNotes?.slice(0, 600) ?? null,
    description: base.description?.slice(0, 1500) ?? null, captures: (base.screenshotUrls ?? []).slice(0, 6), langues: base.languageCodesISO2A?.length ?? null, bundle: base.bundleId ?? null,
  };
}
export type StoreData = Awaited<ReturnType<typeof storeData>>;

const flat = (v: unknown): unknown => (v && typeof v === "object" && !Array.isArray(v) ? Object.values(v).filter((x) => typeof x === "string" || typeof x === "number").join(" — ") : typeof v === "number" ? String(v) : v);
const s = (max: number) => z.preprocess(flat, z.string().trim().transform((v) => v.slice(0, max)));
const list = (max: number, n: number) => z.array(s(max)).nullish().transform((a) => (a ?? []).slice(0, n));
/** Un nombre propre : 12000, "12000", "12k", "1.5M". Une fourchette ou une phrase donne null (jamais de chiffres collés). */
const parseNum = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = /^\s*\$?\s*(\d+(?:[.,]\d+)?)\s*([kKmM])?\s*\$?\s*$/.exec(v.replace(/[\s\u202f](?=\d{3}\b)/g, ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return m[2] ? n * (/m/i.test(m[2]) ? 1e6 : 1e3) : n;
};
const num = z.unknown().transform(parseNum);
const capped = (max: number) => num.transform((n) => (n != null && n >= 0 && n <= max ? n : null));
export const Marketing = z.object({
  resume: s(500),
  positionnement: s(300).nullish(),
  monetisation: z.object({ modele: s(120).nullish(), essai: s(120).nullish(), offres: z.array(z.object({ nom: s(60), prix: s(40) })).nullish().transform((a) => (a ?? []).slice(0, 6)), paywall: s(300).nullish() }).nullish(),
  revenus: z.object({ mensuel_usd: capped(250e6), telechargements_mois: capped(60e6), source: s(200).nullish(), confiance: z.enum(["haute", "moyenne", "basse"]).nullish() }).nullish(),
  canaux: z.array(z.object({ canal: s(40), detail: s(300), intensite: z.enum(["fort", "moyen", "faible"]).nullish() })).nullish().transform((a) => (a ?? []).slice(0, 8)),
  comptes: z.array(z.object({ reseau: s(30), compte: s(80), abonnes: num })).nullish().transform((a) => (a ?? []).slice(0, 10)),
  hooks: list(200, 8),
  formats: list(200, 6),
  pubs: s(400).nullish(),
  forces: list(200, 5),
  faiblesses: list(200, 5),
  a_copier: list(240, 5),
});
export type MarketingData = z.infer<typeof Marketing>;

/** Les derniers avis App Store (flux public d'Apple), pour savoir ce que ses utilisateurs aiment et détestent. */
export async function storeReviews(id: string, countries = ["us", "gb"]) {
  const out: { note: number; titre: string; texte: string; pays: string }[] = [];
  for (const c of countries) {
    const r = await fetch(`https://itunes.apple.com/${c}/rss/customerreviews/id=${id}/sortby=mostrecent/json`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) continue;
    type Entry = { "im:rating"?: { label: string }; title?: { label: string }; content?: { label: string } };
    const feed = ((await r.json().catch(() => ({}))) as { feed?: { entry?: Entry[] | Entry } }).feed;
    const entries = Array.isArray(feed?.entry) ? feed.entry : feed?.entry ? [feed.entry] : [];
    for (const e of entries) if (e["im:rating"]) out.push({ note: Number(e["im:rating"].label), titre: e.title?.label ?? "", texte: (e.content?.label ?? "").slice(0, 400), pays: c.toUpperCase() });
  }
  return out;
}
const Reviews = z.object({ aime: list(200, 5), deteste: list(200, 6), demandes: list(200, 5) });
export type ReviewsSummary = z.infer<typeof Reviews>;

/** La fiche Appllama : revenus estimés, offres et parcours (1 crédit). */
export async function appllamaInfo(storeId: string): Promise<AppllamaInfo | null> {
  const a = await appllamaApp(storeId);
  if (!a) return null;
  const seen = new Set<string>();
  const offres = (a.in_app_purchases ?? []).filter((o) => {
    const k = `${o.duration}|${o.price}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 8).map((o) => ({ titre: o.title, duree: o.duration, prix: o.price }));
  return {
    revenus_usd: a.revenue?.monthly_usd ?? null, revenus_affiche: a.revenue?.display ?? null, telechargements: a.downloads?.display ?? null, au: a.revenue?.as_of ?? null,
    rang: a.category_rank?.rank ? `n° ${a.category_rank.rank} ${a.category_rank.category ?? ""}`.trim() : null,
    offres, parcours: (a.flows ?? []).map((f) => ({ nom: f.name, ecrans: f.screens })),
  };
}

/** Les sources branchées en plus (Appllama, Ad Library) : rafraîchies sans bloquer l'analyse. */
export async function enrichCompetitor(db: SupabaseClient, id: string, storeId: string | null) {
  const errors: string[] = [];
  await Promise.all([
    storeId && appllamaReady()
      ? appllamaInfo(storeId).then((info) => db.from("competitors").update({ appllama: info, appllama_at: new Date().toISOString() }).eq("id", id)).catch((e) => errors.push(String(e instanceof Error ? e.message : e)))
      : null,
    adlibReady() ? refreshAds(db, id).catch((e) => errors.push(String(e instanceof Error ? e.message : e))) : null,
  ]);
  return errors;
}

/** Analyse complète d'un concurrent : chiffres App Store, puis marketing cherché sur le web. */
export async function analyseCompetitor(db: SupabaseClient, id: string) {
  const { data: row } = await db.from("competitors").select("id, name, store_id, app_slug").eq("id", id).single();
  if (!row) throw new Error("Concurrent introuvable.");
  await db.from("competitors").update({ statut: "analyse", erreur: null }).eq("id", id);
  try {
    const store = row.store_id ? await storeData(row.store_id) : null;
    const { data: marketing, sources } = await webJson(Marketing,
      "Tu es analyste marketing pour un studio d'apps mobiles à abonnement qui fait sa croissance sur TikTok (slideshows organiques) et en pubs. Tu étudies un concurrent pour savoir comment il gagne de l'argent et comment il fait venir ses utilisateurs. Réponds en français.",
      `Concurrent : ${row.name}${store ? ` (${store.editeur}, App Store ${store.url}, catégorie ${store.categorie}, ${store.avis} notes, prix affiché ${store.prix})` : ""}.
${store?.description ? `Description App Store : ${store.description.slice(0, 800)}` : ""}
Cherche : son modèle (abonnement, essai gratuit, prix des offres, type de paywall), ses revenus et téléchargements mensuels estimés (Sensor Tower, Appfigures, AppMagic, articles, interviews : cite la source), ses canaux d'acquisition (TikTok, Instagram, YouTube, Meta Ads, Apple Search Ads, influenceurs, UGC, SEO), ses comptes sociaux avec leur nombre d'abonnés, les hooks et formats de contenu qui marchent pour lui, ses pubs, ses forces, ses faiblesses, et ce qu'on devrait copier.
JSON attendu : {"resume","positionnement","monetisation":{"modele","essai","offres":[{"nom","prix"}],"paywall"},"revenus":{"mensuel_usd": nombre entier en dollars (pas de fourchette : prends le milieu), "telechargements_mois": nombre entier,"source","confiance":"haute|moyenne|basse"},"canaux":[{"canal","detail","intensite":"fort|moyen|faible"}],"comptes":[{"reseau","compte","abonnes": nombre entier ou null}],"hooks":[],"formats":[],"pubs","forces":[],"faiblesses":[],"a_copier":[]}`);
    const reviews = row.store_id ? await storeReviews(row.store_id) : [];
    const avis = reviews.length >= 5 ? await llmJson(Reviews, "Tu résumes des avis App Store en français, en phrases courtes et concrètes.", `App : ${row.name}. ${reviews.length} avis récents :\n${reviews.slice(0, 80).map((r) => `[${r.note}★ ${r.pays}] ${r.titre} — ${r.texte}`).join("\n")}\nRends {"aime":[ce que les gens adorent],"deteste":[les plaintes qui reviennent, de la plus fréquente à la moins fréquente],"demandes":[fonctionnalités réclamées]}`).catch(() => null) : null;
    const recent = reviews.length ? { nombre: reviews.length, note: reviews.reduce((a, r) => a + r.note, 0) / reviews.length } : null;
    await db.from("competitors").update({ store: store ? { ...store, avis_recents: recent } : null, marketing: { ...marketing, avis }, sources, icon_url: store?.icone ?? null, store_url: store?.url ?? null, statut: "pret", analysed_at: new Date().toISOString() }).eq("id", id);
    const errors = await enrichCompetitor(db, id, row.store_id);
    return { ok: true, errors };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : "Erreur.";
    await db.from("competitors").update({ statut: "erreur", erreur: msg }).eq("id", id);
    throw e;
  }
}

/** Les apps App Store qui portent un nom : pour choisir le bon concurrent avant de l'analyser. */
export async function proposeApps(term: string) {
  const [us, fr] = await Promise.all([searchStore(term, "us", 8).catch(() => []), searchStore(term, "fr", 8).catch(() => [])]);
  const seen = new Set<number>();
  return [...us, ...fr].filter((a) => !seen.has(a.trackId) && seen.add(a.trackId)).slice(0, 8).map((a) => ({
    store_id: String(a.trackId), nom: a.trackName, editeur: a.sellerName, icone: a.artworkUrl100 ?? null, note: a.averageUserRating ?? null, avis: a.userRatingCount ?? 0, categorie: a.primaryGenreName ?? null,
  }));
}

/** Ajoute un concurrent depuis un nom ou un lien App Store, puis l'analyse. */
export async function addCompetitor(db: SupabaseClient, input: { query: string; app: string | null; who: string }) {
  const q = input.query.trim();
  const idInUrl = /id(\d{6,})/.exec(q)?.[1] ?? (/^\d{6,}$/.test(q) ? q : null);
  const hit = idInUrl ? (await itunes(`lookup?id=${idInUrl}&country=us`))[0] ?? (await itunes(`lookup?id=${idInUrl}&country=fr`))[0] : (await searchStore(q, "us", 5))[0] ?? (await searchStore(q, "fr", 5))[0];
  if (!hit) throw new Error(`« ${q} » introuvable sur l'App Store.`);
  const { data, error } = await db.from("competitors").upsert({ app_slug: input.app ?? "general", name: hit.trackName, store_id: String(hit.trackId), store_url: hit.trackViewUrl, icon_url: hit.artworkUrl512 ?? hit.artworkUrl100 ?? null, created_by: input.who }, { onConflict: "app_slug,store_id" }).select("id").single();
  if (error) throw new Error(error.message);
  await analyseCompetitor(db, data.id);
  const { data: after } = await db.from("competitors").select("ads").eq("id", data.id).single();
  const page = (after?.ads as { page?: { id: string; name: string } | null } | null)?.page ?? null;
  return { id: data.id, page };
}

/** Trouve les concurrents connus d'une de nos apps : mots-clés, recherche App Store dans 3 pays, filtre sur le nombre de notes. */
export async function discoverCompetitors(db: SupabaseClient, input: { app: string; who: string }) {
  const [{ data: app }, { data: settings }, { data: listing }, { data: project }] = await Promise.all([
    db.from("apps").select("name, bundle_id, asc_app_id").eq("slug", input.app).single(),
    db.from("dev_app_settings").select("pitch, scan").eq("app_slug", input.app).maybeSingle(),
    db.from("dev_listings").select("description, mots_cles").eq("app_slug", input.app).eq("locale", "en-US").maybeSingle(),
    db.from("dev_projects").select("idee").eq("app_slug", input.app).maybeSingle(),
  ]);
  if (!app) throw new Error("App inconnue.");
  // La vraie fiche App Store de notre app : la meilleure description de ce qu'elle fait.
  const storeId = (settings?.scan as { asc?: { app_id?: string } } | null)?.asc?.app_id ?? app.asc_app_id;
  const own = storeId ? await storeData(storeId).catch(() => null) : null;
  const pitch = [settings?.pitch, project?.idee, own ? `Catégorie App Store : ${own.categorie}. ${own.description?.slice(0, 900)}` : null, listing?.description?.slice(0, 600)].filter(Boolean).join("\n");
  if (!pitch) throw new Error("Décris d'abord l'app (Fiche App Store → « Ce que fait l'app ») : sans description, l'agent chercherait au hasard.");
  const { termes } = await llmJson(z.object({ termes: z.array(s(40)).min(1).transform((a) => a.slice(0, 6)) }),
    "Tu fais de l'ASO. Tu donnes les recherches App Store en anglais que tapent les utilisateurs qui veulent ce type d'app.",
    `App : ${app.name}. ${pitch ? `Ce qu'elle fait : ${pitch}` : ""} ${listing?.mots_cles ? `Mots-clés : ${listing.mots_cles}` : ""}\nRends {"termes": [6 recherches courtes, de la plus générique à la plus précise]}.`);
  const found = new Map<number, ItunesApp>();
  for (const term of termes) for (const c of ["us", "gb", "fr"]) for (const a of await searchStore(term, c, 15).catch(() => [])) if (!found.has(a.trackId)) found.set(a.trackId, a);
  const { data: existing } = await db.from("competitors").select("store_id").eq("app_slug", input.app);
  const known = new Set((existing ?? []).map((e) => e.store_id));
  const ours = /vik ?studios|maxkender/i;
  const pool = [...found.values()]
    .filter((a) => (a.userRatingCount ?? 0) >= MIN_RATINGS && !ours.test(a.sellerName) && a.bundleId !== app.bundle_id && String(a.trackId) !== storeId && !known.has(String(a.trackId)));
  const sameCategory = pool.filter((a) => own?.categorie && (a.primaryGenreName === own.categorie || (a.genres ?? []).includes(own.categorie)));
  const picks = (sameCategory.length >= 3 ? sameCategory : pool)
    .sort((a, b) => (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0))
    .slice(0, 6);
  if (!picks.length) return { ajoutes: 0, termes };
  const { data: rows } = await db.from("competitors").upsert(picks.map((a) => ({ app_slug: input.app, name: a.trackName, store_id: String(a.trackId), store_url: a.trackViewUrl, icon_url: a.artworkUrl512 ?? a.artworkUrl100 ?? null, created_by: input.who })), { onConflict: "app_slug,store_id" }).select("id");
  await Promise.allSettled((rows ?? []).map((r) => analyseCompetitor(db, r.id)));
  return { ajoutes: rows?.length ?? 0, termes };
}
