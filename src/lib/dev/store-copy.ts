import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { gh, githubReady, repoOf } from "@/lib/dev/scan";

/**
 * Textes des stores générés par l'IA : à partir du dépôt de l'app (écrans, textes de l'interface, README),
 * de ce qui est en ligne, et d'une fiche d'une autre app Vik comme exemple. Rien n'est envoyé : tout reste dans le QG.
 */
const LIM = { nom: 30, sous_titre: 30, mots_cles: 100, promo: 170, description: 4000, nouveautes: 4000, play_titre: 30, play_courte: 80, play_longue: 4000 } as const;
const text = (max: number) => z.string().trim().max(max * 3).transform((s) => s.slice(0, max));
const opt = (max: number) => text(max).nullish().transform((v) => v ?? null);
const Fiche = z.object({
  nom: text(LIM.nom), sous_titre: text(LIM.sous_titre), mots_cles: text(LIM.mots_cles), promo: text(LIM.promo), description: text(LIM.description),
  nouveautes: opt(LIM.nouveautes), play_titre: opt(LIM.play_titre), play_courte: opt(LIM.play_courte), play_longue: opt(LIM.play_longue),
});
type FicheT = z.infer<typeof Fiche>;
const KEYS = `{"nom","sous_titre","mots_cles","promo","description","nouveautes","play_titre","play_courte","play_longue"}`;
const RULES = `Limites strictes : nom ${LIM.nom} caractères, sous_titre ${LIM.sous_titre}, mots_cles ${LIM.mots_cles} (virgules sans espace, sans répéter les mots du nom ni du sous-titre, pas de marques concurrentes), promo ${LIM.promo}, description ${LIM.description}, nouveautes ${LIM.nouveautes} (laisse vide si rien à dire), play_titre ${LIM.play_titre}, play_courte ${LIM.play_courte}, play_longue ${LIM.play_longue}.
Description App Store : accroche forte, bénéfices concrets en courtes listes, section abonnement claire (essai, renouvellement automatique, annulation dans les réglages), puis « Terms of Use » et « Privacy Policy ». Aucune fonctionnalité qui n'existe pas dans l'app, aucun prix inventé.
Google Play : play_longue reprend la description en répétant naturellement les mots-clés importants (Google indexe ce texte), et dit « Google Play » pour l'abonnement ; play_courte sans emoji.`;

/** Ce que le dépôt dit de l'app : écrans, textes de l'interface (fichier de traduction anglais), README. */
async function repoBrief(repo: string | null) {
  if (!repo || !githubReady()) return "";
  try {
    const tree = await gh<{ tree: { path: string; type: string; size?: number }[] }>(`/repos/${repo}/git/trees/HEAD?recursive=1`);
    const files = tree.tree.filter((f) => f.type === "blob" && !/(node_modules|Pods|build|dist|\.expo|android|ios\/|assets\/fonts)/.test(f.path));
    const screens = files.map((f) => f.path).filter((p) => /(^|\/)(app|screens|Screens|Views|views|features|pages)\/.+\.(tsx|swift|jsx)$/.test(p)).slice(0, 80);
    const i18n = files.find((f) => /(^|\/)(en|en-US|english)\.(json|ts)$/i.test(f.path) && (f.size ?? 0) < 200_000) ?? files.find((f) => /Localizable\.(strings|xcstrings)$/.test(f.path) && (f.size ?? 0) < 400_000);
    const readme = files.find((f) => /^readme\.md$/i.test(f.path));
    const [strings, readmeText] = await Promise.all([
      i18n ? gh<string>(`/repos/${repo}/contents/${encodeURIComponent(i18n.path).replace(/%2F/g, "/")}`, true).catch(() => "") : "",
      readme ? gh<string>(`/repos/${repo}/contents/${readme.path}`, true).catch(() => "") : "",
    ]);
    return [`Écrans du code : ${screens.join(", ")}`, strings && `Textes de l'interface (extrait) :\n${strings.slice(0, 6000)}`, readmeText && `README :\n${readmeText.slice(0, 2500)}`].filter(Boolean).join("\n\n");
  } catch {
    return "";
  }
}

