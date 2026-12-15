import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT, MODEL } from "@/lib/assistant/gemini";
import { envoyer } from "@/lib/gen/moments";
import { LANGUES } from "@/lib/pubs/lang";
import type { PlanMontage } from "@/lib/gen/recipe";

const FILES = "https://generativelanguage.googleapis.com";

/** Un plan de la pub d'origine : sa durée exacte, son texte, et ce qu'on voit. */
export type PlanOrigine = { debut: number; duree: number; type: "accroche" | "demo" | "reaction" | "image" | "texte" | "outro"; texte_original: string; texte: string; y: number; description: string };
export type Decoupe = { duree: number; plans: PlanOrigine[]; langue: string; app: string };

/** Gemini découpe la pub concurrente plan par plan (durées exactes, textes, position) et réécrit les textes pour notre app. */
export async function decouper(db: SupabaseClient, q: { veille: string; app: string; langue: string; path: string; page?: string | null }): Promise<Decoupe | null> {
  const key = process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;
  if (!key) return null;
  // Déjà découpée pour cette app et cette langue : réutilisée.
  const cache = `veille/${q.veille}.${q.app}.${q.langue}.decoupe.json`;
  const { data: old } = await db.storage.from("creas").download(cache);
  if (old) { try { return JSON.parse(await old.text()) as Decoupe; } catch { /* refaite */ } }
  const { data: blob } = await db.storage.from("creas").download(q.path);
  if (!blob) return null;
  const { data: app } = await db.from("apps").select("name").eq("slug", q.app).maybeSingle();
  const f = await envoyer(key, Buffer.from(await blob.arrayBuffer()), "video/mp4", `veille-${q.veille}`);
  const langue = LANGUES[q.langue] ?? q.langue;
  const prompt = `Tu es monteur de pubs TikTok. Découpe cette pub${q.page ? ` du concurrent « ${q.page} »` : ""} plan par plan, au dixième de seconde près.
Pour chaque plan (chaque coupe = un nouveau plan) :
- debut et duree en secondes (la somme des durées = durée totale de la vidéo) ;
- type : accroche (premier plan avec le texte d'accroche), demo (on voit l'app ou un téléphone), reaction (une personne face caméra), image (photo, tableau, b-roll), texte (texte sur fond), outro (logo, appel à télécharger) ;
- texte_original : le texte écrit à l'écran, mot pour mot (vide s'il n'y en a pas) ;
- texte : ce même texte réécrit en ${langue} pour notre app ${app?.name ?? q.app}, avec EXACTEMENT la même structure, la même longueur et le même ton ; seuls changent ce qui est propre au concurrent (son nom, son produit). Vide si le plan n'a pas de texte ;
- y : position verticale du texte, de 0 (haut) à 1 (bas) ; 0.5 si pas de texte ;
- description : en 10 mots, ce qu'on voit.
Ne fusionne jamais deux plans. Réponds en JSON.`;
  try {
    const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ fileData: { mimeType: "video/mp4", fileUri: f.uri } }, { text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              duree: { type: "NUMBER" },
              plans: { type: "ARRAY", items: { type: "OBJECT", properties: { debut: { type: "NUMBER" }, duree: { type: "NUMBER" }, type: { type: "STRING", enum: ["accroche", "demo", "reaction", "image", "texte", "outro"] }, texte_original: { type: "STRING" }, texte: { type: "STRING" }, y: { type: "NUMBER" }, description: { type: "STRING" } }, required: ["debut", "duree", "type", "texte_original", "texte", "y", "description"] } },
            },
            required: ["duree", "plans"],
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`Découpage impossible (${res.status}).`);
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const out = JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as Partial<Decoupe>;
    const plans = (out.plans ?? []).filter((p) => Number(p.duree) > 0.15).slice(0, 30).map((p) => ({
      debut: Math.max(0, Number(p.debut) || 0), duree: Math.round(Math.max(0.3, Math.min(30, Number(p.duree))) * 100) / 100,
      type: p.type, texte_original: String(p.texte_original ?? "").slice(0, 400), texte: String(p.texte ?? "").slice(0, 400),
      y: Math.max(0, Math.min(1, Number(p.y) || 0.5)), description: String(p.description ?? "").slice(0, 120),
    })) as PlanOrigine[];
    if (!plans.length) return null;
    const d: Decoupe = { duree: plans.reduce((s, p) => s + p.duree, 0), plans, langue: q.langue, app: q.app };
    await db.storage.from("creas").upload(cache, JSON.stringify(d), { contentType: "application/json", upsert: true });
    return d;
  } finally {
    await fetch(`${FILES}/v1beta/${f.name}`, { method: "DELETE", headers: { "x-goog-api-key": key } }).catch(() => {});
  }
}

/**
 * Le squelette de la pub d'origine posé sur notre créa : même nombre de plans, mêmes durées, mêmes textes (réécrits),
 * même position du texte. Chaque plan prend le plan de notre recette le plus proche (démo → démo, images → images).
 */
export function squelette(d: Decoupe, base: { style: string }[]): PlanMontage[] {
  const demos = base.map((p, i) => (p.style === "demo" ? i : -1)).filter((i) => i >= 0);
  const outro = base.findIndex((p) => p.style === "outro");
  const autres = base.map((p, i) => (p.style !== "demo" && p.style !== "outro" ? i : -1)).filter((i) => i >= 0);
  let a = 0, dm = 0;
  // Un plan de la recette repris plusieurs fois continue sa vidéo là où il s'était arrêté, au lieu de rejouer le même passage.
  const deja = new Map<number, number>();
  return d.plans.map((p) => {
    let b: number;
    if (p.type === "outro" && outro >= 0) b = outro;
    else if (p.type === "demo" && demos.length) b = demos[dm++ % demos.length];
    else b = autres.length ? autres[Math.min(a++, autres.length - 1)] : demos[0] ?? 0;
    // Plusieurs plans d'images de suite : on avance dans les plans de la recette, puis on reste sur le dernier.
    const debut = deja.get(b);
    deja.set(b, (debut ?? 0) + p.duree);
    return { base: b, duree: p.duree, ...(debut ? { debut: Math.round(debut * 100) / 100 } : {}), ...(p.texte.trim() ? { texte: p.texte.trim(), y: p.y } : { texte: "" }) };
  });
}
