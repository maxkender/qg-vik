import "server-only";
import { Readable } from "node:stream";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Upload } from "tus-js-client";

/**
 * Le QG parle à l'OS pour les créateurs (règle 1, décision du 14/12) : gigs, invitations, questionnaire, vidéos.
 * Clés de l'OS uniquement dans les variables Vercel. Le QG ne supprime jamais rien dans l'OS.
 */
export function osDb(): SupabaseClient {
  const url = process.env.OS_SUPABASE_URL;
  const key = process.env.OS_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("OS_SUPABASE_URL ou OS_SUPABASE_SECRET_KEY manquante.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type Createur = {
  id: string; nom: string; actif: boolean; invite: boolean; pays: string | null; langues: string[]; etoiles: number | null; note: string | null;
  questionnaire: { telephone: string; deux_telephones: boolean; visage: string; parler: string; langues: string[]; videos_semaine: number | null; lieux: string[]; note: string | null; updated_at: string } | null;
  signe: boolean; acceptees: number; refusees: number;
};
export type GigOs = { id: string; titre: string; consigne: string; langue: string; nb_videos: number; tarif: number; type: "brut" | "post"; exemple_url: string | null; date_limite: string | null; statut: string; poster_id: string | null; created_at: string; app: string };
export type LivraisonOs = { id: string; gig_id: string; poster_id: string; nom_fichier: string | null; taille: number | null; statut: string; motif: string | null; tiktok_url: string | null; spark_code: string | null; spark_jours: number | null; spark_at: string | null; qg_asset_id: string | null; created_at: string; url: string | null };

/** Tout ce que montre la page Créateurs. */
export async function lireCreateurs() {
  const os = osDb();
  const [q, inv, sig, gigs, liv, apps] = await Promise.all([
    os.from("gig_questionnaires").select("*"),
    os.from("gig_createurs").select("*"),
    os.from("gig_signatures").select("poster_id").eq("version", "v1"),
    os.from("gigs").select("*").order("created_at", { ascending: false }).limit(200),
    os.from("gig_livraisons").select("id, gig_id, poster_id, chemin, nom_fichier, taille, statut, motif, tiktok_url, spark_code, spark_jours, spark_at, qg_asset_id, created_at").order("created_at", { ascending: false }).limit(500),
    os.from("applications").select("id, slug, nom").eq("actif", true),
  ]);
  for (const r of [q, inv, sig, gigs, liv, apps]) if (r.error) throw new Error(`OS : ${r.error.message}`);
  const ids = [...new Set([...(q.data ?? []).map((x) => x.poster_id), ...(inv.data ?? []).map((x) => x.poster_id)])];
  const { data: profils } = ids.length ? await os.from("profiles").select("id, prenom, nom, is_active").in("id", ids) : { data: [] };
  const appDe = new Map((apps.data ?? []).map((a) => [a.id, a.slug as string]));
  const signes = new Set((sig.data ?? []).map((s) => s.poster_id));
  const livs = liv.data ?? [];
  const createurs: Createur[] = ids.map((id) => {
    const p = (profils ?? []).find((x) => x.id === id);
    const i = (inv.data ?? []).find((x) => x.poster_id === id);
    const qq = (q.data ?? []).find((x) => x.poster_id === id) ?? null;
    return {
      id, nom: [p?.prenom, p?.nom].filter(Boolean).join(" ") || "?", actif: p?.is_active ?? false, invite: Boolean(i?.actif),
      pays: i?.pays ?? null, langues: i?.langues ?? [], etoiles: i?.etoiles ?? null, note: i?.note ?? null, questionnaire: qq, signe: signes.has(id),
      acceptees: livs.filter((l) => l.poster_id === id && l.statut === "acceptee").length, refusees: livs.filter((l) => l.poster_id === id && l.statut === "refusee").length,
    };
  });
  // Aperçus des vidéos à décider (liens d'une heure).
  const aVoir = livs.filter((l) => l.statut !== "refusee").slice(0, 120);
  const { data: urls } = aVoir.length ? await os.storage.from("gigs").createSignedUrls(aVoir.map((l) => l.chemin as string), 3600) : { data: [] };
  const url = new Map(aVoir.map((l, k) => [l.id, urls?.[k]?.signedUrl ?? null]));
  return {
    createurs,
    gigs: (gigs.data ?? []).map((g) => ({ ...g, app: appDe.get(g.application_id) ?? "?" })) as GigOs[],
    livraisons: livs.map((l) => { const { chemin, ...reste } = l; void chemin; return { ...reste, url: url.get(l.id) ?? null }; }) as LivraisonOs[],
    apps: (apps.data ?? []).map((a) => ({ id: a.id as string, slug: a.slug as string, nom: a.nom as string })),
  };
}

/** Copie une vidéo acceptée du stockage de l'OS vers les assets du QG, par morceaux (aucune limite de taille). */
export async function copierVersQg(chemin: string, dest: string) {
  const os = osDb();
  const { data: s } = await os.storage.from("gigs").createSignedUrl(chemin, 3600);
  if (!s) throw new Error("Vidéo introuvable dans l'OS.");
  const res = await fetch(s.signedUrl);
  if (!res.ok || !res.body) throw new Error(`Téléchargement impossible (${res.status}).`);
  const taille = Number(res.headers.get("content-length")) || undefined;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SECRET_KEY!;
  await new Promise<void>((ok, ko) => {
    const up = new Upload(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000, 10000],
      headers: { authorization: `Bearer ${key}`, apikey: key, "x-upsert": "true" },
      uploadDataDuringCreation: true,
      chunkSize: 6 * 1024 * 1024,
      uploadSize: taille,
      uploadLengthDeferred: !taille,
      metadata: { bucketName: "creas", objectName: dest, contentType: res.headers.get("content-type") || "video/mp4", cacheControl: "3600" },
      onError: (e) => ko(e),
      onSuccess: () => ok(),
    });
    up.start();
  });
  return taille ?? null;
}
