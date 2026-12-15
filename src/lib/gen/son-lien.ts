import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Un son pris d'un lien TikTok ou Instagram (Reel), via Apify (APIFY_TOKEN, lecture seule).
 * TikTok donne la piste du son en mp3 ; Instagram donne la vidéo, dont le rendu lit le son.
 */
type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const url = (...v: unknown[]) => (v.find((x) => typeof x === "string" && x.startsWith("https://")) as string | undefined) ?? null;

export async function actor(id: string, input: Obj) {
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

/** Hashtags de la niche par app : les vidéos qui y marchent donnent les sons du moment. */
const NICHE: Record<string, string[]> = {
  artura: ["arthistory", "histoiredelart", "arttok", "museum", "paintings", "doomscrolling", "culturegenerale"],
};

/**
 * Sons TikTok du moment dans notre niche : on lit les vidéos récentes des hashtags (Apify, lecture seule),
 * on classe les sons par nombre de vidéos puis par vues, et on importe les meilleurs pas encore dans Assets.
 */
export async function sonsTendance(db: SupabaseClient, q: { app?: string; n?: number; who: string }) {
  const tags = NICHE[q.app ?? "artura"] ?? NICHE.artura;
  const items = await actor("clockworks~tiktok-scraper", { hashtags: tags, resultsPerPage: 25, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false });
  type S = { id: string; nom: string; src: string; videos: number; vues: number };
  const par = new Map<string, S>();
  for (const it of items) {
    const m = o(it.musicMeta);
    const id = String(m.musicId ?? "");
    const src = url(m.playUrl);
    if (!id || !src) continue;
    const s = par.get(id) ?? { id, nom: [m.musicName, m.musicAuthor].filter((x) => typeof x === "string" && x).join(" · ").slice(0, 80) || "Son TikTok", src, videos: 0, vues: 0 };
    s.videos++; s.vues += Number(it.playCount ?? 0) || 0;
    par.set(id, s);
  }
  const { data: deja } = await db.from("ads_assets").select("source").eq("type", "son").like("source", "tiktok:music:%");
  const vus = new Set((deja ?? []).map((d) => d.source as string));
  const top = [...par.values()].filter((s) => !vus.has(`tiktok:music:${s.id}`)).sort((a, b) => b.videos - a.videos || b.vues - a.vues).slice(0, Math.min(20, q.n ?? 12));
  let ajoutes = 0;
  for (const s of top) {
    const res = await fetch(s.src, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 20_000 || buf.length > 30 * 1024 * 1024) continue;
    const id = crypto.randomUUID();
    const path = `assets/commun/sons/${id}.mp3`;
    const { error } = await db.storage.from("creas").upload(path, buf, { contentType: "audio/mpeg" });
    if (error) continue;
    await db.from("ads_assets").insert({ id, app_slug: null, type: "son", nom: s.nom, fichier: path, taille: buf.length, tags: ["musique", "tendance", "tiktok", "a-valider", ...(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(s.nom) ? ["japonais"] : [])], formats: [], source: `tiktok:music:${s.id}`, licence: "À vérifier (son TikTok)", meta: { plateforme: "tiktok", videos: s.videos, vues: s.vues, hashtags: tags }, created_by: q.who });
    ajoutes++;
  }
  return { n: ajoutes, trouves: par.size };
}
