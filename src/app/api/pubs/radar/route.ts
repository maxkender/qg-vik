import { NextResponse } from "next/server";
import { releverRadar } from "@/lib/pubs/radar";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** « Relever maintenant » : un passage du radar à la demande (membres seulement). */
export async function POST() {
  const denied = await requireMember();
  if (denied) return denied;
  const { data } = await (await supabaseServer()).auth.getUser();
  const db = adminDb();
  const { data: me } = await db.from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  try {
    return NextResponse.json(await releverRadar(db, (me?.short as string | undefined) ?? "membre"));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Erreur." }, { status: 502 });
  }
}
