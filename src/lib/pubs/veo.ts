import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT } from "@/lib/assistant/gemini";

/**
 * Vidéos générées par Veo (le modèle vidéo de Gemini), à partir d'un prompt. Même clé que Nano Banana : GEMINI_API_KEY.
 * Le modèle se choisit avec GEMINI_VIDEO_MODEL, sinon le Veo « fast » le plus récent que la clé voit.
 * Une vidéo prend une à trois minutes : on lance, puis la page demande où ça en est.
 */
const BASE = ENDPOINT.replace(/\/models$/, "");
let cached: string | null = null;
async function videoModel(key: string) {
  if (process.env.GEMINI_VIDEO_MODEL) return process.env.GEMINI_VIDEO_MODEL;
  if (cached) return cached;
  const res = await fetch(`${ENDPOINT}?pageSize=200`, { headers: { "x-goog-api-key": key }, cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const names = (data.models ?? []).filter((m) => /veo/.test(m.name) && (m.supportedGenerationMethods ?? ["predictLongRunning"]).includes("predictLongRunning")).map((m) => m.name.replace(/^models\//, ""));
  const byVersion = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
  const pick = names.filter((n) => /fast/.test(n)).sort(byVersion)[0] ?? names.sort(byVersion)[0];
  if (!pick) throw new Error("Aucun modèle vidéo Veo accessible avec cette clé Gemini.");
  cached = pick;
  return pick;
}
const key = () => { const k = process.env.GEMINI_API_KEY; if (!k) throw new Error("GEMINI_API_KEY absente."); return k; };

/** Le cadrage ajouté au prompt : selfie filmé à la main pour les réactions, plan d'ambiance au téléphone sinon. */
function cadrage(categorie: string) {
  if (/reaction|ugc|selfie/.test(categorie)) {
    return "Vertical 9:16 front-camera selfie video, smartphone held at arm's length slightly below the face, low angle looking up, like a real iPhone selfie video. Natural handheld shake and small wobbles of the phone as the person reacts. Realistic skin, natural lighting, no talking, no text, no subtitles, no logo, no watermark, no distortion.";
  }
  return "Vertical 9:16 b-roll shot filmed on a smartphone, handheld, natural light, realistic and authentic like a TikTok or Instagram video, subtle camera movement, no text, no subtitles, no logo, no watermark, no distortion.";
}

export type VideoOp = { name: string; categorie: string; prompt: string; app_slug: string | null };

/** Lance N vidéos (4 au plus) ; renvoie les opérations à suivre. */
export async function startVideos(db: SupabaseClient, q: { categorie: string; prompt: string; n: number; app_slug: string | null; who: string }) {
  const k = key();
  const model = await videoModel(k);
  const n = Math.max(1, Math.min(4, q.n));
  const ops: VideoOp[] = [];
  // Chaque vidéo reçoit une petite consigne de variété pour ne pas sortir quatre fois la même personne.
  const VARIE = ["", " Different person, different place and outfit from the usual.", " A different age and ethnicity, a different city at night.", " A different setting, daytime instead of night."];
  for (let i = 0; i < n; i++) {
    const prompt = `${q.prompt.trim()}${i ? VARIE[i % VARIE.length] : ""}\n${cadrage(q.categorie)}`;
    const res = await fetch(`${ENDPOINT}/${model}:predictLongRunning`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": k },
      body: JSON.stringify({ instances: [{ prompt }], parameters: { aspectRatio: "9:16", personGeneration: "allow_all" } }),
    });
    const out = (await res.json().catch(() => ({}))) as { name?: string; error?: { message?: string } };
    if (!res.ok || !out.name) {
      if (res.status === 429) { if (ops.length) break; throw new Error("Quota Veo atteint, réessaie dans quelques minutes."); }
      throw new Error(`Veo : ${res.status} ${out.error?.message?.slice(0, 200) ?? ""}`);
    }
    ops.push({ name: out.name, categorie: q.categorie, prompt: q.prompt.trim().slice(0, 600), app_slug: q.app_slug });
  }
  if (ops.length) await db.from("ads_video_ops").insert(ops.map((o) => ({ ...o, created_by: q.who })));
  return { ops, modele: model };
}

/** Où en sont les vidéos lancées ; celles qui sont prêtes sont rangées dans les assets (« proposées », à garder ou jeter). */
export async function followVideos(db: SupabaseClient, q: { who: string }) {
  const k = key();
  const { data: rows } = await db.from("ads_video_ops").select("name, categorie, prompt, app_slug, created_at").order("created_at").limit(12);
  const fini = (name: string) => db.from("ads_video_ops").delete().eq("name", name);
  const restants: VideoOp[] = [];
  let pretes = 0, echecs = 0;
  for (const op of (rows ?? []) as (VideoOp & { created_at: string })[]) {
    if (!/^models\/veo[\w.-]*\/operations\/[\w-]+$/.test(op.name)) { echecs++; await fini(op.name); continue; }
    const { data: deja } = await db.from("ads_assets").select("id").eq("source", `veo:${op.name}`).maybeSingle();
    if (deja) { await fini(op.name); continue; }
    const res = await fetch(`${BASE}/${op.name}`, { headers: { "x-goog-api-key": k }, cache: "no-store" });
    const st = (await res.json().catch(() => ({}))) as { done?: boolean; error?: { message?: string }; response?: { generateVideoResponse?: { generatedSamples?: { video?: { uri?: string } }[]; raiMediaFilteredReasons?: string[] } } };
    if (!res.ok || st.error || Date.now() - Date.parse(op.created_at) > 3 * 3600_000) { echecs++; await fini(op.name); continue; }
    if (!st.done) { restants.push(op); continue; }
    const uri = st.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
    if (!uri || !uri.startsWith("https://generativelanguage.googleapis.com/")) { echecs++; await fini(op.name); continue; }
    const vid = await fetch(uri, { headers: { "x-goog-api-key": k }, redirect: "follow" });
    if (!vid.ok) { echecs++; continue; }
    const buf = Buffer.from(await vid.arrayBuffer());
    const id = crypto.randomUUID();
    const path = `assets/${op.app_slug ?? "commun"}/videos/${id}.mp4`;
    const { error } = await db.storage.from("creas").upload(path, buf, { contentType: "video/mp4" });
    if (error) { echecs++; continue; }
    await db.from("ads_assets").insert({ id, app_slug: op.app_slug, type: "video", nom: op.prompt.slice(0, 60), fichier: path, taille: buf.length, tags: [op.categorie, "ia"], formats: ["9:16"], source: `veo:${op.name}`, licence: "Généré par IA (Veo)", meta: { origine: "ia", modele: op.name.split("/")[1], prompt: op.prompt, statut: "proposee" }, created_by: q.who });
    await fini(op.name);
    pretes++;
  }
  return { restants: restants.length, pretes, echecs };
}
