import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { writeListing } from "@/lib/dev/agents";
import { runIdentity } from "@/lib/dev/identity";
import type { ProjectSpec } from "@/lib/dev/project-types";
import type { Monetisation } from "@/lib/dev/types";

/** Texte : accepte aussi un objet ou un nombre (le modèle varie), ramené à une phrase. */
const flat = (v: unknown): unknown => (v && typeof v === "object" && !Array.isArray(v) ? Object.values(v).filter((x) => typeof x === "string" || typeof x === "number").join(" — ") : typeof v === "number" ? String(v) : v);
const s = (max: number) => z.preprocess(flat, z.string().trim().transform((v) => v.slice(0, max)));
const arr = <T extends z.ZodTypeAny>(t: T, n: number) => z.array(t).nullish().transform((a) => (a ?? []).slice(0, n));
const Spec = z.object({
  resume: s(600), promesse: s(200), cible: s(300),
  ecrans: arr(z.object({ nom: s(60), role: s(200), contenu: s(600) }), 14),
  onboarding: arr(z.object({ titre: s(80), contenu: s(400), but: s(160) }), 14),
  paywall: z.object({ titre: s(80), sous_titre: s(160), avantages: arr(s(90), 6), cta: s(40), essai: s(120), design: s(400) }),
  asc: z.object({ nom: s(30), sous_titre: s(30), categorie: s(40), categorie_2: s(40).nullish().transform((v) => v || null), age: s(10), mots_cles: s(100) }),
  evenements: arr(s(80), 16),
  donnees: arr(s(160), 12),
  risques_review: arr(s(240), 8),
});

const slugToBundle = (slug: string) => `com.vikstudios.${slug.replace(/[^a-z0-9]/g, "")}`;

/** Les standards Vik, pris dans la checklist du QG : le build doit tous les cocher. */
async function standards(db: SupabaseClient) {
  const { data } = await db.from("dev_check_items").select("titre, aide, etape").order("sort_order");
  return (data ?? []).filter((i) => i.etape === "avant" || i.etape === "toujours").map((i) => `- ${i.titre}${i.aide ? ` (${i.aide})` : ""}`).join("\n");
}

function buildPrompt(input: { name: string; slug: string; stack: string; idee: string; fonctionnalites: string[]; m: Monetisation; locales: string[] }, spec: z.infer<typeof Spec>, rc: ProjectSpec["revenuecat"], bundle: string, std: string) {
  const tech = input.stack === "swift"
    ? "SwiftUI (iOS 17+), architecture simple par écrans, RevenueCat SDK (Purchases + RevenueCatUI non obligatoire), StoreKit pour la demande de note (SKStoreReviewController / requestReview), AdServices."
    : "Expo (React Native, TypeScript, expo-router), react-native-purchases (RevenueCat), expo-store-review pour la note, expo-localization + i18n, AdServices via RevenueCat (enableAdServicesAttributionTokenCollection).";
  return `# ${input.name} — brief de build (Vik Studios)

## L'app
${spec.resume}
Promesse : ${spec.promesse}
Cible : ${spec.cible}
Idée de départ : ${input.idee}

## Stack
${tech}
Bundle id : ${bundle}. Langues : ${input.locales.join(", ") || "en"}. Email support : support@vikstudios.com.

## Fonctionnalités
${input.fonctionnalites.map((f) => `- ${f}`).join("\n")}

## Écrans
${spec.ecrans.map((e, i) => `${i + 1}. **${e.nom}** — ${e.role}\n   ${e.contenu}`).join("\n")}

## Onboarding (standard Vik : personnalisation → moment « wow » → paywall)
${spec.onboarding.map((o, i) => `${i + 1}. **${o.titre}** — ${o.contenu} _(but : ${o.but})_`).join("\n")}

## Paywall
- Titre : ${spec.paywall.titre}
- Sous-titre : ${spec.paywall.sous_titre}
- Avantages : ${spec.paywall.avantages.join(" · ")}
- Bouton : ${spec.paywall.cta}
- Essai : ${spec.paywall.essai}
- Design : ${spec.paywall.design}
- Paywall ${input.m.paywall === "dur" ? "DUR : pas d'accès à l'app sans essai ou achat (bouton fermer discret après quelques secondes)" : "SOUPLE : on peut fermer et utiliser une version limitée"}.
- Obligatoire Apple : prix et durée visibles, « Restaurer les achats », liens CGU (EULA Apple) et Politique de confidentialité près du bouton d'achat (règle 3.1.2).

## RevenueCat
- Entitlement : \`${rc.entitlement}\` · Offering : \`${rc.offering}\` (offering par défaut)
${rc.produits.map((p) => `- Produit \`${p.id}\` : ${p.type}, ${p.prix} ${input.m.devise}${p.essai_jours ? `, essai gratuit ${p.essai_jours} jours` : ""}`).join("\n")}
- Clé publique RevenueCat dans la config de l'app (jamais de clé secrète dans le code).
- Le statut premium se lit uniquement via l'entitlement \`${rc.entitlement}\`.

## Événements à suivre
${spec.evenements.map((e) => `- ${e}`).join("\n")}

## Données
${spec.donnees.map((d) => `- ${d}`).join("\n")}

