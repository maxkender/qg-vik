import { NextResponse } from "next/server";
import { addCompetitor, proposeApps, analyseCompetitor, appllamaInfo, discoverCompetitors, storeData } from "@/lib/competitors";
import { adlibReady, adlibStatus, refreshAds } from "@/lib/integrations/adlibrary";
import { appllama, appllamaReady, appllamaScreens } from "@/lib/integrations/appllama";
import { adminDb } from "@/lib/sync/admin";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/**
 * Concurrents (membres seulement, lecture seule à l'extérieur : App Store public et recherche web) :
 * - { action: "ajouter", query, app } : nom ou lien App Store ;
 * - { action: "analyser", id } : relance l'analyse ;
 * - { action: "trouver", app } : trouve les concurrents connus d'une de nos apps ;
 * - { action: "store", id } : les chiffres App Store publics d'une app (note et avis par pays) ;
 * - { action: "pubs", id } : ses pubs Facebook et Instagram (Meta Ad Library) ;
 * - { action: "appllama", id } : sa fiche Appllama (revenus estimés, offres, parcours) ;
 * - { action: "ecrans", id, section } : ses écrans Appllama (welcome-screen, onboarding, paywall), non stockés.
 */
async function member() {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = auth.user ? await supabase.from("profiles").select("short").eq("id", auth.user.id).maybeSingle() : { data: null };
  return profile;
}

/** État des sources branchées : Appllama (crédits restants) et Ad Library (validité du jeton). */
export async function GET() {
  if (!(await member())) return NextResponse.json({ error: "Accès réservé aux membres du QG." }, { status: 403 });
  const [ad, credits] = await Promise.all([
    adlibStatus().catch(() => ({ ready: true as const, valide: false, expire_jours: null })),
    appllamaReady() ? appllama<{ remaining?: number; monthly_credits?: number }>("get_credits", {}).then((c) => ({ ok: true, restants: c.remaining ?? null, mois: c.monthly_credits ?? null })).catch((e) => ({ ok: false, erreur: String(e instanceof Error ? e.message : e).slice(0, 200) })) : null,
  ]);
  return NextResponse.json({ appllama: { ready: appllamaReady(), ...(credits ?? {}) }, adlib: ad });
}

export async function POST(request: Request) {
  const profile = await member();
  if (!profile) return NextResponse.json({ error: "Accès réservé aux membres du QG." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; query?: string; app?: string | null; id?: string; section?: string };
  const db = adminDb();
  try {
    if (body.action === "proposer" && body.query?.trim()) return NextResponse.json({ apps: await proposeApps(body.query.trim()) });
    if (body.action === "ajouter" && body.query?.trim()) return NextResponse.json(await addCompetitor(db, { query: body.query, app: body.app || null, who: profile.short }));
    if (body.action === "analyser" && body.id) return NextResponse.json(await analyseCompetitor(db, body.id));
    if (body.action === "store" && body.id && /^\d{6,}$/.test(body.id)) return NextResponse.json(await storeData(body.id));
    if (body.action === "pubs" && body.id) {
      if (!adlibReady()) return NextResponse.json({ error: "Ad Library non branchée : ajoute META_ADLIB_TOKEN dans Vercel." }, { status: 400 });
      return NextResponse.json(await refreshAds(db, body.id));
    }
    if ((body.action === "appllama" || body.action === "ecrans") && body.id) {
      if (!appllamaReady()) return NextResponse.json({ error: "Appllama n'est pas connecté." }, { status: 400 });
      const { data: row } = await db.from("competitors").select("store_id").eq("id", body.id).single();
      if (!row?.store_id) return NextResponse.json({ error: "Pas d'identifiant App Store pour ce concurrent." }, { status: 400 });
      if (body.action === "appllama") {
        const info = await appllamaInfo(row.store_id);
        await db.from("competitors").update({ appllama: info, appllama_at: new Date().toISOString() }).eq("id", body.id);
        return NextResponse.json({ info });
      }
      const section = ["welcome-screen", "onboarding", "paywall"].includes(body.section ?? "") ? body.section! : "paywall";
      return NextResponse.json({ screens: await appllamaScreens(row.store_id, section, section === "onboarding" ? 3 : 1) });
    }
    if (body.action === "trouver" && body.app) return NextResponse.json(await discoverCompetitors(db, { app: body.app, who: profile.short }));
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Erreur." }, { status: 502 });
  }
}
