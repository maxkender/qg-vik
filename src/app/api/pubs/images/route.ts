import { NextResponse, type NextRequest } from "next/server";
import { addPins, analyse, similaires } from "@/lib/pubs/photos";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Bibliothèque photo des pubs (Pinterest, lecture seule) : exemples, analyse du style, photos similaires. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; categorie?: string; liens?: string[]; n?: number; app_slug?: string | null; prompt?: string; style?: boolean };
  const { data } = await (await supabaseServer()).auth.getUser();
  const db = adminDb();
  const { data: me } = await db.from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  const who = me?.short ?? "?";
  const app_slug = body.app_slug ?? null;
  try {
    if (body.action === "video_suivre") return NextResponse.json(await (await import("@/lib/pubs/veo")).followVideos(db, { who }));
    if (!body.categorie) throw new Error("Choisis une catégorie.");
    if (body.action === "video_lancer" && body.prompt?.trim()) return NextResponse.json(await (await import("@/lib/pubs/veo")).startVideos(db, { categorie: body.categorie, prompt: body.prompt.trim().slice(0, 1200), n: Number(body.n) || 1, app_slug, who }));
    if (body.action === "epingles") return NextResponse.json(await addPins(db, { liens: body.liens ?? [], categorie: body.categorie, app_slug, who }));
    if (body.action === "analyse") return NextResponse.json(await analyse(db, body.categorie));
    if (body.action === "similaires") return NextResponse.json(await similaires(db, { categorie: body.categorie, n: Number(body.n) || 20, app_slug, who }));
    if (body.action === "generer" && body.prompt?.trim()) return NextResponse.json(await (await import("@/lib/pubs/nanobanana")).generateImages(db, { categorie: body.categorie, prompt: body.prompt.trim().slice(0, 1200), n: Number(body.n) || 4, app_slug, who, style: body.style }));
    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
