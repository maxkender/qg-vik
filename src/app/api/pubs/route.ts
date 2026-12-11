import { NextResponse, type NextRequest } from "next/server";
import { translateCrea } from "@/lib/pubs/translate";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Pubs : actions des membres. Rien n'est envoyé chez Meta. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; id?: string; langues?: string[]; ratio?: number };
  const { data } = await (await supabaseServer()).auth.getUser();
  const { data: me } = await adminDb().from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  try {
    if (body.action === "traduire" && body.id && body.langues?.length) {
      return NextResponse.json(await translateCrea(adminDb(), { id: body.id, langues: body.langues.slice(0, 11), ratio: Number(body.ratio) || 0.8, who: me?.short ?? "?" }));
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
