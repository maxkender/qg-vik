import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENDPOINT, MODEL } from "@/lib/assistant/gemini";
import { envoyer } from "@/lib/gen/moments";

/**
 * Les sons repris des pubs concurrentes ne sont que des extraits (6 à 14 s). On fait reconnaître le morceau par
 * l'IA, puis, si c'est une œuvre du domaine public, on va chercher un enregistrement entier libre de droits
 * (domaine public ou CC0) sur Wikimedia Commons. Il prend la place de l'extrait pour les nouvelles créas.
 */
export type Morceau = { reconnu: boolean; titre: string; compositeur: string; oeuvre: string; genre: string; domaine_public: boolean; recherches: string[]; confiance: number };

const FILES = "https://generativelanguage.googleapis.com";
const UA = { "User-Agent": "QG-Vik/1.0 (outil interne)" };
const key = () => process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;

/** Fait écouter le son à l'IA ; le résultat est gardé dans meta.morceau. */
export async function identifierSon(db: SupabaseClient, id: string): Promise<Morceau> {
  const k = key();
  if (!k) throw new Error("GEMINI_API_KEY manquante.");
  const { data: a } = await db.from("ads_assets").select("id, nom, fichier, meta").eq("id", id).single();
  if (!a) throw new Error("Son introuvable.");
  const { data: blob, error } = await db.storage.from("creas").download(a.fichier as string);
  if (!blob) throw new Error(error?.message ?? "Téléchargement impossible.");
  const ext = String(a.fichier).split(".").pop()?.toLowerCase() ?? "";
  const mime = blob.type && blob.type !== "application/octet-stream" ? blob.type : ext === "mp4" ? "video/mp4" : ext === "ogg" ? "audio/ogg" : "audio/mpeg";
  const f = await envoyer(k, Buffer.from(await blob.arrayBuffer()), mime, String(a.nom ?? id));
  const res = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": k },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { fileData: { mimeType: mime, fileUri: f.uri } },
        { text: "Écoute la musique de ce fichier (ignore les voix parlées). Reconnais le morceau si tu peux : titre exact, compositeur (ou artiste), l'œuvre complète dont il fait partie, le genre. domaine_public = vrai seulement si c'est une composition classique dont le compositeur est mort depuis plus de 70 ans (Satie, Debussy, Chopin, Bach, Beethoven, Mozart, Schumann, Liszt, Vivaldi…). recherches = 3 requêtes courtes pour trouver un enregistrement de ce morceau sur Wikimedia Commons, de la plus précise à la plus large (ex. « Gymnopédie No. 1 Satie », « Satie Gymnopedie », « Gymnopedie »). confiance entre 0 et 1. Si tu ne reconnais pas le morceau, reconnu = faux, et décris le style dans genre." },
      ] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { reconnu: { type: "BOOLEAN" }, titre: { type: "STRING" }, compositeur: { type: "STRING" }, oeuvre: { type: "STRING" }, genre: { type: "STRING" }, domaine_public: { type: "BOOLEAN" }, recherches: { type: "ARRAY", items: { type: "STRING" } }, confiance: { type: "NUMBER" } }, required: ["reconnu", "titre", "compositeur", "oeuvre", "genre", "domaine_public", "recherches", "confiance"] } },
    }),
  });
  await fetch(`${FILES}/v1beta/${f.name}`, { method: "DELETE", headers: { "x-goog-api-key": k } }).catch(() => {});
  if (!res.ok) throw new Error(`Écoute Gemini refusée (${res.status}).`);
  const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const m = JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}") as Morceau;
  const morceau: Morceau = { reconnu: Boolean(m.reconnu), titre: String(m.titre ?? "").slice(0, 160), compositeur: String(m.compositeur ?? "").slice(0, 120), oeuvre: String(m.oeuvre ?? "").slice(0, 200), genre: String(m.genre ?? "").slice(0, 120), domaine_public: Boolean(m.domaine_public), recherches: (m.recherches ?? []).map(String).slice(0, 4), confiance: Number(m.confiance) || 0 };
  await db.from("ads_assets").update({ meta: { ...((a.meta as object) ?? {}), morceau, morceau_le: new Date().toISOString() } }).eq("id", id);
  return morceau;
}

type Hit = { titre: string; url: string; lien: string; licence: string; artiste: string | null; mp3: boolean };

