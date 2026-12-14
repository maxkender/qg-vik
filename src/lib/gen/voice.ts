import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Voix-off ElevenLabs. La clé reste dans la variable d'environnement Vercel ELEVENLABS_API_KEY.
 * Le QG ne fait que lire la liste des voix et générer de l'audio : rien n'est publié ni modifié chez ElevenLabs.
 */
const API = "https://api.elevenlabs.io/v1";
const MODEL = "eleven_multilingual_v2";

function key() {
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new Error("ELEVENLABS_API_KEY absente : ajoute la clé dans les variables d'environnement Vercel.");
  return k;
}

export type Voice = { id: string; nom: string; infos: string };

export async function listVoices(): Promise<Voice[]> {
  const res = await fetch(`${API}/voices`, { headers: { "xi-api-key": key() }, cache: "no-store" });
  if (!res.ok) throw new Error(`ElevenLabs : ${res.status}`);
  const data = (await res.json()) as { voices?: { voice_id: string; name: string; labels?: Record<string, string> }[] };
  return (data.voices ?? []).map((v) => ({ id: v.voice_id, nom: v.name, infos: Object.values(v.labels ?? {}).filter(Boolean).join(" · ") }));
}

/** Génère l'audio d'une voix-off et le range dans le stockage ; le même texte avec la même voix n'est généré qu'une fois. */
export async function speak(db: SupabaseClient, q: { voix: string; texte: string }) {
  const hash = createHash("sha256").update(`${q.voix}:${MODEL}:${q.texte}`).digest("hex").slice(0, 16);
  const path = `gen/voix/${hash}.mp3`;
  const { data: exists } = await db.storage.from("creas").list("gen/voix", { search: `${hash}.mp3` });
  if (exists?.some((f) => f.name === `${hash}.mp3`)) return path;
  const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(q.voix)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key(), "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text: q.texte, model_id: MODEL }),
  });
  if (!res.ok) throw new Error(`ElevenLabs : ${res.status} ${(await res.text()).slice(0, 160)}`);
  const { error } = await db.storage.from("creas").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: "audio/mpeg", upsert: true });
  if (error) throw new Error(error.message);
  return path;
}

/** Écrit N textes de voix-off courts (environ 2,5 mots par seconde), dans la langue de la créa. */
export async function writeVoiceScripts(pitch: string, langue: string, n: number, secondes: number, accroches: (string | null)[]): Promise<string[]> {
  const gk = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!gk) throw new Error("GEMINI_API_KEY absente.");
  const { callGemini } = await import("@/lib/assistant/gemini");
  const mots = Math.max(8, Math.round(secondes * 2.5));
  const prompt = `${pitch}
Écris ${n} voix-off de pub TikTok, en langue « ${langue} », d'au plus ${mots} mots chacune, à dire face caméra d'un ton naturel et complice (pas de ton publicitaire).
Chaque voix-off reprend l'idée de son accroche : ${JSON.stringify(accroches.slice(0, n))}.
Elle finit par le nom de l'app. Pas d'emoji, pas de didascalie.
Réponds par un tableau JSON de ${n} chaînes.`;
  const res = await callGemini(gk, "generateContent", { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.9 } });
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as unknown[];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").map((s) => s.slice(0, 600)) : [];
  } catch { return []; }
}
