import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT } from "@/lib/assistant/gemini";

/** Traduction d'une créa par l'IA d'image de Gemini : même visuel, seuls les textes changent de langue. Tout reste dans le QG. */
const MODEL = () => process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
const BUCKET = "creas";
export const LANGUES: Record<string, string> = {
  en: "English (US)", fr: "French", es: "Spanish", de: "German", it: "Italian", pt: "Brazilian Portuguese", nl: "Dutch", pl: "Polish", tr: "Turkish", ja: "Japanese", ko: "Korean",
};
const RATIOS = ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "4:3", "3:2", "5:4"];
const closest = (r: number) => RATIOS.map((x) => { const [a, b] = x.split(":").map(Number); return { x, d: Math.abs(a / b - r) }; }).sort((a, b) => a.d - b.d)[0].x;

async function edit(image: { mime: string; data: string }, langue: string, ratio: number) {
  const key = ((process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY) ?? "").trim();
  if (!key) throw new Error("GEMINI_API_KEY manquante dans Vercel.");
  const prompt = `This is a mobile app ad. Translate every piece of text in the image into ${LANGUES[langue]}, including text shown inside phone screenshots. Keep EVERYTHING else identical: layout, image, people, colors, fonts, font weights, text sizes and positions, emojis, logos and app name. The translation must sound natural and punchy for a native ${LANGUES[langue]} speaker (an ad, not a literal translation), and fit in the same space. Do not add or remove anything.`;
  const res = await fetch(`${ENDPOINT}/${MODEL()}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType: image.mime, data: image.data } }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: closest(ratio) } } }),
  });
  if (!res.ok) {
    if (res.status === 429) throw new Error("quota Gemini atteint, réessaie dans une minute");
    throw new Error(`Gemini ${res.status} (${(await res.text()).slice(0, 160)})`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[] };
  const img = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!img) throw new Error("pas d'image rendue");
  return img;
}

export async function translateCrea(db: SupabaseClient, input: { id: string; langues: string[]; ratio: number; who: string }) {
  const { data: crea, error } = await db.from("ads_creas").select("*").eq("id", input.id).single();
  if (error || !crea) throw new Error("Créa introuvable.");
  if (!crea.fichier || crea.type !== "image") throw new Error("Seules les images se traduisent.");
  const { data: file, error: dl } = await db.storage.from(BUCKET).download(crea.fichier);
  if (dl || !file) throw new Error("Image introuvable dans le stockage.");
  const image = { mime: file.type || "image/png", data: Buffer.from(await file.arrayBuffer()).toString("base64") };
  const faites: string[] = [];
  const erreurs: string[] = [];
  const langues = input.langues.filter((l) => LANGUES[l] && l !== crea.langue);
  for (let i = 0; i < langues.length; i += 3) {
    await Promise.all(langues.slice(i, i + 3).map(async (l) => {
      try {
        const img = await edit(image, l, input.ratio);
        const id = randomUUID();
        const path = `${crea.app_slug}/${id}-${l}.${img.mimeType.includes("jpeg") ? "jpg" : "png"}`;
        const up = await db.storage.from(BUCKET).upload(path, Buffer.from(img.data, "base64"), { contentType: img.mimeType });
        if (up.error) throw new Error(up.error.message);
        const now = new Date().toISOString();
        const root = crea.parent_id ?? crea.id;
        const { error: ins } = await db.from("ads_creas").insert({ id, app_slug: crea.app_slug, titre: crea.titre, fichier: path, type: "image", accroche: null, angle: crea.angle, format: crea.format, style: crea.style, statut: "prete", langue: l, parent_id: root, notes: null, sort_order: 0, created_by: input.who, created_at: now, updated_at: now });
        if (ins) throw new Error(ins.message);
        faites.push(l);
      } catch (e) {
        erreurs.push(`${l.toUpperCase()} : ${e instanceof Error ? e.message : String(e)}`);
      }
    }));
  }
  return { faites, erreurs };
}