/** Un enregistrement du domaine public ou CC0 sur Wikimedia Commons pour une requête. */
async function chercherCommons(q: string): Promise<Hit[]> {
  const api = (p: Record<string, string>) => fetch(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ format: "json", origin: "*", ...p })}`, { headers: UA, cache: "no-store" }).then((r) => r.json());
  const s = (await api({ action: "query", list: "search", srnamespace: "6", srlimit: "10", srsearch: `${q} filetype:audio` }).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
  const out: Hit[] = [];
  for (const hit of s.query?.search ?? []) {
    if (!/\.(ogg|oga|flac|mp3|wav|opus)$/i.test(hit.title)) continue;
    const info = (await api({ action: "query", titles: hit.title, prop: "imageinfo|videoinfo", iiprop: "url|size|extmetadata", viprop: "derivatives" }).catch(() => ({}))) as { query?: { pages?: Record<string, { imageinfo?: { url: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[]; videoinfo?: { derivatives?: { src: string; type: string }[] }[] }> } };
    const page = Object.values(info.query?.pages ?? {})[0];
    const ii = page?.imageinfo?.[0];
    const licence = ii?.extmetadata?.LicenseShortName?.value ?? "";
    // Pour une pub : seulement le domaine public ou CC0 (pas de CC BY : il faudrait créditer dans la pub).
    if (!ii || !/public domain|cc0|^pd/i.test(licence)) continue;
    const mp3 = page?.videoinfo?.[0]?.derivatives?.find((d) => /mpeg|mp3/.test(d.type))?.src ?? (/\.mp3$/i.test(ii.url) ? ii.url : null);
    const url = mp3 ?? (/\.(ogg|oga)$/i.test(ii.url) ? ii.url : null);
    if (!url) continue;
    out.push({ titre: hit.title, url, lien: ii.descriptionurl, licence, artiste: (ii.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim() || null, mp3: Boolean(mp3) });
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Pour un extrait reconnu du domaine public : importe l'enregistrement entier, avec les mêmes tags que l'extrait
 * (les créas qui piochent « proust » le prennent), et range l'extrait (tag « extrait-remplace », rien n'est supprimé).
 */
export async function remplacerParOriginal(db: SupabaseClient, id: string, who: string): Promise<{ ok: boolean; raison?: string; original?: string }> {
  const { data: a } = await db.from("ads_assets").select("id, nom, tags, meta").eq("id", id).single();
  if (!a) return { ok: false, raison: "Son introuvable." };
  const meta = (a.meta ?? {}) as { morceau?: Morceau; original_id?: string };
  if (meta.original_id) return { ok: true, original: meta.original_id };
  const m = meta.morceau;
  if (!m?.reconnu || m.confiance < 0.5) return { ok: false, raison: "Morceau pas reconnu." };
  if (!m.domaine_public) return { ok: false, raison: `${m.titre} (${m.compositeur}) n'est pas libre de droits : à remplacer par un morceau de la Meta Sound Collection.` };
  for (const q of [...m.recherches, `${m.titre} ${m.compositeur}`]) {
    for (const hit of await chercherCommons(q)) {
      const source = `commons:${hit.titre}`;
      const { data: known } = await db.from("ads_assets").select("id").eq("source", source).maybeSingle();
      let originalId = known?.id as string | undefined;
      if (!originalId) {
        const res = await fetch(hit.url, { headers: UA, cache: "no-store" }).catch(() => null);
        if (!res?.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 25_000_000 || buf.length < 50_000) continue;
        const ext = hit.mp3 ? "mp3" : "ogg";
        originalId = crypto.randomUUID();
        const path = `assets/commun/sons/${originalId}.${ext}`;
        const { error } = await db.storage.from("creas").upload(path, buf, { contentType: ext === "mp3" ? "audio/mpeg" : "audio/ogg" });
        if (error) continue;
        const tags = [...new Set([...((a.tags as string[]) ?? []).filter((t) => t !== "concurrent" && t !== "extrait-remplace"), "original"])];
        const { error: e2 } = await db.from("ads_assets").insert({ id: originalId, app_slug: null, type: "son", nom: `${m.titre} · ${m.compositeur}`.slice(0, 160), fichier: path, taille: buf.length, tags, formats: [], source, licence: hit.licence, meta: { lien: hit.lien, artiste: hit.artiste, hebergeur: "Wikimedia Commons", extrait_id: id, morceau: m }, created_by: who });
        if (e2) continue;
      }
      await db.from("ads_assets").update({ tags: [...new Set([...((a.tags as string[]) ?? []), "extrait-remplace"])], meta: { ...meta, original_id: originalId } }).eq("id", id);
      // Les créas pas encore montées qui avaient l'extrait prennent l'original.
      await db.from("gen_creas").update({ musique: originalId }).eq("musique", id).in("statut", ["en_attente", "erreur"]);
      return { ok: true, original: originalId };
    }
  }
  return { ok: false, raison: `${m.titre} (${m.compositeur}) : aucun enregistrement libre trouvé sur Wikimedia Commons.` };
}

/** Le prochain son sans écoute (extraits de concurrents d'abord). */
export async function sonAIdentifier(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.from("ads_assets").select("id, meta, source").eq("type", "son").order("created_at").limit(300);
  const row = (data ?? []).find((r) => String(r.source ?? "").startsWith("veille:") && !(r.meta as { morceau?: unknown; morceau_erreur?: unknown } | null)?.morceau && !(r.meta as { morceau_erreur?: unknown } | null)?.morceau_erreur);
  return (row?.id as string) ?? null;
}
