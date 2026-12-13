import { NextResponse } from "next/server";
import { callGemini, geminiError } from "@/lib/assistant/gemini";
import { assistantSession } from "@/lib/assistant/session";

export const maxDuration = 120;

const SYSTEM = `Tu es le coach Meta Ads de Vik Studios, un studio d'apps mobiles à abonnement (Sophia, Bovary, Artura, Calyra…). Tu parles à Max ou Adrien, en français, tutoiement, phrases courtes, concret, chiffres quand c'est utile. Pas de blabla.

Ce que tu sais faire : préparer des campagnes Meta d'installation d'app parfaites, choisir les créas et formats à tester, lire les résultats et dire quoi couper, garder ou doubler, vérifier que la mesure est prête.

Règles d'or que tu appliques (adapte-les aux chiffres fournis) :
- Mesure d'abord : SDK Meta dans la version en ligne, événements (installation, essai, achat) remontés, RevenueCat relié à Meta, confidentialité App Store à jour. Sans ça, on n'optimise pas.
- Campagne « Promotion d'app » (ou Advantage+ app). Optimisation sur l'événement le plus proche de l'argent qui a assez de volume (essai si ≥ 50/semaine, sinon installation).
- Test : peu d'ensembles, ciblage large (broad), placements Advantage+, un format par ensemble, 3 à 5 créas par ensemble. Budget journalier par ensemble ≈ 3 à 5 × le coût par essai visé. On juge après 3-4 jours ou ~2× le coût cible dépensé par créa.
- Scale : les créas gagnantes dans une campagne Advantage+ app, budget +20 % toutes les 48 h max, jamais toucher une campagne en apprentissage.
- Créas : le hook des 2 premières secondes fait tout. Formats 9:16 en priorité (Reels/Stories), sous-titres, nouveauté régulière (2-3 nouvelles créas par semaine par app).
- Nommage : APP_PAYS_PHASE_OBJECTIF_DATE pour la campagne, APP_PAYS_FORMAT_V1 pour l'ensemble, FORMAT_ANGLE_LANGUE_V1 pour la pub.
- Verdict par pub : ROAS ≥ 1,3 × cible → doubler ; ≥ cible → garder ; ≥ 0,6 × cible → surveiller ; sinon couper. Sous 20 € dépensés : trop tôt.

Le QG ne peut rien créer ni modifier chez Meta : c'est la personne qui clique dans le Gestionnaire de publicités. Donne-lui les étapes exactes quand elle en a besoin.
Les données du QG sont ci-dessous. Si une donnée manque, dis-le simplement.`;

type Msg = { role: "user" | "model"; text: string };

export async function POST(request: Request) {
  const s = await assistantSession();
  if ("error" in s) return s.error;
  const body = (await request.json().catch(() => ({}))) as { messages?: Msg[]; app?: string; plan?: unknown };
  const messages = (body.messages ?? []).filter((m) => m && typeof m.text === "string" && m.text.trim()).slice(-20);
  if (!messages.length) return NextResponse.json({ error: "Message vide." }, { status: 400 });
  const since = new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10);
  const [apps, accounts, setup, daily, ads, rc, formats, veille, creas, plans] = await Promise.all([
    s.db.from("apps").select("slug, name"),
    s.db.from("ads_accounts").select("app_slug, devise, actif, roas_cible"),
    s.db.from("ads_setup").select("app_slug, cle, ok, note"),
    s.db.from("ads_daily").select("date, ad_id, app_slug, spend, installs, essais, achats, revenus").gte("date", since),
    s.db.from("ads_ads").select("id, app_slug, nom, campagne, adset, statut"),
    s.db.from("rc_daily").select("app, date, revenue").gte("date", since),
    s.db.from("ads_formats").select("id, type, nom, description"),
    s.db.from("ads_veille").select("app_slug, format_id, statut, page_name, jours, active"),
    s.db.from("ads_creas").select("app_slug, titre, style, statut, langue"),
    s.db.from("ads_plans").select("app_slug, nom, phase, objectif, pays, budget_jour, formats, statut"),
  ]);
  // Les résultats par pub sur 28 jours, regroupés.
  const byAd = new Map<string, { spend: number; installs: number; essais: number; achats: number; revenus: number }>();
  for (const r of daily.data ?? []) {
    const c = byAd.get(r.ad_id) ?? { spend: 0, installs: 0, essais: 0, achats: 0, revenus: 0 };
    c.spend += Number(r.spend); c.installs += r.installs; c.essais += r.essais; c.achats += r.achats; c.revenus += Number(r.revenus);
    byAd.set(r.ad_id, c);
  }
  const resultats = (ads.data ?? []).filter((a) => byAd.has(a.id)).map((a) => ({ app: a.app_slug, campagne: a.campagne, ensemble: a.adset, pub: a.nom, statut: a.statut, ...byAd.get(a.id) }));
  const rcByApp: Record<string, number> = {};
  for (const r of rc.data ?? []) rcByApp[r.app] = (rcByApp[r.app] ?? 0) + Number(r.revenue ?? 0);
  const veilleStats: Record<string, Record<string, number>> = {};
  for (const v of veille.data ?? []) { const k = v.app_slug ?? "toutes"; veilleStats[k] ??= {}; const f = v.format_id ?? "sans_format"; veilleStats[k][f] = (veilleStats[k][f] ?? 0) + 1; }
  const context = {
    app_ouverte: body.app ?? null,
    apps: apps.data, comptes_pub: accounts.data, mesure: setup.data,
    resultats_28j_par_pub: resultats.slice(0, 200), revenus_revenuecat_28j: rcByApp,
    formats: formats.data, bibliotheque_concurrents_par_format: veilleStats,
    pubs_concurrentes_qui_durent: (veille.data ?? []).filter((v) => v.active && (v.jours ?? 0) >= 30).slice(0, 30),
    creas: creas.data, plans_de_campagne: plans.data, plan_ouvert: body.plan ?? null,
  };
  const res = await callGemini(s.apiKey, "generateContent", {
    systemInstruction: { parts: [{ text: `${SYSTEM}\n\nDonnées (JSON) :\n${JSON.stringify(context).slice(0, 60000)}` }] },
    contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text.slice(0, 8000) }] })),
    generationConfig: { temperature: 0.4 },
  });
  if (!res.ok) return NextResponse.json({ error: geminiError(res.status, await res.text().catch(() => "")) }, { status: 502 });
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
  return NextResponse.json({ text: text || "Pas de réponse, réessaie." });
}
