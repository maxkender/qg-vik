import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT, MODEL } from "@/lib/assistant/gemini";

/** Un passage d'une vidéo de l'app : ce qu'on y voit, et si le tableau remplit l'écran. */
export type Moment = { debut: number; fin: number; quoi: string; immersif: boolean };
export type Candidat = Moment & { src: string; fil?: boolean };

const FILES = "https://generativelanguage.googleapis.com";

/** Met la vidéo chez Gemini (Files API, envoi en une fois) et attend qu'elle soit lisible. */
export async function envoyer(key: string, bytes: Buffer, mime: string, nom: string) {
  const start = await fetch(`${FILES}/upload/v1beta/files`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(bytes.length), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: nom.slice(0, 100) } }),
  });
  const url = start.headers.get("x-goog-upload-url");
  if (!url) throw new Error(`Envoi à Gemini refusé (${start.status}).`);
  const up = await fetch(url, { method: "POST", headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Length": String(bytes.length) }, body: new Uint8Array(bytes) });
  const j = (await up.json().catch(() => null)) as { file?: { name: string; uri: string; state?: string } } | null;
  if (!j?.file) throw new Error(`Envoi à Gemini échoué (${up.status}).`);
  let f = j.file;
  for (let i = 0; i < 40 && f.state !== "ACTIVE"; i++) {
    if (f.state === "FAILED") throw new Error("Gemini n'a pas pu lire la vidéo.");
    await new Promise((r) => setTimeout(r, 3000));
    f = (await fetch(`${FILES}/v1beta/${f.name}`, { headers: { "x-goog-api-key": key } }).then((r) => r.json())) as typeof f;
  }
  if (f.state !== "ACTIVE") throw new Error("Gemini met trop de temps à lire la vidéo.");
  return f;
}

/** Découpe une vidéo de l'app (enregistrement ou démo filmée) en passages décrits, gardés dans meta.moments. */
export async function analyserVideo(db: SupabaseClient, id: string): Promise<Moment[]> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY manquante.");
  const { data: a } = await db.from("ads_assets").select("id, nom, fichier, meta").eq("id", id).single();
  if (!a) throw new Error("Vidéo introuvable.");
  const { data: blob, error } = await db.storage.from("creas").download(a.fichier as string);
  if (!blob) throw new Error(error?.message ?? "Téléchargement impossible.");
  const mime = blob.type?.startsWith("video/") ? blob.type : "video/mp4";
  const f = await envoyer(key, Buffer.from(await blob.arrayBuffer()), mime, String(a.nom ?? id));
  const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { fileData: { mimeType: mime, fileUri: f.uri } },
        { text: "Vidéo de notre app (enregistrement d'écran ou téléphone filmé à la main). Découpe-la en passages de 2 à 8 secondes qui se suivent. Pour chacun : debut et fin en secondes, quoi = ce qu'on voit concrètement en une phrase courte en français (ex. « on fait défiler le fil de tableaux du doigt », « un tableau en plein écran, on zoome sur un détail », « question du quiz », « texte de la leçon », « écran d'accueil »), immersif = vrai si un tableau remplit tout l'écran au point qu'on a l'impression d'être dedans. Donne aussi « langue » : le code ISO (fr, en, es, de, it, pt, nl…) de la langue des textes de l'app à l'écran." },
      ] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { langue: { type: "STRING" }, passages: { type: "ARRAY", items: { type: "OBJECT", properties: { debut: { type: "NUMBER" }, fin: { type: "NUMBER" }, quoi: { type: "STRING" }, immersif: { type: "BOOLEAN" } }, required: ["debut", "fin", "quoi", "immersif"] } } }, required: ["langue", "passages"] } },
    }),
  });
  await fetch(`${FILES}/v1beta/${f.name}`, { method: "DELETE", headers: { "x-goog-api-key": key } }).catch(() => {});
  if (!res.ok) throw new Error(`Analyse Gemini refusée (${res.status}).`);
  const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const out = JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as { langue?: string; passages?: Moment[] };
  const raw = out.passages ?? [];
  const langue = (out.langue ?? "").toLowerCase().slice(0, 5) || null;
  const moments = raw.filter((m) => Number.isFinite(m.debut) && Number.isFinite(m.fin) && m.fin > m.debut).map((m) => ({ debut: Math.round(m.debut * 10) / 10, fin: Math.round(m.fin * 10) / 10, quoi: String(m.quoi).slice(0, 160), immersif: Boolean(m.immersif) }));
  await db.from("ads_assets").update({ meta: { ...((a.meta as object) ?? {}), moments, langue, moments_le: new Date().toISOString() } }).eq("id", id);
  return moments;
}

/** Les vidéos de démo d'une app pas encore découpées (la plus ancienne d'abord). */
export async function aAnalyser(db: SupabaseClient) {
  const { data } = await db.from("ads_assets").select("id, meta, tags").eq("type", "video").or("tags.cs.{demo-filmee},tags.cs.{enregistrement}").order("created_at", { ascending: false }).limit(80);
  return (data ?? []).filter((a) => { const m = a.meta as { moments?: unknown; moments_erreur?: string } | null; return !m?.moments && !m?.moments_erreur; }).map((a) => a.id as string);
}

/** Le passage qui illustre le mieux ce que dit la créa (accroche + phrases). Repli : null. */
export async function choisirMoment(texte: string, candidats: Candidat[], duree: number): Promise<Candidat | null> {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  const ok = candidats.filter((c) => c.fin - c.debut >= Math.min(2, duree * 0.5));
  if (!key || !ok.length || !texte.trim()) return null;
  const liste = ok.map((c, i) => `${i}. ${c.quoi}${c.immersif ? " (le tableau remplit l'écran)" : ""} [${c.fin - c.debut} s]`).join("\n");
  const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `Pub TikTok. Ce que dit la pub : « ${texte.slice(0, 600)} »\nPassages disponibles de la démo de l'app :\n${liste}\n\nChoisis le passage qui montre exactement ce que dit la pub (ex. « j'apprends en doomscrollant » → le fil qu'on fait défiler ; « tu vis dans le tableau », « tu vois vraiment les détails » → un tableau qui remplit l'écran). Réponds par son numéro.` }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { numero: { type: "INTEGER" } }, required: ["numero"] } },
    }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const j = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  try {
    const n = (JSON.parse(j?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}") as { numero?: number }).numero;
    return typeof n === "number" && ok[n] ? ok[n] : null;
  } catch {
    return null;
  }
}
