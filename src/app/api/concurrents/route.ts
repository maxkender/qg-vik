import { NextResponse } from "next/server";
import { addCompetitor, analyseCompetitor, discoverCompetitors, storeData } from "@/lib/competitors";
import { adminDb } from "@/lib/sync/admin";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/**
 * Concurrents (membres seulement, lecture seule à l'extérieur : App Store public et recherche web) :
 * - { action: "ajouter", query, app } : nom ou lien App Store ;
 * - { action: "analyser", id } : relance l'analyse ;
 * - { action: "trouver", app } : trouve les concurrents connus d'une de nos apps ;
 * - { action: "store", id } : les chiffres App Store publics d'une app (note et avis par pays).
 */
export async function POST(request: Request) {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = auth.user ? await supabase.from("profiles").select("short").eq("id", auth.user.id).maybeSingle() : { data: null };
  if (!profile) return NextResponse.json({ error: "Accès réservé aux membres du QG." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; query?: string; app?: string | null; id?: string };
  const db = adminDb();
  try {
    if (body.action === "ajouter" && body.query?.trim()) return NextResponse.json(await addCompetitor(db, { query: body.query, app: body.app || null, who: profile.short }));
    if (body.action === "analyser" && body.id) return NextResponse.json(await analyseCompetitor(db, body.id));
    if (body.action === "store" && body.id && /^\d{6,}$/.test(body.id)) return NextResponse.json(await storeData(body.id));
    if (body.action === "trouver" && body.app) return NextResponse.json(await discoverCompetitors(db, { app: body.app, who: profile.short }));
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Erreur." }, { status: 502 });
  }
}
