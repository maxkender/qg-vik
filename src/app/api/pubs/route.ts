import { NextResponse, type NextRequest } from "next/server";
import { adMedia, adMediaDebug, saveAd, searchLibrary, type LibAd } from "@/lib/pubs/library";
import { translateCrea } from "@/lib/pubs/translate";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Pubs : actions des membres. Rien n'est envoyé chez Meta. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; id?: string; ids?: string[]; langues?: string[]; ratio?: number; terms?: string; page_id?: string; pays?: string; actives?: boolean; ad?: LibAd; statut?: string; app?: string | null };
  const { data } = await (await supabaseServer()).auth.getUser();
  const { data: me } = await adminDb().from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  try {
    if (body.action === "traduire" && body.id && body.langues?.length) {
      return NextResponse.json(await translateCrea(adminDb(), { id: body.id, langues: body.langues.slice(0, 11), ratio: Number(body.ratio) || 0.8, who: me?.short ?? "?" }));
    }
    if (body.action === "biblio") {
      return NextResponse.json(await searchLibrary({ terms: body.terms, page_id: body.page_id, pays: body.pays, actives: body.actives }));
    }
    if (body.action === "visuels_debug" && body.id) return NextResponse.json(await adMediaDebug(body.id));
    if (body.action === "visuels" && body.ids?.length) {
      const ids = body.ids.slice(0, 24);
      const out: Record<string, { image: string | null; video: string | null }> = {};
      for (let i = 0; i < ids.length; i += 8) {
        const part = await Promise.all(ids.slice(i, i + 8).map((id) => adMedia(id)));
        part.forEach((m, k) => (out[ids[i + k]] = m));
      }
      return NextResponse.json({ visuels: out });
    }
    if (body.action === "garder" && body.ad && ["a_recreer", "inspiration", "recree"].includes(body.statut ?? "")) {
      return NextResponse.json(await saveAd(adminDb(), body.ad, { statut: body.statut!, app_slug: body.app ?? null, who: me?.short ?? "?" }));
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
