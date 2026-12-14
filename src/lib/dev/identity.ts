import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const cut = (max: number) => z.string().trim().transform((v) => v.slice(0, max));
import { ENDPOINT } from "@/lib/assistant/gemini";
import { llmJson } from "@/lib/agent/fal";

/** Modèle d'image Gemini. GEMINI_IMAGE_MODEL permet d'en choisir un autre. */
const IMAGE_MODEL = () => process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
const BUCKET = "identite";

export const STYLES: Record<string, string> = {
  minimal: "minimal flat vector, one bold simple symbol, generous padding, 2 colors max, Apple-like restraint",
  doux: "soft 3D, smooth rounded shapes, subtle soft shadows and gentle gradient, friendly and premium",
  glossy: "glossy 3D render, glass and light reflections, vivid but tasteful, depth",
  mascotte: "cute character mascot face, simple and memorable, bold outline-free shapes",
  lettre: "a single bold stylized letter monogram, strong geometric typography, no other text",
  illustre: "rich illustrated scene condensed into an icon, painterly but readable at small size",
};

const Brand = z.object({
  palette: z.array(z.object({ hex: z.string().regex(/^#[0-9a-fA-F]{6}$/), nom: cut(40), role: cut(60) })).min(3).transform((a) => a.slice(0, 6)),
  noms: z.array(cut(30)).transform((a) => a.slice(0, 8)),
  slogans: z.array(cut(90)).transform((a) => a.slice(0, 5)),
  ton: cut(500),
  prompts: z.array(cut(1200)).min(1),
});
export type BrandOut = z.infer<typeof Brand>;

export function brandBrief(input: { app: string; brief: string; style: string; couleur?: string | null; n: number }) {
  return llmJson(Brand,
    "Tu es directeur artistique pour des apps iOS grand public qui se vendent bien (abonnements). Tu proposes une identité visuelle nette, mémorable, lisible en petit.",
    `App : ${input.app}
Ce qu'elle fait : ${input.brief}
Style d'icône voulu : ${STYLES[input.style] ?? input.style}
${input.couleur ? `Couleur imposée : ${input.couleur}` : ""}
Rends :
- palette : 5 couleurs hex (primaire, secondaire, accent, fond clair, texte), nom court en français et rôle ;
- noms : 6 idées de nom d'app courtes (garde « ${input.app} » en premier si c'est déjà un vrai nom) ;
- slogans : 4 sous-titres App Store en anglais, 30 caractères max ;
- ton : 2 phrases en français sur le ton et l'univers visuel ;
- prompts : ${input.n} prompts EN ANGLAIS, tous différents (concepts variés), chacun décrit UNE icône d'app : le symbole, les couleurs hex de la palette, le fond. Pas de texte dans l'icône.`);
}

const ICON_RULES = "Square 1:1 iOS app icon artwork, full-bleed background filling the whole square edge to edge, NO rounded corners, NO border, NO device frame, NO text or letters unless asked, single centered subject, high contrast, readable at 60px, professional App Store quality.";

/** Une icône générée (PNG en base64). Avec une image de départ, c'est une retouche. */
async function generate(prompt: string, base?: { mime: string; data: string }) {
  const key = ((process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY) ?? "").trim();
  if (!key) throw new Error("GEMINI_API_KEY manquante dans Vercel.");
  const parts: Record<string, unknown>[] = [{ text: base ? `Edit this app icon: ${prompt}. Keep it a ${ICON_RULES}` : `${prompt}. ${ICON_RULES}` }];
  if (base) parts.push({ inlineData: { mimeType: base.mime, data: base.data } });
  const res = await fetch(`${ENDPOINT}/${IMAGE_MODEL()}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } } }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    if (res.status === 429) throw new Error("Quota d'images Gemini atteint. Réessaie dans une minute.");
    if (res.status === 404) throw new Error(`Le modèle d'image « ${IMAGE_MODEL()} » est introuvable.`);
    throw new Error(`Gemini image : réponse ${res.status} (${detail})`);
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[] };
  const img = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!img) throw new Error("Gemini n'a pas rendu d'image (refus ou prompt trop vague).");
  return img;
}

/** Génère une icône, la range dans le stockage « identite » et l'ajoute à dev_icons. */
export async function makeIcon(db: SupabaseClient, input: { app: string; prompt: string; parentId?: string | null; who: string }) {
  let base: { mime: string; data: string } | undefined;
  if (input.parentId) {
    const { data: parent } = await db.from("dev_icons").select("url").eq("id", input.parentId).single();
    if (parent) {
      const r = await fetch(parent.url);
      if (r.ok) base = { mime: r.headers.get("content-type") || "image/png", data: Buffer.from(await r.arrayBuffer()).toString("base64") };
    }
  }
  const img = await generate(input.prompt, base);
  const ext = img.mimeType.includes("jpeg") ? "jpg" : "png";
  const id = crypto.randomUUID();
  const path = `${input.app}/${id}.${ext}`;
  const { error } = await db.storage.from(BUCKET).upload(path, Buffer.from(img.data, "base64"), { contentType: img.mimeType, upsert: false });
  if (error) throw new Error(`Stockage : ${error.message}`);
  const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { error: e2 } = await db.from("dev_icons").insert({ id, app_slug: input.app, path, url, prompt: input.prompt, parent_id: input.parentId ?? null, created_by: input.who });
  if (e2) throw new Error(e2.message);
  return { id, url };
}

/** Brief + palette + n icônes, rangés dans dev_brand et dev_icons. */
export async function runIdentity(db: SupabaseClient, input: { app: string; name: string; brief: string; style: string; couleur: string | null; n: number; who: string }) {
  const b = await brandBrief({ app: input.name, brief: input.brief, style: input.style, couleur: input.couleur, n: input.n });
  await db.from("dev_brand").upsert({ app_slug: input.app, brief: input.brief, style: input.style, couleur: input.couleur, palette: b.palette, noms: b.noms, slogans: b.slogans, ton: b.ton, updated_at: new Date().toISOString() });
  const icons = await Promise.allSettled(b.prompts.slice(0, input.n).map((prompt) => makeIcon(db, { app: input.app, prompt, who: input.who })));
  const ok = icons.filter((r) => r.status === "fulfilled").length;
  const fail = icons.find((r): r is PromiseRejectedResult => r.status === "rejected");
  return { ok, error: ok ? undefined : fail ? String(fail.reason instanceof Error ? fail.reason.message : fail.reason) : undefined };
}