## Standards Vik (tout doit être fait avant la soumission)
${std}

## Risques de rejet Apple à éviter
${spec.risques_review.map((r) => `- ${r}`).join("\n")}
`;
}

/** Génère tout le projet d'une nouvelle app : spec, RevenueCat, App Store, brief de build, fiche App Store et identité. */
export async function generateProject(db: SupabaseClient, slug: string, who: string) {
  const [{ data: app }, { data: p }] = await Promise.all([
    db.from("apps").select("name, bundle_id").eq("slug", slug).single(),
    db.from("dev_projects").select("*").eq("app_slug", slug).single(),
  ]);
  if (!app || !p) throw new Error("Projet introuvable.");
  await db.from("dev_projects").update({ statut: "generation", erreur: null }).eq("app_slug", slug);
  try {
    const m = p.monetisation as Monetisation;
    const spec = await llmJson(Spec,
      "Tu es product manager chez Vik Studios, un studio qui lance des apps mobiles à abonnement très rentables, poussées par des slideshows TikTok. Tu écris des specs concrètes, prêtes à coder, en français. Tu connais les règles de l'App Store Review.",
      `App : ${app.name}
Idée : ${p.idee}
Fonctionnalités voulues : ${(p.fonctionnalites as string[]).join(" ; ")}
Cible : ${p.cible ?? "à définir"} · Pays : ${(p.pays as string[]).join(", ") || "monde"}
Monétisation : essai ${m.essai_jours} jours, ${[m.hebdo && `${m.hebdo} ${m.devise}/semaine`, m.mensuel && `${m.mensuel} ${m.devise}/mois`, m.annuel && `${m.annuel} ${m.devise}/an`].filter(Boolean).join(", ")}, paywall ${m.paywall}.
Rends le JSON :
{"resume","promesse" (une phrase),"cible",
"ecrans":[{"nom","role","contenu"}] (tous les écrans de l'app, du lancement aux réglages),
"onboarding":[{"titre","contenu","but"}] (6 à 10 étapes : questions de personnalisation, preuve sociale, demande de note après un moment positif, écran de chargement « on prépare ton plan », puis paywall),
"paywall":{"titre","sous_titre","avantages":[],"cta","essai","design"},
"asc":{"nom" (30 car. max),"sous_titre" (30 car. max),"categorie","categorie_2","age" (ex. 4+),"mots_cles" (100 car., virgules, sans espaces)},
"evenements":[] (événements analytics clés : onboarding, paywall vu, essai, achat…),
"donnees":[] (ce que l'app stocke),
"risques_review":[] (risques de rejet Apple propres à cette app et comment les éviter)}`);
    const bundle = app.bundle_id || slugToBundle(slug);
    const produits: ProjectSpec["revenuecat"]["produits"] = [];
    if (m.hebdo) produits.push({ id: `${bundle}.weekly`, type: "weekly", prix: m.hebdo, essai_jours: m.essai_jours });
    if (m.mensuel) produits.push({ id: `${bundle}.monthly`, type: "monthly", prix: m.mensuel, essai_jours: produits.length ? 0 : m.essai_jours });
    if (m.annuel) produits.push({ id: `${bundle}.annual`, type: "annual", prix: m.annuel, essai_jours: m.essai_jours });
    const rc = { entitlement: "premium", offering: "default", produits };
    const full: ProjectSpec = {
      ...spec,
      revenuecat: rc,
      asc: { ...spec.asc, bundle_id: bundle, sku: `${slug}-ios` },
      build_prompt: buildPrompt({ name: app.name, slug, stack: p.stack, idee: p.idee, fonctionnalites: p.fonctionnalites, m, locales: p.locales }, spec, rc, bundle, await standards(db)),
    };
    await db.from("dev_projects").update({ spec: full, statut: "pret", generated_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("app_slug", slug);
    if (!app.bundle_id) await db.from("apps").update({ bundle_id: bundle }).eq("slug", slug);
    await db.from("dev_app_settings").upsert({ app_slug: slug, pitch: `${spec.promesse} ${spec.resume}`.slice(0, 1200), locales: p.locales, updated_at: new Date().toISOString() }, { onConflict: "app_slug" });

    // La fiche App Store dans chaque langue, et l'identité visuelle, en parallèle.
    const pitch = `${spec.promesse}\n${spec.resume}\nFonctionnalités : ${p.fonctionnalites.join(", ")}`;
    const locales = (p.locales as string[]).length ? (p.locales as string[]).slice(0, 8) : ["en-US"];
    const results = await Promise.allSettled([
      ...locales.map(async (locale) => {
        const l = await writeListing({ app: app.name, locale, pitch, current: null });
        await db.from("dev_listings").upsert({ app_slug: slug, locale, ...l, updated_at: new Date().toISOString() }, { onConflict: "app_slug,locale" });
      }),
      runIdentity(db, { app: slug, name: app.name, brief: pitch, style: "doux", couleur: null, n: 4, who }),
    ]);
    return { ok: true, echecs: results.filter((r) => r.status === "rejected").length };
  } catch (e) {
    await db.from("dev_projects").update({ statut: "erreur", erreur: e instanceof Error ? e.message.slice(0, 300) : "Erreur." }).eq("app_slug", slug);
    throw e;
  }
}
