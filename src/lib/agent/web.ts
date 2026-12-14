import "server-only";
import type { z } from "zod";
import { ENDPOINT, MODEL } from "@/lib/assistant/gemini";

export type Source = { title: string; url: string };

/**
 * Agent de recherche : Gemini avec Google Search. Il cherche sur le web, puis rend un JSON validé par zod,
 * avec les pages qu'il a réellement consultées. Lecture seule.
 */
export async function webJson<T>(schema: z.ZodType<T>, system: string, prompt: string): Promise<{ data: T; sources: Source[] }> {
  const key = ((process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY) ?? "").trim();
  if (!key) throw new Error("GEMINI_API_KEY manquante dans Vercel.");
  const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
    method: "POST", cache: "no-store",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: `${system}\nCherche sur le web avant de répondre. N'invente aucun chiffre : si tu ne trouves pas, mets null. Réponds uniquement par un objet JSON valide, sans texte autour ni balises.` }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.2 },
    }),
  });
  if (!res.ok) throw new Error(`Recherche web : réponse ${res.status} (${(await res.text()).slice(0, 160)})`);
  type Out = { candidates?: { content?: { parts?: { text?: string }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[] };
  const out = (await res.json()) as Out;
  const c = out.candidates?.[0];
  const text = c?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Recherche web : pas de JSON dans la réponse");
  let json: unknown;
  try { json = JSON.parse(text.slice(start, end + 1)); } catch { throw new Error("Recherche web : JSON illisible"); }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new Error(`Recherche web : JSON refusé (${parsed.error.issues.slice(0, 2).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")})`);
  const seen = new Set<string>();
  const sources = (c?.groundingMetadata?.groundingChunks ?? [])
    .map((g) => ({ url: g.web?.uri ?? "", title: g.web?.title ?? "" }))
    .filter((s) => s.url && !seen.has(s.title + s.url) && seen.add(s.title + s.url))
    .slice(0, 20);
  return { data: parsed.data, sources };
}
