import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callGemini } from "@/lib/assistant/gemini";
import { LANGUES } from "@/lib/pubs/lang";
import { PRIORITE } from "@/lib/gen/edit";

type Props = Record<string, unknown> & {
  histoire?: string; points?: string[]; outro?: { texte?: string; sous?: string } | false; voix?: { id: string; texte: string };
  montage?: { texte?: string; source?: string }[]; oeuvres?: { titre: string; texte: string }[]; moment?: unknown;
};

/**
 * Décline une créa dans d'autres langues : même montage (plans, durées, transitions, musique, images), seuls les textes
 * sont traduits. Les démos d'écran sont reprises dans la langue cible quand on a l'enregistrement (tirage auto) ;
 * les démos filmées IRL restent les mêmes.
 */
export async function traduire(db: SupabaseClient, q: { id: string; langues: string[]; who: string }) {
  const key = process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY absente.");
  const { data: c } = await db.from("gen_creas").select("*").eq("id", q.id).single();
  if (!c) throw new Error("Créa introuvable.");
  const langues = [...new Set(q.langues)].filter((l) => l !== c.langue && LANGUES[l]).slice(0, 8);
  if (!langues.length) throw new Error("Choisis au moins une autre langue.");
  const props = { ...((c.props as Props) ?? {}) };
  delete props.qa; delete props.rejet; delete props.commandes; delete props.moment;

  // Tous les textes à traduire, à plat : une seule requête par langue.
  const textes: Record<string, string> = {};
  const put = (k: string, v: unknown) => { if (typeof v === "string" && v.trim()) textes[k] = v; };
  put("accroche", c.hook_texte);
  put("histoire", props.histoire);
  (props.points ?? []).forEach((p, i) => put(`point.${i}`, p));
  if (props.outro) { put("outro.texte", props.outro.texte); put("outro.sous", props.outro.sous); }
  put("voix", props.voix?.texte);
  (props.montage ?? []).forEach((m, i) => put(`plan.${i}`, m.texte));
  (props.oeuvres ?? []).forEach((o, i) => { put(`oeuvre.${i}.titre`, o.titre); put(`oeuvre.${i}.texte`, o.texte); });
  const mot = c.mot && !(props.oeuvres ?? []).length ? { mot: c.mot as string, definition: (c.mot_def as string) ?? "" } : null;

  const { data: deja } = await db.from("gen_creas").select("nom");
  const pris = new Set((deja ?? []).map((r) => r.nom as string));
  const lot = crypto.randomUUID().slice(0, 8);
  const rows = [];
  for (const l of langues) {
    const res = await callGemini(key, "generateContent", {
      contents: [{ role: "user", parts: [{ text: `Traduis les textes d'une pub TikTok de la langue « ${LANGUES[c.langue as string] ?? c.langue} » vers « ${LANGUES[l]} ».
Règles : naturel, comme un créateur natif l'écrirait sur TikTok, pas une traduction mot à mot ; même ton ; même longueur ou plus court (le texte doit tenir dans les mêmes cases) ; garde les retours à la ligne ; pas d'emoji en plus ; les titres d'œuvres sous leur nom connu dans la langue.
${mot ? `Le « mot du jour » est « ${mot.mot} » (${mot.definition}) : donne un mot rare et beau de la langue cible, équivalent, dans "mot", et sa définition courte dans "definition".\n` : ""}Réponds en JSON : un objet avec exactement les mêmes clés${mot ? ` plus "mot" et "definition"` : ""}.
${JSON.stringify(textes)}` }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
    });
    const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
    let t: Record<string, string> = {};
    try { t = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "{}"); } catch { /* vide */ }
    const manque = Object.keys(textes).filter((k) => typeof t[k] !== "string" || !t[k].trim());
    if (manque.length) throw new Error(`Traduction incomplète en ${LANGUES[l]} (${manque.length} textes), réessaie.`);
    const p: Props = JSON.parse(JSON.stringify(props));
    if (t.histoire) p.histoire = t.histoire;
    if (p.points) p.points = p.points.map((x, i) => t[`point.${i}`] ?? x);
    if (p.outro) p.outro = { ...p.outro, ...(t["outro.texte"] ? { texte: t["outro.texte"] } : {}), ...(t["outro.sous"] ? { sous: t["outro.sous"] } : {}) };
    if (p.voix && t.voix) p.voix = { ...p.voix, texte: t.voix };
    // Démo d'écran : reprise au tirage, dans la langue cible ; démo filmée IRL gardée telle quelle.
    if (p.montage) p.montage = p.montage.map((m, i) => { const n = { ...m, ...(t[`plan.${i}`] != null ? { texte: t[`plan.${i}`] } : {}) }; if (n.source?.startsWith("rec:")) delete n.source; return n; });
    if (p.oeuvres) p.oeuvres = p.oeuvres.map((o, i) => ({ ...o, titre: t[`oeuvre.${i}.titre`] ?? o.titre, texte: t[`oeuvre.${i}.texte`] ?? o.texte }));
    let nom = String(c.nom).includes(`_${c.langue}_`) ? String(c.nom).replace(`_${c.langue}_`, `_${l}_`) : `${c.nom}_${l}`;
    for (let k = 2; pris.has(nom); k++) nom = `${nom.replace(/_t\d+$/, "")}_t${k}`;
    pris.add(nom);
    rows.push({
      id: crypto.randomUUID(), app_slug: c.app_slug, format_id: c.format_id, nom, langue: l, hook_id: null, hook_texte: t.accroche ?? c.hook_texte,
      mot: mot ? t.mot || c.mot : c.mot, mot_def: mot ? t.definition || c.mot_def : c.mot_def, tableaux: c.tableaux, musique: c.musique, statut: "en_attente", lot, created_by: q.who,
      props: { ...p, traduction: { de: c.id, nom: c.nom, langue: c.langue } }, updated_at: PRIORITE(),
    });
  }
  const { error } = await db.from("gen_creas").insert(rows);
  if (error) throw new Error(error.message);
  return { lot, creas: rows.map((r) => ({ id: r.id, nom: r.nom })), reponse: `${rows.length} version${rows.length > 1 ? "s" : ""} traduite${rows.length > 1 ? "s" : ""} : ${langues.map((l) => LANGUES[l]).join(", ")}.` };
}
