import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Un son pris d'un lien TikTok ou Instagram (Reel), via Apify (APIFY_TOKEN, lecture seule).
 * TikTok donne la piste du son en mp3 ; Instagram donne la vidéo, dont le rendu lit le son.
 */
type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const url = (...v: unknown[]) => (v.find((x) => typeof x === "string" && x.startsWith("https://")) as string | undefined) ?? null;

async function actor(id: string, input: Obj) {
  const tok = (process.env.APIFY_TOKEN ?? "").trim();
  if (!tok) throw new Error("Apify non branché (APIFY_TOKEN).");
  const res = await fetch(`https://api.apify.com/v2/acts/${id}/run-sync-get-dataset-items?timeout=180`, {
    method: "POST", cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(res.status === 401 ? "Apify : jeton refusé." : `Apify : réponse ${res.status}`);
  return (await res.json().catch(() => [])) as Obj[];
}

export async function sonDepuisLien(db: SupabaseClient, q: { lien: string; nom?: string; categorie?: string; who: string }) {
  const lien = q.lien.trim();
  let src: string | null = null, nom = "", plateforme = "";
  if (/^https:\/\/([a-z]+\.)?tiktok\.com\//.test(lien)) {
    plateforme = "tiktok";
    const music = /\/music\//.test(lien);
    const items = await actor("clockworks~tiktok-scraper", music ? { musics: [lien], resultsPerPage: 1 } : { postURLs: [lien], resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false });
    const m = o(items[0]?.musicMeta);
    src = url(m.playUrl, m.musicUrl, o(items[0]?.music).playUrl);
    nom = [m.musicName, m.musicAuthor].filter((x) => typeof x === "string" && x).join(" · ");
  } else if (/^https:\/\/(www\.)?instagram\.com\/(reel|reels|p)\//.test(lien)) {
    plateforme = "instagram";
    const items = await actor("apify~instagram-scraper", { directUrls: [lien], resultsType: "posts", resultsLimit: 1, addParentData: false });
    const it = items[0] ?? {};
    const mi = o(it.musicInfo);
    src = url(it.audioUrl, mi.audio_url, it.videoUrl);
    nom = [mi.song_name, mi.artist_name].filter((x) => typeof x === "string" && x && x !== "Original audio").join(" · ");
  } else {
    throw new Error("Colle un lien TikTok (vidéo ou son) ou Instagram (Reel).");
  }
  if (!src) throw new Error("Pas de son trouvé à ce lien (compte privé ou lien expiré ?).");
  const res = await fetch(src, { cache: "no-store" });
  if (!res.ok) throw new Error(`Son inaccessible (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 60 * 1024 * 1024) throw new Error("Fichier trop lourd.");
  const type = res.headers.get("content-type") ?? "";
  const ext = /audio|mpeg/.test(type) || /\.mp3/.test(src) ? "mp3" : /mp4|video/.test(type) ? "mp4" : "m4a";
  const id = crypto.randomUUID();
  const path = `assets/commun/sons/${id}.${ext}`;
  const { error } = await db.storage.from("creas").upload(path, buf, { contentType: ext === "mp3" ? "audio/mpeg" : ext === "mp4" ? "video/mp4" : "audio/mp4" });
  if (error) throw new Error(error.message);
  const tag = (q.categorie ?? "").trim().toLowerCase().slice(0, 30) || "tendance";
  const titre = (q.nom ?? "").trim().slice(0, 80) || nom.slice(0, 80) || `Son ${plateforme === "tiktok" ? "TikTok" : "Instagram"}`;
  const { data: row, error: e2 } = await db.from("ads_assets").insert({ id, app_slug: null, type: "son", nom: titre, fichier: path, taille: buf.length, tags: ["musique", tag, plateforme], formats: [], source: lien.slice(0, 500), licence: `À vérifier (son ${plateforme === "tiktok" ? "TikTok" : "Instagram"})`, meta: { lien, plateforme }, created_by: q.who }).select("id, nom").single();
  if (e2) throw new Error(e2.message);
  return { son: row, ajoutes: 1 };
}
