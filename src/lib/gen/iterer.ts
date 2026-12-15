import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import { LANGUES } from "@/lib/pubs/lang";
import { PRIORITE } from "@/lib/gen/edit";

export type Variable = "accroche" | "musique" | "texte";
const STYLES = ["boite", "classique", "boite_blanche", "contour"];
const shuffle = <T,>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

/**
 * Itérer une gagnante : n copies de la créa où une seule chose change (l'accroche, la musique ou le style du texte).
 * Tout le reste (plans, durées, images, démo) est gardé à l'identique, pour savoir ce qui fait la différence.
 */
export async function iterer(db: SupabaseClient, q: { id: string; variable: Variable; n: number; who: string; consigne?: string }) {
  const { data: c } = await db.from("gen_creas").select("*").eq("id", q.id).single();
  if (!c) throw new Error("Créa introuvable.");
  const n = Math.max(1, Math.min(6, q.n));
  const props = { ...((c.props as Record<string, unknown>) ?? {}) };
  delete props.qa; delete props.rejet; delete props.commandes;
  const variantes: { hook_texte?: string | null; musique?: string | null; props?: Record<string, unknown>; etiquette: string }[] = [];

  if (q.variable === "accroche") {
    const key = process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY absente.");
    const ancienne = c.hook_texte ?? (props.montage as { texte?: string }[] | undefined)?.[0]?.texte ?? "";
    if (!ancienne) throw new Error("Cette créa n'a pas d'accroche à changer.");
    const res = await callGemini(key, "generateContent", {
      contents: [{ role: "user", parts: [{ text: `Cette accroche de pub TikTok marche : « ${ancienne} ». Écris ${n} autres accroches en ${LANGUES[c.langue as string] ?? c.langue}, pour la même vidéo : même longueur (±20 %), même ton, même registre, un angle différent à chaque fois, sans emoji.${q.consigne ? ` Consigne : ${q.consigne}` : ""} Réponds en JSON : une liste de chaînes.` }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 1 },
    });
    const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
    const list = (JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as unknown[]).filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, n);
    if (!list.length) throw new Error("Pas d'accroches écrites, réessaie.");
    for (const h of list) {
      // L'accroche peut aussi être écrite dans un plan de la timeline : elle y est remplacée.
      const montage = Array.isArray(props.montage) ? (props.montage as { texte?: string }[]).map((m) => (m.texte === ancienne ? { ...m, texte: h } : m)) : undefined;
      variantes.push({ hook_texte: c.hook_texte != null ? h : c.hook_texte, props: { ...props, ...(montage ? { montage } : {}) }, etiquette: h });
    }
  } else if (q.variable === "musique") {
    const { data: sons } = await db.from("ads_assets").select("id, nom, tags").eq("type", "son").not("tags", "cs", "{rejete}").not("tags", "cs", "{extrait-remplace}").not("tags", "cs", "{muet}").not("tags", "cs", "{japonais}").not("tags", "cs", "{a-valider}");
    const autres = (sons ?? []).filter((s) => s.id !== c.musique);
    const fav = (s: { tags: unknown }) => (s.tags as string[]).includes("favori");
    const choix = [...shuffle(autres.filter(fav)), ...shuffle(autres.filter((s) => !fav(s)))].slice(0, n);
    if (!choix.length) throw new Error("Aucune autre musique dans la bibliothèque.");
    for (const s of choix) variantes.push({ musique: s.id as string, props, etiquette: s.nom as string });
  } else {
    const actuel = (props.texte as { style?: string } | undefined)?.style ?? "boite";
    for (const st of STYLES.filter((x) => x !== actuel).slice(0, n)) variantes.push({ props: { ...props, texte: { ...((props.texte as object) ?? {}), style: st } }, etiquette: st });
  }

  const racine = String(c.nom).replace(/_i\d+$/, "");
  const { data: deja } = await db.from("gen_creas").select("nom").like("nom", `${racine}_i%`);
  let k = (deja ?? []).reduce((m, r) => Math.max(m, Number(/_i(\d+)$/.exec(r.nom as string)?.[1] ?? 0)), 0);
  const lot = crypto.randomUUID().slice(0, 8);
  const rows = variantes.map((v) => ({
    id: crypto.randomUUID(), app_slug: c.app_slug, format_id: c.format_id, nom: `${racine}_i${++k}`, langue: c.langue,
    hook_id: c.hook_id, hook_texte: v.hook_texte !== undefined ? v.hook_texte : c.hook_texte, mot: c.mot, mot_def: c.mot_def,
    tableaux: c.tableaux, musique: v.musique !== undefined ? v.musique : c.musique, statut: "en_attente", lot, created_by: q.who,
    props: { ...(v.props ?? props), iteration: { de: c.id, nom: c.nom, variable: q.variable, valeur: v.etiquette } },
    updated_at: PRIORITE(),
  }));
  const { error } = await db.from("gen_creas").insert(rows);
  if (error) throw new Error(error.message);
  const quoi = { accroche: "accroches", musique: "musiques", texte: "styles de texte" }[q.variable];
  return { lot, creas: rows.map((r) => ({ id: r.id, nom: r.nom })), reponse: `${rows.length} variantes de ${c.nom} (seules les ${quoi} changent).` };
}
