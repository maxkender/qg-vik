import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT, MODEL } from "@/lib/assistant/gemini";
import { envoyer } from "@/lib/gen/moments";
import { LANGUES } from "@/lib/pubs/lang";

const FILES = "https://generativelanguage.googleapis.com";

/** Le verdict du contrôle : gardé dans props.qa de la créa. */
export type Qa = { ok: boolean; note: number; problemes: string[]; le: string };

const CRITERES = [
  "texte illisible (trop petit, sans contraste, coupé, hors écran, superposé)",
  "texte dans une autre langue que celle attendue",
  "écran noir, image figée ou plan vide",
  "plan sans rapport avec ce que dit le texte (ex. le texte parle d'un quiz et on voit autre chose)",
  "musique qui s'arrête avant la fin, ou silence",
  "visage ou vidéo qui fait clairement faux (IA, déformations, personne dans l'écran du téléphone, bandes noires)",
  "faute d'orthographe ou phrase bancale",
];

/** Gemini regarde la créa rendue et la note. Une créa ratée est signalée, avec ses défauts, avant que quelqu'un la voie. */
export async function controler(db: SupabaseClient, id: string): Promise<Qa | null> {
  const key = process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;
  if (!key) return null;
  const { data: c } = await db.from("gen_creas").select("id, nom, langue, fichier, hook_texte, props").eq("id", id).single();
  if (!c?.fichier) return null;
  const { data: s } = await db.storage.from("creas").createSignedUrl(c.fichier as string, 900);
  if (!s) return null;
  const src = await fetch(s.signedUrl);
  if (!src.ok) return null;
  const buf = Buffer.from(await src.arrayBuffer());
  const f = await envoyer(key, buf, "video/mp4", String(c.nom));
  const langue = LANGUES[c.langue as string] ?? c.langue;
  const prompt = `Tu es le contrôle qualité d'une agence qui fait des pubs TikTok / Reels. Regarde cette pub en entier, image et son.
Langue attendue de tous les textes à l'écran : ${langue}.
${c.hook_texte ? `Accroche prévue : « ${c.hook_texte} »\n` : ""}Défauts à chercher :
${CRITERES.map((x) => `- ${x}`).join("\n")}
Réponds en JSON : ok (vrai seulement si aucun défaut gênant), note de 1 à 10 (qualité globale d'une pub prête à lancer), problemes = liste de phrases courtes en français, chacune avec le moment (ex. « 0:04 texte blanc illisible sur fond clair »). Liste vide si rien.`;
  try {
    const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ fileData: { mimeType: "video/mp4", fileUri: f.uri } }, { text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" }, note: { type: "NUMBER" }, problemes: { type: "ARRAY", items: { type: "STRING" } } }, required: ["ok", "note", "problemes"] } },
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const out = JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as Partial<Qa>;
    const qa: Qa = { ok: Boolean(out.ok), note: Math.max(1, Math.min(10, Math.round(Number(out.note) || 1))), problemes: (out.problemes ?? []).map(String).slice(0, 8), le: new Date().toISOString() };
    // Relu juste avant d'écrire : une modification faite entre-temps n'est pas écrasée.
    const { data: now } = await db.from("gen_creas").select("props, fichier").eq("id", id).single();
    if (now?.fichier !== c.fichier) return qa;
    await db.from("gen_creas").update({ props: { ...((now?.props as object) ?? {}), qa } }).eq("id", id);
    return qa;
  } finally {
    await fetch(`${FILES}/v1beta/${f.name}`, { method: "DELETE", headers: { "x-goog-api-key": key } }).catch(() => {});
  }
}
