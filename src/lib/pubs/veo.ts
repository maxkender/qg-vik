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
let liste = "";
// Noms connus, essayés dans l'ordre si la liste des modèles ne montre aucun Veo.
const CONNUS = ["veo-3.1-fast-generate-preview", "veo-3.1-generate-preview", "veo-3.0-fast-generate-001", "veo-3.0-generate-001", "veo-2.0-generate-001"];
async function videoModels(key: string): Promise<string[]> {
  if (process.env.GEMINI_VIDEO_MODEL) return [process.env.GEMINI_VIDEO_MODEL];
  if (cached) return [cached];
  const names: string[] = [];
  let total = 0;
  liste = "";
  let page = "";
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${ENDPOINT}?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { "x-goog-api-key": key }, cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as { models?: { name: string; supportedGenerationMethods?: string[] }[]; nextPageToken?: string; error?: { message?: string } };
    total += data.models?.length ?? 0;
    if (!res.ok) liste = `liste des modèles : ${res.status} ${(data.error?.message ?? "").slice(0, 120)}`;
    // Tout modèle vidéo que la clé voit (Veo ou son successeur), pas seulement les noms connus.
    names.push(...(data.models ?? []).filter((m) => /veo/i.test(m.name) || m.supportedGenerationMethods?.includes("predictLongRunning")).map((m) => m.name.replace(/^models\//, "")));
    if (!data.nextPageToken) break;
    page = data.nextPageToken;
  }
  liste ||= `modèles vidéo vus par la clé : ${names.join(", ") || "aucun"} (sur ${total} modèles)`;
  const byVersion = (x: string, y: string) => y.localeCompare(x, undefined, { numeric: true });
  const vus = [...names.filter((n) => /fast/.test(n)).sort(byVersion), ...names.filter((n) => !/fast/.test(n)).sort(byVersion)];
  return [...new Set([...vus, ...CONNUS])];
}
const brute = () => process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY || "";
// Espaces, guillemets ou retour à la ligne collés avec la clé dans Vercel : on les enlève.
const key = () => { const k = brute().trim().replace(/^["']|["']$/g, ""); if (!k) throw new Error("GEMINI_API_KEY absente."); return k; };
/** Quelle clé est utilisée, sans jamais l'écrire : nom de la variable, propreté, et si c'est l'une des clés Tier 3 connues. */
function quelleCle() {
  const k = key();
  const nomVar = process.env.GEMINI_API_KEY_2 ? "GEMINI_API_KEY_2" : "GEMINI_API_KEY";
  const sale = brute() !== k ? " (espaces ou guillemets enlevés)" : "";
  const tier3 = ["pI1A", "ZS5w", "V9Wg"].some((f) => k.endsWith(f)) ? "c'est une des 3 clés du projet Tier 3" : "ce n'est AUCUNE des 3 clés du projet Tier 3";
  return `clé lue dans ${nomVar}${sale}, ${tier3}`;
}

/** Le cadrage ajouté au prompt : selfie filmé à la main pour les réactions, plan d'ambiance au téléphone sinon. */
function cadrage(categorie: string) {
  // Réalisme : une vraie personne ordinaire filmée au téléphone, pas un mannequin dans un plan de cinéma.
  const brut = "Ordinary everyday person, not a model: average looks, natural imperfect skin with visible pores, slight blemishes and under-eye shadows, messy everyday hair, casual worn clothes. Amateur unedited phone footage: iPhone front camera quality, slightly soft focus, mild digital noise, auto-exposure and white balance shifting a little, no color grading, no cinematic lighting, no shallow depth of field, no bokeh, no glossy CGI look, no beauty filter. Mundane real-life setting with clutter. No text, no subtitles, no logo, no watermark.";
  if (/reaction|ugc|selfie/.test(categorie)) {
    return `Vertical 9:16 selfie video filmed by the person themself on their phone's front camera, held at arm's length slightly below the face, unstable handheld framing with small shakes, face not perfectly centered. Subtle, natural, slightly awkward real reaction, no talking. ${brut}`;
  }
  return `Vertical 9:16 casual video filmed on a phone by a friend or the person themself, handheld, imperfect framing, like a random TikTok story, not an ad. ${brut}`;
}

export type VideoOp = { name: string; categorie: string; prompt: string; app_slug: string | null };

/** Lance N vidéos (4 au plus) ; renvoie les opérations à suivre. */
/** fal.ai : mêmes modèles Veo, payés à la vidéo, quand Google ne les ouvre pas à la clé. Clé FAL_KEY (Vercel). */
const FAL = () => (process.env.FAL_KEY ?? "").trim();
const FAL_MODELE = () => process.env.FAL_VIDEO_MODEL || "fal-ai/veo3/fast";
async function falStart(prompt: string) {
  const res = await fetch(`https://queue.fal.run/${FAL_MODELE()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Key ${FAL()}` },
    body: JSON.stringify({ prompt, aspect_ratio: "9:16", duration: "8s", generate_audio: false }),
  });
  const out = (await res.json().catch(() => ({}))) as { response_url?: string; detail?: unknown };
  if (!res.ok || !out.response_url?.startsWith("https://queue.fal.run/")) throw new Error(`fal.ai (${FAL_MODELE()}) : ${res.status} ${JSON.stringify(out.detail ?? out).slice(0, 200)}`);
  return `fal|${out.response_url}`;
}

export async function startVideos(db: SupabaseClient, q: { categorie: string; prompt: string; n: number; app_slug: string | null; who: string }) {
  if (FAL()) {
    const n = Math.max(1, Math.min(4, q.n));
    const ops: VideoOp[] = [];
    for (let i = 0; i < n; i++) ops.push({ name: await falStart(`${q.prompt.trim()}\n${cadrage(q.categorie)}`), categorie: q.categorie, prompt: q.prompt.trim().slice(0, 600), app_slug: q.app_slug });
    await db.from("ads_video_ops").insert(ops.map((o) => ({ ...o, created_by: q.who })));
    return { ops, modele: FAL_MODELE() };
  }
  const k = key();
  let models = await videoModels(k);
  const n = Math.max(1, Math.min(4, q.n));
  const ops: VideoOp[] = [];
  // Chaque vidéo reçoit une petite consigne de variété pour ne pas sortir quatre fois la même personne.
  const VARIE = ["", " Different person, different place and outfit from the usual.", " A different age and ethnicity, a different city at night.", " A different setting, daytime instead of night."];
  for (let i = 0; i < n; i++) {
    const prompt = `${q.prompt.trim()}${i ? VARIE[i % VARIE.length] : ""}\n${cadrage(q.categorie)}`;
    let out: { name?: string; error?: { message?: string } } = {};
    let status = 0;
    let pg: string | undefined = "allow_all";
    const vus: string[] = [];
    // Premier modèle qui répond : les suivants ne servent que si celui-ci n'existe pas pour cette clé.
    while (models.length) {
      const res = await fetch(`${ENDPOINT}/${models[0]}:predictLongRunning`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k },
        body: JSON.stringify({ instances: [{ prompt }], parameters: { aspectRatio: "9:16", ...(pg ? { personGeneration: pg } : {}) } }),
      });
      status = res.status;
      out = (await res.json().catch(() => ({}))) as typeof out;
      // Certains modèles refusent « allow_all » : on réessaie le même modèle avec « allow_adult », puis sans réglage.
      if (!res.ok && /person/i.test(out.error?.message ?? "") && pg) { pg = pg === "allow_all" ? "allow_adult" : undefined; continue; }
      if (res.ok || ![400, 404].includes(res.status) || !/not found|not supported|unsupported/i.test(out.error?.message ?? "")) break;
      vus.push(`${models[0]} : ${res.status} ${(out.error?.message ?? "").slice(0, 160)}`);
      pg = "allow_all";
      models = models.slice(1);
    }
    // La vraie réponse de Google, modèle par modèle : facturation, modèle retiré, accès en liste d'attente…
    if (!models.length) throw new Error(`Aucun modèle Veo n'accepte cette clé. ${quelleCle()} ; ${liste}. Réponses de Google : ${vus.slice(0, 3).join(" | ")}`);
    cached = models[0];
    if (status < 200 || status >= 300 || !out.name) {
      if (status === 429) { if (ops.length) break; throw new Error("Quota Veo atteint, réessaie dans quelques minutes."); }
      throw new Error(`Veo (${models[0]}) : ${status} ${out.error?.message?.slice(0, 200) ?? ""}`);
    }
    ops.push({ name: out.name, categorie: q.categorie, prompt: q.prompt.trim().slice(0, 600), app_slug: q.app_slug });
  }
  if (ops.length) await db.from("ads_video_ops").insert(ops.map((o) => ({ ...o, created_by: q.who })));
  return { ops, modele: models[0] };
}

/** Où en sont les vidéos lancées ; celles qui sont prêtes sont rangées dans les assets (« proposées », à garder ou jeter). */
export async function followVideos(db: SupabaseClient, q: { who: string }) {
  const k = FAL() ? "" : key();
  const { data: rows } = await db.from("ads_video_ops").select("name, categorie, prompt, app_slug, created_at").order("created_at").limit(12);
  const fini = (name: string) => db.from("ads_video_ops").delete().eq("name", name);
  const restants: VideoOp[] = [];
  let pretes = 0, echecs = 0;
  for (const op of (rows ?? []) as (VideoOp & { created_at: string })[]) {
    const { data: deja } = await db.from("ads_assets").select("id").eq("source", `veo:${op.name}`).maybeSingle();
    if (deja) { await fini(op.name); continue; }
    if (op.name.startsWith("fal|")) {
      const url = op.name.slice(4);
      if (!url.startsWith("https://queue.fal.run/") || !FAL()) { echecs++; await fini(op.name); continue; }
      const h = { Authorization: `Key ${FAL()}` };
      const st = (await (await fetch(`${url}/status`, { headers: h, cache: "no-store" })).json().catch(() => ({}))) as { status?: string };
      if (st.status !== "COMPLETED") {
        if (Date.now() - Date.parse(op.created_at) > 3 * 3600_000) { echecs++; await fini(op.name); } else restants.push(op);
        continue;
      }
      const out = (await (await fetch(url, { headers: h, cache: "no-store" })).json().catch(() => ({}))) as { video?: { url?: string } };
      const vurl = out.video?.url;
      if (!vurl?.startsWith("https://")) { echecs++; await fini(op.name); continue; }
      const vid = await fetch(vurl);
      if (!vid.ok) { echecs++; continue; }
      const buf = Buffer.from(await vid.arrayBuffer());
      const id = crypto.randomUUID();
      const path = `assets/${op.app_slug ?? "commun"}/videos/${id}.mp4`;
      const { error } = await db.storage.from("creas").upload(path, buf, { contentType: "video/mp4" });
      if (error) { echecs++; continue; }
      await db.from("ads_assets").insert({ id, app_slug: op.app_slug, type: "video", nom: op.prompt.slice(0, 60), fichier: path, taille: buf.length, tags: [op.categorie, "ia"], formats: ["9:16"], source: `veo:${op.name}`, licence: "Généré par IA (Veo via fal.ai)", meta: { origine: "ia", modele: FAL_MODELE(), prompt: op.prompt, statut: "proposee" }, created_by: q.who });
      await fini(op.name);
      pretes++;
      continue;
    }
    if (!/^models\/[\w.-]+\/operations\/[\w-]+$/.test(op.name)) { echecs++; await fini(op.name); continue; }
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
