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
export async function brief(db: SupabaseClient, q: { app: string; texte: string; who: string; langue?: string; image?: { mimeType: string; data: string }; force?: { format?: string; son?: string; n?: number; langue?: string } }) {
  const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const [{ data: formats }, { data: cats }, { data: sons }] = await Promise.all([
    db.from("ads_formats").select("id, nom, description, recette").not("recette", "is", null),
    db.from("ads_image_cats").select("id, nom, usage"),
    db.from("ads_assets").select("id, nom, tags").eq("type", "son").not("tags", "cs", "{rejete}").limit(400),
  ]);
  const voix = await import("@/lib/gen/voice").then((m) => m.listVoices()).catch(() => []);
  const tags = [...new Set((sons ?? []).flatMap((s) => s.tags as string[]).filter((t) => !["musique", "musopen"].includes(t)))];
  const catalogue = {
    formats: (formats ?? []).map((f) => ({ id: f.id, nom: f.nom, description: f.description, plans: (f.recette as Recipe).plans.map((p) => `${p.style} sur ${p.fond}`) })),
    fonds: [{ id: "tableau", nom: "Tableaux (œuvres)" }, ...(cats ?? []).filter((c) => c.usage !== "ads").map((c) => ({ id: c.id, nom: c.nom }))],
    musique_categories: tags,
    // Les noms et catégories donnés à la main dans la bibliothèque guident le choix ; les favoris en premier.
    musiques: [...(sons ?? [])].sort((a, b) => Number((b.tags as string[]).includes("favori")) - Number((a.tags as string[]).includes("favori"))).map((s) => [s.id, s.nom, (s.tags as string[]).filter((t) => !["musique", "musopen", "concurrent"].includes(t)).join(",")]).slice(0, 200),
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
  const format = (formats ?? []).find((f) => f.id === (q.force?.format ?? c.format))?.id;
  if (!format) throw new Error(c.reponse || "Aucun format ne correspond à cette demande.");
  const fonds = catalogue.fonds.some((f) => f.id === c.fonds) ? c.fonds : undefined;
  const son = q.force?.son ?? ((sons ?? []).some((s) => s.id === c.musique_id) ? c.musique_id : undefined);
  const musique = !son && c.musique_categorie && tags.includes(c.musique_categorie) ? c.musique_categorie : undefined;
  const voixId = voix.some((v) => v.id === c.voix) ? c.voix : undefined;
  const accroches = (c.accroches ?? []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 160)).slice(0, 5);
  const texte = c.texte && typeof c.texte === "object" ? c.texte : undefined;
  const r = await prepare(db, { app: q.app, format, langue: q.force?.langue || c.langue || q.langue || "fr", n: q.force?.n ?? Math.max(1, Math.min(20, Number(c.n) || 5)), who: q.who, fonds, musique, son, voix: voixId, accroches: accroches.length ? accroches : undefined, texte });
  return { ...r, reponse: c.reponse ?? "C'est parti." };
}

/**
 * Recrée une pub de la veille pour une de nos apps : Gemini regarde la pub (image et texte),
 * reprend sa mécanique (format, ton, type d'images, musique) et l'adapte à l'app choisie.
 */
// Le format d'une pub concurrente, refait à l'identique pour une app qui n'a pas le même contenu (ex. Proust : mots → Artura : tableaux).
const EQUIVALENT: Record<string, Record<string, string>> = { lockscreen: { artura: "lockscreen-tableaux" } };