async function context(db: SupabaseClient, slug: string) {
  const [{ data: app }, { data: settings }, { data: project }, { data: listings }] = await Promise.all([
    db.from("apps").select("name, repo_url").eq("slug", slug).single(),
    db.from("dev_app_settings").select("pitch, repo").eq("app_slug", slug).maybeSingle(),
    db.from("dev_projects").select("idee, fonctionnalites, cible, monetisation").eq("app_slug", slug).maybeSingle(),
    db.from("dev_listings").select("app_slug, locale, nom, sous_titre, mots_cles, promo, description, play_courte").in("locale", ["en-US", "fr-FR"]),
  ]);
  if (!app) throw new Error("App inconnue.");
  const own = (listings ?? []).filter((l) => l.app_slug === slug);
  const example = (listings ?? []).find((l) => l.app_slug !== slug && l.locale === "en-US" && (l.description?.length ?? 0) > 800);
  const repo = await repoBrief(repoOf(settings?.repo ?? app.repo_url));
  const brief = [
    settings?.pitch && `Ce que fait l'app (écrit par l'équipe) : ${settings.pitch}`,
    project && `Projet : ${project.idee}. Fonctionnalités : ${(project.fonctionnalites ?? []).join(", ")}. Cible : ${project.cible ?? "?"}. Abonnement : ${JSON.stringify(project.monetisation)}`,
    own.length && `Fiche actuelle :\n${own.map((l) => `[${l.locale}] ${l.nom} — ${l.sous_titre}\nmots-clés : ${l.mots_cles}\n${(l.description ?? "").slice(0, 1800)}`).join("\n\n")}`,
    repo,
  ].filter(Boolean).join("\n\n");
  const ex = example ? `Exemple de fiche d'une autre app Vik Studios qui marche (pour le ton et la structure, pas le contenu) :\n${example.nom} — ${example.sous_titre}\nmots-clés : ${example.mots_cles}\n${(example.description ?? "").slice(0, 2000)}` : "";
  return { name: app.name as string, brief, ex };
}

async function save(db: SupabaseClient, slug: string, locale: string, f: FicheT) {
  const patch = Object.fromEntries(Object.entries(f).filter(([, v]) => v != null && v !== ""));
  const { error } = await db.from("dev_listings").upsert({ app_slug: slug, locale, ...patch, updated_at: new Date().toISOString() }, { onConflict: "app_slug,locale" });
  if (error) throw new Error(error.message);
}

/** Génère (ou retravaille selon une consigne) la fiche d'une langue. */
export async function generateListing(db: SupabaseClient, slug: string, locale: string, consigne?: string) {
  const c = await context(db, slug);
  const { data: cur } = await db.from("dev_listings").select("nom, sous_titre, mots_cles, promo, description, nouveautes, play_titre, play_courte, play_longue").eq("app_slug", slug).eq("locale", locale).maybeSingle();
  const f = await llmJson(Fiche,
    `Tu es expert ASO. Tu écris la fiche App Store et Google Play de l'app ${c.name} (Vik Studios), en ${locale}, comme un natif, pour maximiser téléchargements et référencement.
${RULES}
${consigne ? "On te donne la fiche actuelle et une consigne : applique la consigne, garde le reste sauf si la consigne dit le contraire." : "Écris une fiche complète et meilleure que l'actuelle."}
Rends exactement ces clés : ${KEYS}.`,
    [c.brief, c.ex, cur && consigne ? `Fiche actuelle (${locale}) :\n${JSON.stringify(cur)}` : "", consigne ? `Consigne : ${consigne}` : ""].filter(Boolean).join("\n\n"));
  await save(db, slug, locale, f);
  return { ok: true };
}

/** Adapte la fiche d'une langue vers d'autres (vraie localisation ASO : mots-clés locaux, pas une traduction mot à mot). */
export async function translateListing(db: SupabaseClient, slug: string, from: string, locales: string[]) {
  const { data: src } = await db.from("dev_listings").select("nom, sous_titre, mots_cles, promo, description, nouveautes, play_titre, play_courte, play_longue").eq("app_slug", slug).eq("locale", from).single();
  if (!src) throw new Error(`Pas de fiche ${from}.`);
  const done: string[] = [];
  const errors: string[] = [];
  for (let i = 0; i < locales.length; i += 6) {
    await Promise.all(locales.slice(i, i + 6).filter((l) => l !== from).map(async (locale) => {
      try {
        const f = await llmJson(Fiche,
          `Tu localises une fiche App Store et Google Play vers ${locale}, comme un natif et pour l'ASO local : mots-clés que les gens tapent vraiment dans ce pays, pas une traduction mot à mot. Garde le sens, la structure et les noms propres.
${RULES}
Rends exactement ces clés : ${KEYS}.`,
          `Fiche source (${from}) :\n${JSON.stringify(src)}`);
        await save(db, slug, locale, f);
        done.push(locale);
      } catch (e) {
        errors.push(`${locale} : ${e instanceof Error ? e.message.slice(0, 80) : "erreur"}`);
      }
    }));
  }
  return { faites: done, erreurs: errors };
}

/** Titres des captures d'écran : un par capture, courts et percutants. */
export async function screenshotCaptions(db: SupabaseClient, slug: string, locale: string, n: number, current: string[], consigne?: string) {
  const c = await context(db, slug);
  const out = await llmJson(z.object({ titres: z.array(z.string().trim().max(120)).min(1) }),
    `Tu écris les titres des ${n} captures d'écran App Store et Google Play de l'app ${c.name}, en ${locale}. Chaque titre : 2 à 6 mots, un bénéfice concret, pas de point final, pas d'emoji. La première capture porte la promesse principale. Dans l'ordre des captures.${consigne ? " Applique la consigne donnée." : ""}
Rends exactement : {"titres": [${n} chaînes]}.`,
    [c.brief, current.some(Boolean) ? `Titres actuels : ${JSON.stringify(current)}` : "", consigne ? `Consigne : ${consigne}` : ""].filter(Boolean).join("\n\n"));
  return { titres: out.titres.slice(0, n) };
}
