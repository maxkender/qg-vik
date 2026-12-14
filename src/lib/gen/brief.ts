import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import { prepare } from "@/lib/gen/plan";
import type { Recipe, RenderProps } from "@/lib/gen/recipe";

type Choix = {
  format?: string; langue?: string; n?: number; fonds?: string; musique_categorie?: string; musique_id?: string; voix?: string;
  accroches?: string[]; texte?: RenderProps["texte"]; reponse?: string;
};

/**
 * « Nouvelle créa » : une demande en langage naturel (« pour Artura, des génies en noir et blanc, musique épique, 5 créas »)
 * devient un tirage précis : format, langue, fonds, musique, voix-off, accroches et style du texte.
 */
export async function brief(db: SupabaseClient, q: { app: string; texte: string; who: string; langue?: string; image?: { mimeType: string; data: string } }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const [{ data: formats }, { data: cats }, { data: sons }] = await Promise.all([
    db.from("ads_formats").select("id, nom, description, recette").not("recette", "is", null),
    db.from("ads_image_cats").select("id, nom, usage"),
    db.from("ads_assets").select("id, nom, tags").eq("type", "son").limit(400),
  ]);
  const voix = await import("@/lib/gen/voice").then((m) => m.listVoices()).catch(() => []);
  const tags = [...new Set((sons ?? []).flatMap((s) => s.tags as string[]).filter((t) => !["musique", "musopen"].includes(t)))];
  const catalogue = {
    formats: (formats ?? []).map((f) => ({ id: f.id, nom: f.nom, description: f.description, plans: (f.recette as Recipe).plans.map((p) => `${p.style} sur ${p.fond}`) })),
    fonds: [{ id: "tableau", nom: "Tableaux (œuvres)" }, ...(cats ?? []).filter((c) => c.usage !== "ads").map((c) => ({ id: c.id, nom: c.nom }))],
    musique_categories: tags,
    musiques: (sons ?? []).map((s) => [s.id, s.nom]).slice(0, 200),
    voix: voix.map((v) => [v.id, `${v.nom} ${v.infos}`]),
  };
  const prompt = `Tu prépares des pubs vidéo (format Reels/TikTok) pour l'app « ${q.app} ».
Catalogue disponible : ${JSON.stringify(catalogue)}
Demande : « ${q.texte} »
Choisis ce qui correspond le mieux. Réponds en JSON :
{"format": id d'un format, "langue": code langue (${q.langue ?? "fr"} par défaut), "n": nombre de créas (5 par défaut, 20 max),
 "fonds": id d'un fonds si le format montre des photos, "musique_categorie": une catégorie, ou "musique_id": une musique précise,
 "voix": id d'une voix seulement si une voix-off est demandée,
 "accroches": [si la demande donne ou suggère un angle : 1 à 5 accroches courtes dans la langue, sans emoji, ton TikTok],
 "texte": {"style": "boite"|"classique"|"boite_blanche"|"contour", "position": "haut"|"centre"|"bas"} seulement si demandé,
 "reponse": "ce que tu lances, en une phrase en français"}
N'invente aucun id : prends-les dans le catalogue.`;
  const res = await callGemini(key, "generateContent", { contents: [{ role: "user", parts: [...(q.image ? [{ inlineData: q.image }] : []), { text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.3 } });
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  let c: Choix;
  try { c = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as Choix; } catch { throw new Error("Demande pas comprise, reformule."); }
  const format = (formats ?? []).find((f) => f.id === c.format)?.id;
  if (!format) throw new Error(c.reponse || "Aucun format ne correspond à cette demande.");
  const fonds = catalogue.fonds.some((f) => f.id === c.fonds) ? c.fonds : undefined;
  const son = (sons ?? []).some((s) => s.id === c.musique_id) ? c.musique_id : undefined;
  const musique = !son && c.musique_categorie && tags.includes(c.musique_categorie) ? c.musique_categorie : undefined;
  const voixId = voix.some((v) => v.id === c.voix) ? c.voix : undefined;
  const accroches = (c.accroches ?? []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 160)).slice(0, 5);
  const texte = c.texte && typeof c.texte === "object" ? c.texte : undefined;
  const r = await prepare(db, { app: q.app, format, langue: c.langue || q.langue || "fr", n: Math.max(1, Math.min(20, Number(c.n) || 5)), who: q.who, fonds, musique, son, voix: voixId, accroches: accroches.length ? accroches : undefined, texte });
  return { ...r, reponse: c.reponse ?? "C'est parti." };
}

/**
 * Recrée une pub de la veille pour une de nos apps : Gemini regarde la pub (image et texte),
 * reprend sa mécanique (format, ton, type d'images, musique) et l'adapte à l'app choisie.
 */
export async function recreate(db: SupabaseClient, q: { veille: string; app: string; who: string; langue?: string; consigne?: string }) {
  const { data: ad } = await db.from("ads_veille").select("id, page_name, texte, titre, fichier, format_id, langue").eq("id", q.veille).single();
  if (!ad) throw new Error("Pub introuvable.");
  let image: { mimeType: string; data: string } | undefined;
  if (ad.fichier && !/\.mp4$/i.test(ad.fichier as string)) {
    const { data: blob } = await db.storage.from("creas").download(ad.fichier as string);
    if (blob && blob.size < 1_500_000) image = { mimeType: blob.type || "image/jpeg", data: Buffer.from(await blob.arrayBuffer()).toString("base64") };
  }
  const texte = `Recrée cette pub du concurrent « ${ad.page_name ?? "?"} » pour notre app ${q.app} : même mécanique (même format, même mise en page du texte, même type d'images et même énergie de musique), mais le message et les accroches adaptés à ${q.app}.
${ad.format_id ? `Format déjà identifié pour cette pub : ${ad.format_id}.` : ""}
Texte de la pub : « ${[ad.titre, ad.texte].filter(Boolean).join(" — ").slice(0, 700)} »
${image ? "L'image jointe est la pub." : ""}${q.consigne ? `\nConsigne en plus : ${q.consigne}` : ""}`;
  const out = await brief(db, { app: q.app, texte, who: q.who, langue: q.langue ?? "fr", image });
  await db.from("ads_veille").update({ statut: "recree", updated_at: new Date().toISOString() }).eq("id", ad.id);
  return out;
}
