import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT } from "@/lib/assistant/gemini";

/**
 * Images générées par Nano Banana (le modèle d'images de Gemini), à partir d'un prompt.
 * La clé reste GEMINI_API_KEY (Vercel). Le modèle se choisit avec GEMINI_IMAGE_MODEL, sinon on prend
 * le modèle d'images « flash » le plus récent que la clé voit.
 */
let cached: string | null = null;
async function imageModel(key: string) {
  if (process.env.GEMINI_IMAGE_MODEL) return process.env.GEMINI_IMAGE_MODEL;
  if (cached) return cached;
  const res = await fetch(`${ENDPOINT}?pageSize=200`, { headers: { "x-goog-api-key": key }, cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const names = (data.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /image/.test(m.name) && !/imagen/.test(m.name)).map((m) => m.name.replace(/^models\//, ""));
  const pick = names.filter((n) => /flash/.test(n)).sort().reverse()[0] ?? names.sort().reverse()[0];
  if (!pick) throw new Error("Aucun modèle d'images Gemini (Nano Banana) accessible avec cette clé.");
  cached = pick;
  return pick;
}

type Img = { mimeType: string; data: string };

async function one(key: string, model: string, prompt: string, refs: Img[]): Promise<Img | null> {
  const res = await fetch(`${ENDPOINT}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [...refs.map((r) => ({ inlineData: r })), { text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16" } },
    }),
  }).catch(() => null);
  if (!res?.ok) {
    const t = await res?.text().catch(() => "");
    if (res?.status === 429) throw new Error("Quota Nano Banana atteint, réessaie dans une minute.");
    if (res && res.status !== 500) throw new Error(`Nano Banana : ${res.status} ${t?.slice(0, 160) ?? ""}`);
    return null;
  }
  const out = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: Img }[] } }[] };
  return out.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData ?? null;
}

/** Génère N images verticales pour une catégorie de photos ; elles arrivent « proposées », à garder ou jeter. */
export async function generateImages(db: SupabaseClient, q: { categorie: string; prompt: string; n: number; app_slug: string | null; who: string; style?: boolean }) {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const model = await imageModel(key);
  // Les photos déjà gardées de la catégorie servent de référence de style (3 au plus).
  const refs: Img[] = [];
  if (q.style !== false) {
    const { data: rows } = await db.from("ads_assets").select("fichier, meta").eq("type", "image").contains("tags", [q.categorie]).order("created_at", { ascending: false }).limit(30);
    for (const r of (rows ?? []).filter((x) => (x.meta as { statut?: string } | null)?.statut !== "proposee").slice(0, 3)) {
      const { data: blob } = await db.storage.from("creas").download(r.fichier as string);
      if (blob && blob.size < 1_500_000) refs.push({ mimeType: blob.type || "image/jpeg", data: Buffer.from(await blob.arrayBuffer()).toString("base64") });
    }
  }
  const prompt = `${q.prompt}
Image verticale 9:16, plein cadre, photo réaliste comme prise au smartphone (style UGC TikTok / Instagram), lumière naturelle, sans texte, sans logo, sans filigrane.${refs.length ? " Les images jointes donnent le style à suivre (cadrage, lumière, ambiance), pas les personnes." : ""}`;
  const n = Math.max(1, Math.min(8, q.n));
  const results = await Promise.all(Array.from({ length: n }, (_, i) => one(key, model, n > 1 ? `${prompt}\nVariante ${i + 1} sur ${n} : change la personne, le lieu ou l'angle.` : prompt, refs).catch((e: unknown) => (i === 0 ? Promise.reject(e) : null))));
  let ajoutees = 0;
  for (const img of results) {
    if (!img) continue;
    const id = crypto.randomUUID();
    const ext = img.mimeType.includes("png") ? "png" : img.mimeType.includes("webp") ? "webp" : "jpg";
    const path = `assets/${q.app_slug ?? "commun"}/photos/${id}.${ext}`;
    const buf = Buffer.from(img.data, "base64");
    const { error } = await db.storage.from("creas").upload(path, buf, { contentType: img.mimeType });
    if (error) continue;
    const { error: e2 } = await db.from("ads_assets").insert({ id, app_slug: q.app_slug, type: "image", nom: q.prompt.slice(0, 160), fichier: path, taille: buf.length, tags: [q.categorie, "ia"], formats: [], source: `ia:${id}`, licence: "Généré par IA (Gemini)", meta: { origine: "ia", modele: model, prompt: q.prompt, statut: "proposee" }, created_by: q.who });
    if (!e2) ajoutees++;
  }
  return { proposees: ajoutees, ecartees: n - ajoutees, modele: model };
}
