import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import type { AdsFormat } from "@/lib/types";

export type Img = { mime: string; data: string };
type Item = { id: string; media: "image" | "video"; texte: string; img: Img | null };

/** Les exemples d'images de chaque format (un par format), pour que l'IA comprenne ce que chacun veut dire. */
export async function formatExamples(db: SupabaseClient, formats: AdsFormat[]): Promise<{ id: string; img: Img }[]> {
  const out: { id: string; img: Img }[] = [];
  for (const f of formats.filter((f) => f.exemples.length).slice(0, 8)) {
    const { data } = await db.storage.from("creas").download(f.exemples[0]);
    if (!data || data.size > 1_500_000 || !data.type.startsWith("image/")) continue;
    out.push({ id: f.id, img: { mime: data.type, data: Buffer.from(await data.arrayBuffer()).toString("base64") } });
  }
  return out;
}

/** Range chaque pub dans un des formats définis (ou aucun), d'après son visuel et son texte. Gemini, par paquets de 10. */
export async function classifyFormats(items: Item[], formats: AdsFormat[], examples: { id: string; img: Img }[]): Promise<Record<string, string | null>> {
  const key = ((process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY) ?? "").trim();
  if (!key || !formats.length || !items.length) return {};
  const ids = new Set(formats.map((f) => f.id));
  const intro = [
    { text: `Tu ranges des publicités d'apps mobiles par format créatif. Formats possibles (id — type — nom : description) :\n${formats.map((f) => `${f.id} — ${f.type} — ${f.nom} : ${f.description ?? ""}`).join("\n")}\nUne pub image ne peut avoir qu'un format « statique », une pub vidéo qu'un format « video » (pour une vidéo, tu ne vois que sa première image). Si aucun format ne correspond clairement, mets null.` },
    ...examples.flatMap((e) => [{ text: `Exemple du format ${e.id} :` }, { inlineData: { mimeType: e.img.mime, data: e.img.data } }]),
  ];
  const out: Record<string, string | null> = {};
  for (let i = 0; i < items.length; i += 10) {
    const batch = items.slice(i, i + 10);
    const parts = [...intro, ...batch.flatMap((it) => [{ text: `Pub ${it.id} (${it.media === "video" ? "vidéo" : "image"}) — texte : ${it.texte.slice(0, 300) || "(aucun)"}` }, ...(it.img ? [{ inlineData: { mimeType: it.img.mime, data: it.img.data } }] : [])]), { text: 'Réponds par un objet JSON {"<id de la pub>": "<id du format ou null>"} pour chaque pub.' }];
    const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json", temperature: 0 } }).catch(() => null);
    if (!res?.ok) continue;
    const body = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
    try {
      const json = JSON.parse(body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "{}") as Record<string, unknown>;
      for (const it of batch) { const v = json[it.id]; out[it.id] = typeof v === "string" && ids.has(v) ? v : null; }
    } catch { /* paquet ignoré */ }
  }
  return out;
}
