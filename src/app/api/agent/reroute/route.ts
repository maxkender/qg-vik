import { NextResponse } from "next/server";
import { fetchMail, gmailReady, gmailUrl, isBox } from "@/lib/agent/gmail";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";

/**
 * Un mail mal trié (pris pour un posteur, ou rangé dans la boîte) est renvoyé vers le support d'une app :
 * on le relit dans Gmail (lecture seule) et on le remet dans la file, à classer au prochain passage.
 */
export async function POST(request: Request) {
  const denied = await requireMember();
  if (denied) return denied;
  const { id, app } = (await request.json().catch(() => ({}))) as { id?: string; app?: string };
  if (!id || !app) return NextResponse.json({ error: "Mail ou app manquant." }, { status: 400 });
  try {
    const db = adminDb();
    const { data: row } = await db.from("mail_digest_items").select("id, box").eq("id", id).maybeSingle();
    const { data: known } = await db.from("apps").select("slug").eq("slug", app).maybeSingle();
    if (!row || !known || !isBox(row.box)) return NextResponse.json({ error: "Mail ou app introuvable." }, { status: 404 });
    if (!gmailReady(row.box)) return NextResponse.json({ error: "Cette boîte Gmail n'est pas branchée." }, { status: 503 });
    const m = await fetchMail(row.box, row.id);
    const { error } = await db.from("feedback_items").upsert({ id: `mail:${m.id}`, app_slug: app, source: "mail", box: row.box, thread_id: m.threadId, auteur: m.from, auteur_email: m.fromEmail, titre: m.subject, texte: m.text, recu_le: new Date(m.at).toISOString(), url: gmailUrl(row.box, m.threadId) }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    await db.from("mail_digest_items").delete().eq("id", row.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("agent reroute:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "Impossible." }, { status: 502 });
  }
}
