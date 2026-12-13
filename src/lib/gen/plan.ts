import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadWords } from "@/lib/gen/sources";
import type { Plan, Recipe, RenderProps } from "@/lib/gen/recipe";

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const shuffle = <T,>(list: T[]) => [...list].sort(() => Math.random() - 0.5);
const code = (v: string) => v.toUpperCase().normalize("NFD").replace(/[^A-Z0-9]+/g, "");

/** La date du jour dans la langue de la créa, comme sur un écran de verrouillage (« samedi 13 décembre »). */
export function lockDate(langue: string, d = new Date()) {
  const s = new Intl.DateTimeFormat(langue.replace("_", "-"), { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Prépare N créas : tire au hasard accroche × mot × tableaux × musique, sans réutiliser un mot déjà sorti
 * pour l'app et la langue, et range chaque créa « en attente » de rendu dans gen_creas.
 */
export async function prepare(db: SupabaseClient, q: { app: string; format: string; langue: string; n: number; who: string }) {
  const n = Math.max(1, Math.min(50, q.n));
  const [{ data: fmt }, { data: hooks }, { data: used }, { data: tableaux }, { data: sons }, { data: captures }, { data: names }] = await Promise.all([
    db.from("ads_formats").select("id, recette").eq("id", q.format).single(),
    db.from("gen_hooks").select("id, code, texte").eq("app_slug", q.app).eq("langue", q.langue).eq("actif", true),
    db.from("gen_creas").select("mot").eq("app_slug", q.app).eq("langue", q.langue).neq("statut", "jetee"),
    db.from("ads_assets").select("id").eq("type", "image").contains("tags", ["tableau"]).eq("meta->>verifie", "true"),
    db.from("ads_assets").select("id").eq("type", "son").not("source", "is", null),
    db.from("ads_assets").select("id").eq("app_slug", q.app).eq("type", "image").contains("tags", ["capture"]),
    db.from("gen_creas").select("nom").like("nom", `${code(q.app)}_${q.format}_%`),
  ]);
  const recipe = fmt?.recette as Recipe | null;
  if (!recipe?.plans?.length) throw new Error("Ce format n'a pas encore de recette.");
  const needsHook = recipe.plans.some((p) => Object.values(p.textes ?? {}).includes("accroche"));
  const needsWord = recipe.plans.some((p) => Object.values(p.textes ?? {}).some((v) => v === "mot" || v === "definition"));
  const nbTableaux = recipe.plans.filter((p) => p.fond === "tableau").length;
  if (needsHook && !hooks?.length) throw new Error("Aucune accroche active pour cette app et cette langue.");
  if ((tableaux?.length ?? 0) < nbTableaux) throw new Error("Pas assez de tableaux : importe-les d'abord.");
  if (recipe.son === "musique" && !sons?.length) throw new Error("Aucune musique dans les assets : importe-les d'abord.");

  const taken = new Set((used ?? []).map((u) => (u.mot as string | null)?.toLowerCase()).filter(Boolean));
  const words = needsWord ? shuffle((await loadWords(db, q.app, q.langue)).filter((w) => !taken.has(w.lemma.toLowerCase()))) : [];
  if (needsWord && words.length < n) throw new Error(`Plus que ${words.length} mot(s) jamais sortis en ${q.langue}.`);
  // Les accroches tournent : chacune revient le moins possible.
  const hookOrder = shuffle(hooks ?? []);
  const sonOrder = shuffle(sons ?? []);
  const version = new Map<string, number>();
  for (const r of names ?? []) {
    const m = /^(.*)_v(\d+)$/.exec(r.nom as string);
    if (m) version.set(m[1], Math.max(version.get(m[1]) ?? 0, Number(m[2])));
  }
  const rows = [];
  const lot = crypto.randomUUID().slice(0, 8);
  for (let i = 0; i < n; i++) {
    const hook = hookOrder.length ? hookOrder[i % hookOrder.length] : null;
    const word = words[i] ?? null;
    const pics = shuffle(tableaux ?? []).slice(0, nbTableaux).map((t) => t.id as string);
    const son = sonOrder.length ? (sonOrder[i % sonOrder.length].id as string) : null;
    const capture = captures?.length ? (pick(captures).id as string) : null;
    const base = `${code(q.app)}_${q.format}_${hook?.code ?? "x"}_${q.langue}`;
    const v = (version.get(base) ?? 0) + 1;
    version.set(base, v);
    rows.push({
      id: crypto.randomUUID(), app_slug: q.app, format_id: q.format, nom: `${base}_v${v}`, langue: q.langue,
      hook_id: hook?.id ?? null, hook_texte: hook?.texte ?? null, mot: word?.lemma ?? null, mot_def: word?.definition ?? null,
      tableaux: pics, musique: son, props: { capture }, statut: "en_attente", lot, created_by: q.who,
    });
  }
  const { error } = await db.from("gen_creas").insert(rows);
  if (error) throw new Error(error.message);
  return { lot, creas: rows.map((r) => ({ id: r.id, nom: r.nom })) };
}

const sign = async (db: SupabaseClient, ids: string[]) => {
  const { data } = await db.from("ads_assets").select("id, fichier").in("id", ids.length ? ids : ["-"]);
  const paths = (data ?? []).map((a) => a.fichier as string);
  const { data: urls } = paths.length ? await db.storage.from("creas").createSignedUrls(paths, 6 * 3600) : { data: [] };
  return new Map((data ?? []).map((a, i) => [a.id as string, urls?.[i]?.signedUrl ?? ""]));
};

/** Les données de rendu d'une créa : sa recette remplie, avec des liens signés (6 h) vers les fichiers. */
export async function renderProps(db: SupabaseClient, id: string): Promise<{ nom: string; props: RenderProps }> {
  const { data: c } = await db.from("gen_creas").select("*").eq("id", id).single();
  if (!c) throw new Error("Créa introuvable.");
  const { data: fmt } = await db.from("ads_formats").select("recette").eq("id", c.format_id).single();
  const recipe = fmt?.recette as Recipe;
  const capture = (c.props as { capture?: string | null })?.capture ?? null;
  const urls = await sign(db, [...c.tableaux, ...(c.musique ? [c.musique] : []), ...(capture ? [capture] : [])]);
  const fill = { accroche: c.hook_texte ?? "", mot: c.mot ?? "", definition: c.mot_def ?? "" } as Record<string, string>;
  let t = 0;
  const plans: Plan[] = [];
  for (const p of recipe.plans) {
    if (p.fond === "capture" && !capture) { if (p.optionnel) continue; }
    const url = p.fond === "tableau" ? urls.get(c.tableaux[t++]) : p.fond === "capture" && capture ? urls.get(capture) : undefined;
    plans.push({
      style: p.style, duree: p.duree, anim: p.anim,
      fond: url ? { type: "image", url } : { type: "couleur", couleur: "#111" },
      textes: Object.fromEntries(Object.entries(p.textes ?? {}).map(([k, v]) => [k, fill[v] ?? ""])),
    });
  }
  return { nom: c.nom, props: { langue: c.langue, date: lockDate(c.langue), heure: "06:00", musique: c.musique ? urls.get(c.musique) ?? null : null, plans } };
}