export async function recreate(db: SupabaseClient, q: { veille: string; app: string; who: string; langue?: string; consigne?: string }) {
  const { data: ad } = await db.from("ads_veille").select("id, page_name, texte, titre, fichier, format_id, langue, video_url, media").eq("id", q.veille).single();
  if (!ad) throw new Error("Pub introuvable.");
  let image: { mimeType: string; data: string } | undefined;
  if (ad.fichier && !/\.mp4$/i.test(ad.fichier as string)) {
    const { data: blob } = await db.storage.from("creas").download(ad.fichier as string);
    if (blob && blob.size < 1_500_000) image = { mimeType: blob.type || "image/jpeg", data: Buffer.from(await blob.arrayBuffer()).toString("base64") };
  }
  // Fidèle : même format (ou son équivalent pour l'app) et même musique que la pub.
  const { data: fmts } = await db.from("ads_formats").select("id").not("recette", "is", null);
  const fid = ad.format_id ? EQUIVALENT[ad.format_id as string]?.[q.app] ?? ad.format_id : null;
  const format = fid && (fmts ?? []).some((f) => f.id === fid) ? (fid as string) : undefined;
  let son: string | undefined;
  if (ad.media === "video" && ad.video_url) {
    const { data: deja } = await db.from("ads_assets").select("id").eq("source", `veille:${ad.id}`).eq("type", "son").maybeSingle();
    if (deja) son = deja.id as string;
    else {
      const { copyVeilleVideo } = await import("@/lib/gen/sons");
      const path = await copyVeilleVideo(db, ad as { id: string; video_url: string }).catch(() => null);
      if (path) {
        const tag = String(ad.page_name ?? "concurrent").split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, "") || "concurrent";
        const { data: row } = await db.from("ads_assets").insert({ app_slug: null, type: "son", nom: `${ad.page_name ?? "Concurrent"} · recréée`, fichier: path, taille: null, tags: ["musique", tag, "concurrent"], formats: [], source: `veille:${ad.id}`, licence: "À vérifier (son d'une pub)", meta: { veille: ad.id, page: ad.page_name }, created_by: q.who }).select("id").single();
        son = row?.id as string | undefined;
      }
    }
  }
  const texte = `Recrée FIDÈLEMENT cette pub du concurrent « ${ad.page_name ?? "?"} » pour notre app ${q.app} : même mécanique, même structure de phrase dans l'accroche, même ton, même rythme, même type d'images. Seuls changent les images et ce qui est propre à ${q.app}.
Écris 1 seule accroche qui reprend exactement la structure de l'accroche visible sur l'image (ex. « Pov : j'ai remarqué qu'une amie avait … sur son écran de verrouillage » devient pour une app de tableaux « Pov : j'ai remarqué qu'une amie avait un chef-d'œuvre différent sur son écran de verrouillage »), dans la langue demandée.
${format ? `Le format est imposé : ${format}.` : ad.format_id ? `Format identifié pour cette pub : ${ad.format_id}.` : ""}
Texte de la pub : « ${[ad.titre, ad.texte].filter(Boolean).join(" — ").slice(0, 700)} »
${image ? "L'image jointe est la première image de la pub (l'accroche y est écrite)." : ""}${q.consigne ? `\nConsigne en plus : ${q.consigne}` : ""}`;
  // Une seule créa par pub recréée, dans la langue choisie, rendue avant le reste de la file.
  const out = await brief(db, { app: q.app, texte, who: q.who, langue: q.langue ?? "fr", image, force: { format, son, n: 1, langue: q.langue } });
  const { PRIORITE, commander } = await import("@/lib/gen/edit");
  const ids = out.creas.map((x) => x.id);
  if (ids.length) await db.from("gen_creas").update({ updated_at: PRIORITE() }).in("id", ids);
  // Les changements demandés (plans, démo, durées, texte, musique…) appliqués tout de suite à la créa.
  let changes: string | null = null;
  if (q.consigne && ids[0]) changes = await commander(db, { id: ids[0], ordre: q.consigne }).then((r) => (r as { reponse?: string }).reponse ?? null, () => null);
  await db.from("ads_veille").update({ statut: "recree", updated_at: new Date().toISOString() }).eq("id", ad.id);
  return { ...out, reponse: [out.reponse, changes].filter(Boolean).join(" ") };
}

/**
 * Recréation fidèle : le fond de la pub est copié tel quel (nombre de plans, durée de chaque plan, longueur, musique d'origine,
 * position des textes). Seuls changent les textes (réécrits pour notre app) et les images.
 */
export async function recreerFidele(db: SupabaseClient, q: { veille: string; app: string; who: string; langue?: string; consigne?: string }) {
  const langue = q.langue ?? "fr";
  const { data: ad } = await db.from("ads_veille").select("id, page_name, video_url, media").eq("id", q.veille).single();
  if (!ad) throw new Error("Pub introuvable.");
  // Une image : pas de plans à copier, la recréation classique suffit.
  if (ad.media !== "video" || !ad.video_url) return recreate(db, q);
  const { copyVeilleVideo } = await import("@/lib/gen/sons");
  const { decouper, squelette } = await import("@/lib/gen/fidele");
  const path = await copyVeilleVideo(db, ad as { id: string; video_url: string });
  // Découpage d'abord : la créa n'est créée qu'une fois le squelette connu.
  const d = await decouper(db, { veille: ad.id as string, app: q.app, langue, path, page: ad.page_name as string | null });
  const out = await recreate(db, q);
  const id = out.creas[0]?.id;
  if (!id || !d) return { ...out, reponse: [out.reponse, d ? "" : "Découpage plan par plan impossible : recréée sans le squelette exact."].filter(Boolean).join(" ") };
  const { renderProps } = await import("@/lib/gen/plan");
  const { modifier } = await import("@/lib/gen/edit");
  const rp = await renderProps(db, id);
  const montage = squelette(d, rp.base);
  await modifier(db, { id, changes: { montage } });
  const { data: c } = await db.from("gen_creas").select("props").eq("id", id).single();
  // L'original gardé à côté : comparaison plan par plan dans l'éditeur, et rien de verrouillé n'est re-tiré par l'IA.
  await db.from("gen_creas").update({ props: { ...((c?.props as object) ?? {}), fidele: { veille: ad.id, video: path, plans: d.plans, duree: d.duree } } }).eq("id", id);
  return { ...out, reponse: `Recréée fidèlement : ${d.plans.length} plans, ${d.duree.toFixed(1)} s, musique d'origine. Change les textes et les images dans l'éditeur.` };
}
