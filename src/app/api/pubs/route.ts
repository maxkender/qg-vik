import { NextResponse, type NextRequest } from "next/server";
import { apifyReady, searchVisuals } from "@/lib/pubs/apify";
import { importAds } from "@/lib/pubs/importer";
import { findPages, saveAd, searchLibrary, type LibAd } from "@/lib/pubs/library";
import { launchRecording } from "@/lib/pubs/recording";
import { translateCrea } from "@/lib/pubs/translate";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Pubs : actions des membres. Rien n'est envoyé chez Meta. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; id?: string; langues?: string[]; ratio?: number; terms?: string; page_id?: string; pays?: string; actives?: boolean; ad?: LibAd; statut?: string; app?: string | null; image?: string | null; video?: string | null; page_name?: string; logo?: string | null };
  const { data } = await (await supabaseServer()).auth.getUser();
  const { data: me } = await adminDb().from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  try {
    if (body.action === "traduire" && body.id && body.langues?.length) {
      return NextResponse.json(await translateCrea(adminDb(), { id: body.id, langues: body.langues.slice(0, 11), ratio: Number(body.ratio) || 0.8, who: me?.short ?? "?" }));
    }
    if (body.action === "biblio") {
      return NextResponse.json(await searchLibrary({ terms: body.terms, page_id: body.page_id, pays: body.pays, actives: body.actives }));
    }
    if (body.action === "pages" && body.terms?.trim()) return NextResponse.json({ pages: await findPages(body.terms) });
    if (body.action === "visuels") {
      if (!apifyReady()) return NextResponse.json({ pret: false, visuels: {}, ads: [] });
      return NextResponse.json({ pret: true, ...(await searchVisuals({ terms: body.terms, page_id: body.page_id, pays: body.pays, actives: body.actives })) });
    }
    if (body.action === "importer" && body.page_id && /^\d+$/.test(body.page_id)) {
      return NextResponse.json(await importAds(adminDb(), { page_id: body.page_id, page_name: body.page_name ?? "", logo: body.logo ?? null, app_slug: body.app ?? null, who: me?.short ?? "?" }));
    }
    if (body.action === "garder" && body.ad && ["a_recreer", "inspiration", "recree"].includes(body.statut ?? "")) {
      return NextResponse.json(await saveAd(adminDb(), body.ad, { statut: body.statut!, app_slug: body.app ?? null, who: me?.short ?? "?", image: body.image, video: body.video }));
    }
    if (body.action === "enregistrer") {
      return NextResponse.json(await launchRecording(adminDb(), { langues: body.langues ?? ["fr"], who: me?.short ?? "?", origin: request.nextUrl.origin }));
    }
    if (body.action === "copier_video" && body.id && /^\d+$/.test(body.id)) {
      // Copie la vidéo d'une pub de la veille dans le stockage du QG (les liens Meta expirent).
      const db = adminDb();
      const { data: ad } = await db.from("ads_veille").select("id, video_url").eq("id", body.id).maybeSingle();
      if (!ad?.video_url || !/^https:\/\/[a-z0-9.-]+\.(fbcdn\.net|facebook\.com)\//.test(ad.video_url)) return NextResponse.json({ error: "Pas de vidéo." }, { status: 404 });
      const res = await fetch(ad.video_url, { cache: "no-store" });
      if (!res.ok) return NextResponse.json({ error: `Vidéo indisponible (${res.status}).` }, { status: 502 });
      const path = `veille/${ad.id}.mp4`;
      await db.storage.from("creas").remove([path]);
      const { error } = await db.storage.from("creas").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: "video/mp4" });
      if (error) throw new Error(error.message);
      return NextResponse.json({ path });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
