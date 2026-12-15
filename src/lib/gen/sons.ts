import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { importAds } from "@/lib/pubs/importer";
import { launchRender } from "@/lib/pubs/recording";

/** Copie la vidéo d'une pub de la veille dans le stockage du QG (les liens Meta expirent). */
export async function copyVeilleVideo(db: SupabaseClient, ad: { id: string; video_url: string | null }) {
  if (!ad.video_url || !/^https:\/\/[a-z0-9.-]+\.(fbcdn\.net|facebook\.com)\//.test(ad.video_url)) throw new Error("Pas de vidéo.");
  const path = `veille/${ad.id}.mp4`;
  const { data: there } = await db.storage.from("creas").list("veille", { search: `${ad.id}.mp4` });
  if (there?.some((f) => f.name === `${ad.id}.mp4`)) return path;
  const res = await fetch(ad.video_url, { cache: "no-store", signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`Vidéo plus disponible chez Meta (${res.status}) : réimporte ce concurrent.`);
  const { error } = await db.storage.from("creas").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: "video/mp4" });
  if (error) throw new Error(error.message);
  return path;
}

const shuffle = <T,>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

/**
 * Sons des concurrents : importe les concurrents encore vides, copie leurs pubs vidéo dans le stockage,
 * garde les plus durables comme musiques, les répartit sur toutes les créas en cours et relance le rendu.
 */
export async function sonsConcurrents(db: SupabaseClient, q: { who: string; parPage?: number; appliquer?: boolean; lancer?: boolean; importer?: boolean; budget?: number }) {
  const parPage = Math.min(12, Math.max(1, q.parPage ?? 8));
  const notes: string[] = [];

  // 1. Concurrents sans aucune pub importée (ex. Vocabulary).
  const { data: concs } = await db.from("ads_concurrents").select("id, nom, page_id, app_slug");
  const t0 = Date.now();
  for (const c of q.importer === false ? [] : concs ?? []) {
    const { count } = await db.from("ads_veille").select("id", { count: "exact", head: true }).eq("page_id", c.page_id);
    if (count) continue;
    try {
      const r = (await importAds(db, { page_id: c.page_id, page_name: c.nom, app_slug: c.app_slug, who: q.who })) as { page_name?: string };
      if (c.nom.startsWith("Page ") && r.page_name) await db.from("ads_concurrents").update({ nom: r.page_name }).eq("id", c.id);
      notes.push(`${c.nom} importé`);
    } catch (e) {
      notes.push(`${c.nom} : ${e instanceof Error ? e.message : e}`);
    }
  }

  // 2. Les pubs vidéo des concurrents, les plus durables d'abord (une pub qui tourne longtemps marche).
  const pages = (concs ?? []).map((c) => c.page_id);
  const { data: ads } = await db.from("ads_veille").select("id, page_id, page_name, video_url, jours, format_id").in("page_id", pages).eq("media", "video").not("video_url", "is", null).order("jours", { ascending: false, nullsFirst: false });
  const { data: deja } = await db.from("ads_assets").select("id, source").eq("type", "son").like("source", "veille:%");
  const pris = new Map((deja ?? []).map((s) => [String(s.source).slice(7), s.id as string]));
  const sons: string[] = [];
  const parNom = new Map<string, number>();
  // Copies en parallèle (6 à la fois) pour tenir dans le temps d'une requête.
  const list = ads ?? [];
  const ok = new Set<string>();
  // Copie limitée dans le temps (une requête Vercel s'arrête à 5 min) ; le reste sera copié au prochain passage.
  const budget = q.budget ?? 120_000;
  for (let i = 0; i < list.length && Date.now() - t0 < budget; i += 6) {
    await Promise.all(list.slice(i, i + 6).map((ad) => copyVeilleVideo(db, ad).then(() => ok.add(ad.id), () => {})));
  }
  for (const ad of list) {
    if (!ok.has(ad.id)) continue;
    // Pas de pubs où quelqu'un parle : on veut des musiques.
    if (["ugc-ia", "ugc-parle", "broll-voix"].includes(String(ad.format_id))) continue;
    const nom = String(ad.page_name ?? "Concurrent");
    const tag = nom.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, "") || "concurrent";
    // Toutes les vidéos sont gardées pour l'étude ; seules les plus durables deviennent des musiques.
    if ((parNom.get(tag) ?? 0) >= parPage) continue;
    parNom.set(tag, (parNom.get(tag) ?? 0) + 1);
    if (pris.has(ad.id)) { sons.push(pris.get(ad.id)!); continue; }
    const { data: row, error } = await db.from("ads_assets").insert({ app_slug: null, type: "son", nom: `${nom} · ${parNom.get(tag)}`, fichier: `veille/${ad.id}.mp4`, taille: null, tags: ["musique", tag, "concurrent", ...(/japan|kiku/i.test(nom) ? ["japonais"] : [])], formats: [], source: `veille:${ad.id}`, licence: "À vérifier (son d'une pub)", meta: { veille: ad.id, page: nom }, created_by: q.who }).select("id").single();
    if (!error && row) sons.push(row.id);
  }
  const copiees = ok.size;
  const reste = list.length - copiees;
  if (!sons.length && reste) return { sons: 0, videos: copiees, reste, creas: 0, notes };
  if (!sons.length) throw new Error(notes.join(" · ") || "Aucune vidéo de concurrent récupérable : réimporte-les.");

  // 3. Répartition sur toutes les créas en cours, puis rendu.
  let creas = 0;
  if (q.appliquer !== false && !reste) {
    const { data: list } = await db.from("gen_creas").select("id").neq("statut", "jetee");
    let pool: string[] = [];
    for (const c of list ?? []) {
      if (!pool.length) pool = shuffle(sons);
      await db.from("gen_creas").update({ musique: pool.pop(), statut: "en_attente", erreur: null, rendu_job: null, rendu_claim: null, updated_at: new Date().toISOString() }).eq("id", c.id);
      creas++;
    }
    if (creas && q.lancer !== false) await launchRender(db, { who: q.who });
  }
  return { sons: sons.length, videos: copiees, reste, creas, notes };
}
