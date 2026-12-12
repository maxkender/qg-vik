import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { gh, githubReady, repoOf } from "@/lib/dev/scan";

/** Les fichiers du dépôt qui comptent pour juger ce qui manque : paywall, réglages, onboarding, achats, note, textes. */
const KEY = /(paywall|subscri|premium|purchase|revenuecat|settings|reglage|profile|account|onboard|welcome|review|rating|restore|support|contact|terms|privacy|legal|gift|offer|promo|i18n|locales?\/en|strings\/en|en\.json|localizable)/i;
const CODE = /\.(swift|ts|tsx|js|jsx|dart|kt|json|strings|xcstrings)$/;
const SKIP = /(^|\/)(node_modules|Pods|build|dist|\.next|\.expo|vendor|\.git|assets)\//;
async function repoCode(repo: string | null): Promise<{ texte: string; erreur: string | null }> {
  if (!repo) return { texte: "", erreur: "pas de dépôt renseigné" };
  if (!githubReady()) return { texte: "", erreur: "GITHUB_TOKEN absent" };
  try {
    const tree = await gh<{ tree: { path: string; type: string; sha: string; size?: number }[] }>(`/repos/${repo}/git/trees/HEAD?recursive=1`);
    const files = tree.tree.filter((f) => f.type === "blob" && !SKIP.test(`/${f.path}`) && CODE.test(f.path));
    const picked = files.filter((f) => KEY.test(f.path) && (f.size ?? 0) < 120_000).slice(0, 25);
    const texts = await Promise.all(picked.map((f) => gh<string>(`/repos/${repo}/git/blobs/${f.sha}`, true).then((t) => `=== ${f.path}\n${t.slice(0, 7000)}`).catch(() => "")));
    const listing = files.map((f) => f.path).slice(0, 400).join("\n");
    return { texte: `Fichiers du dépôt ${repo} :\n${listing}\n\nContenu des fichiers clés :\n${texts.filter(Boolean).join("\n\n").slice(0, 140_000)}`, erreur: null };
  } catch (e) {
    return { texte: "", erreur: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Les retours des utilisateurs (mails du support et avis des stores) transformés en modifications de l'app :
 * « 44 demandes de remboursement, “je ne savais pas que c'était payant” » devient « Afficher le prix et l'essai clairement sur le paywall ».
 * Rien n'est modifié ailleurs : les propositions vont dans app_todos (type « dev ») et s'affichent dans Développement → Versions.
 */
const Out = z.object({
  propositions: z.array(z.object({
    titre: z.string().trim().min(3).max(200),
    detail: z.string().trim().max(600).nullish(),
    preuve: z.string().trim().max(300).nullish(),
    origine: z.enum(["retours", "standard"]).catch("retours"),
    standard: z.number().int().nullish(),
    sujets: z.array(z.number().int()).default([]),
  })).max(20),
});

const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);

export async function devProposals(db: SupabaseClient, slug: string) {
  const [{ data: topics }, { data: app }, { data: settings }, { data: old }, { data: always }] = await Promise.all([
    db.from("feedback_topics").select("id, titre, categorie, gravite, nombre, dernier_vu, exemples").eq("app_slug", slug).order("nombre", { ascending: false }).limit(60),
    db.from("apps").select("name, repo_url").eq("slug", slug).maybeSingle(),
    db.from("dev_app_settings").select("pitch, repo").eq("app_slug", slug).maybeSingle(),
    db.from("app_todos").select("id, cle, titre, statut, origine").eq("app_slug", slug).eq("type", "dev"),
    db.from("dev_check_items").select("id, titre, aide").eq("etape", "toujours").order("sort_order"),
  ]);
  const list = (topics ?? []).filter((t) => t.categorie !== "question");
  const std = always ?? [];
  const code = await repoCode(repoOf(settings?.repo ?? app?.repo_url));
  const lines = list.map((t, i) => `${i}. [${t.categorie}${t.gravite === "urgent" ? ", urgent" : ""}] ${t.titre} : ${t.nombre} retour${t.nombre > 1 ? "s" : ""}${(t.exemples as { citation: string }[] | null)?.slice(0, 2).map((e) => ` « ${e.citation.slice(0, 160)} »`).join("") ?? ""}`);
  const done = (old ?? []).filter((o) => o.statut === "fait" || o.statut === "refuse").map((o) => `- ${o.titre}`);
  const res = await llmJson(
    Out,
    "Tu es le product manager et le développeur senior des apps mobiles de Vik Studios. Tu lis le code de l'app et les retours des utilisateurs, et tu listes uniquement ce qui manque vraiment ou ce qui doit vraiment changer dans l'app, en français.",
    [
      `App : ${app?.name ?? slug}.${settings?.pitch ? ` ${settings.pitch}` : ""}`,
      "",
      code.texte ? code.texte : `Code de l'app : inaccessible (${code.erreur}). Ne propose alors aucun point « standard » : tu ne peux pas vérifier.`,
      "",
      "Standards Vik que chaque app doit avoir (numéro, titre, aide) :",
      ...std.map((s, i) => `${i}. ${s.titre}${s.aide ? ` (${s.aide})` : ""}`),
      "",
      "Sujets remontés par les utilisateurs par mail et dans les avis (numéro, catégorie, titre, volume, citations) :",
      ...(lines.length ? lines : ["(aucun)"]),
      done.length ? `\nDéjà faites ou refusées, ne les repropose pas :\n${done.join("\n")}` : "",
      "",
      "Consignes :",
      "- Standards : vérifie chacun dans le code. Ne le propose que s'il est vraiment absent ou cassé (origine « standard », numéro dans « standard »). S'il existe, ne le mentionne pas. Un titre vague comme « Offre cadeau » : déduis ce que ça veut dire pour cette app, et dis-le clairement dans le titre.",
      "- « preuve » : le fichier et ce que tu y as vu (« paywall dans app/paywall.tsx sans lien vers les CGU »), ou « introuvable dans le code » si tu as cherché sans trouver. Jamais de proposition sans preuve.",
      "- Une proposition = une modification de l'app (code, écran, texte, paywall, onboarding, traduction, contenu). Formule-la comme une action : « Afficher… », « Corriger… », « Ajouter… ».",
      "- Les demandes de remboursement ou d'annulation ne sont pas des modifs en soi : cherche la cause dans l'app (paywall pas clair, essai mal expliqué, bouton d'annulation introuvable, accès premium qui ne se restaure pas) et propose la correction de cette cause.",
      "- Regroupe les sujets qui ont la même cause. Ignore ce qui ne se règle pas dans l'app.",
      "- Classe de la plus importante à la moins importante (volume, gravité, argent en jeu). 15 au plus.",
      '- Réponds en JSON : {"propositions":[{"titre":"…","detail":"pourquoi et comment, une ou deux phrases","sujets":[numéros des sujets concernés]}]}',
    ].join("\n"),
  );
  const now = new Date().toISOString();
  const rows = res.propositions.map((p) => {
    const ids = p.sujets.map((i) => list[i]).filter(Boolean);
    const nombre = ids.reduce((a, t) => a + (t.nombre as number), 0);
    const st = p.origine === "standard" && p.standard != null ? std[p.standard] : undefined;
    const raison = [p.detail, p.preuve && `Preuve : ${p.preuve}`].filter(Boolean).join("\n") || null;
    return { app_slug: slug, type: "dev", cle: norm(p.titre), topic_id: ids[0]?.id ?? null, origine: st || !ids.length ? "standard" : "retours", sujets: ids.map((t) => t.id), titre: p.titre, raison, nombre, updated_at: now };
  });
  const keep = new Set(rows.map((r) => r.cle));
  // Les anciennes propositions encore « à faire » que l'IA ne reprend plus disparaissent ; celles déjà traitées ou ajoutées à la main restent.
  const stale = (old ?? []).filter((o) => !keep.has(o.cle) && o.statut === "a_faire" && o.origine !== "manuel").map((o) => o.id);
  if (stale.length) await db.from("app_todos").delete().in("id", stale);
  if (rows.length) {
    const { error } = await db.from("app_todos").upsert(rows, { onConflict: "app_slug,type,cle" });
    if (error) throw new Error(error.message);
  }
  return { propositions: rows.length, code: code.erreur ? `code non lu : ${code.erreur}` : "code lu" };
}
