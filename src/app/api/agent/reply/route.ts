import { NextResponse } from "next/server";
import { deliver, type DraftRow, type FeedbackRow } from "@/lib/agent/reply";
import { adminDb } from "@/lib/sync/admin";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/**
 * Un membre clique « Envoyer » (mail), « Publier » (avis) ou « Tout envoyer ». C'est le seul chemin d'envoi tant que l'automatique est désactivé.
 * `draft_id` + `texte` : une réponse. `draft_ids` : plusieurs brouillons, chacun avec son texte enregistré.
 */
export async function POST(request: Request) {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = auth.user ? await supabase.from("profiles").select("short").eq("id", auth.user.id).maybeSingle() : { data: null };
  if (!profile) return NextResponse.json({ error: "Accès réservé aux membres du QG." }, { status: 403 });
  const { draft_id, texte, draft_ids } = (await request.json().catch(() => ({}))) as { draft_id?: string; texte?: string; draft_ids?: string[] };
  const db = adminDb();
  const sendOne = async (id: string, body?: string, bulk = false) => {
    const { data: draft } = await db.from("reply_drafts").select("*").eq("id", id).maybeSingle();
    if (!draft || draft.statut !== "brouillon") throw new Error("Ce brouillon n'est plus à envoyer.");
    // « Tout envoyer » ne prend jamais un remboursement avant J+14 ; un clic sur une réponse, si.
    if (bulk && draft.envoyer_le && new Date(draft.envoyer_le).getTime() > Date.now()) throw new Error("Remboursement : pas avant J+14.");
    const { data: item } = await db.from("feedback_items").select("id, app_slug, source, box, thread_id, auteur_email, titre").eq("id", draft.feedback_id).maybeSingle();
    if (!item) throw new Error("Retour d'origine introuvable.");
    await deliver(db, draft as DraftRow, item as FeedbackRow, (body ?? draft.texte).trim(), profile.short);
  };
  if (Array.isArray(draft_ids)) {
    let ok = 0;
    const errors: string[] = [];
    for (const id of draft_ids.slice(0, 100)) {
      try { await sendOne(id, undefined, true); ok++; } catch (e) { errors.push(e instanceof Error ? e.message.slice(0, 120) : "Envoi impossible."); }
    }
    return NextResponse.json({ ok, errors });
  }
  const body = (texte ?? "").trim();
  if (!draft_id || !body) return NextResponse.json({ error: "Réponse vide." }, { status: 400 });
  try {
    await sendOne(draft_id, body);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("agent envoi:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "Envoi impossible." }, { status: 502 });
  }
}
