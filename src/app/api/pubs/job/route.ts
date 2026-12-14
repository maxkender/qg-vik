import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { checkJob, clipPath, sourceLink } from "@/lib/pubs/recording";

export const maxDuration = 60;

/** Appelée par le Mac de GitHub, avec le jeton à usage unique de son travail (pas de session). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { job?: string; token?: string; action?: string; langue?: string; n?: number; clips?: { langue: string; n: number; secondes?: number }[]; erreur?: string };
  const db = adminDb();
  const job = await checkJob(db, body.job ?? "", body.token ?? "");
  if (!job) return NextResponse.json({ error: "Travail inconnu ou terminé." }, { status: 403 });
  try {
    if (body.action === "source") {
      await db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString() }).eq("id", job.id);
      return NextResponse.json({ url: await sourceLink() });
    }
    if (body.action === "envoi" && body.langue && job.langues.includes(body.langue)) {
      const { data, error } = await db.storage.from("creas").createSignedUploadUrl(clipPath(job.id, body.langue, Number(body.n) || 1));
      if (error) throw new Error(error.message);
      return NextResponse.json({ url: data.signedUrl });
    }
    if (body.action === "fini") {
      const clips = (body.clips ?? []).filter((c) => job.langues.includes(c.langue)).slice(0, 40);
      const rows = clips.map((c) => ({
        app_slug: "artura", type: "video", nom: `Artura · cours · ${c.langue}${c.n > 1 ? ` · ${c.n}` : ""}`, fichier: clipPath(job.id, c.langue, c.n), taille: null,
        tags: ["enregistrement", c.langue], formats: ["9:16"], source: "simulateur", licence: "Notre app", meta: { job: job.id, langue: c.langue, secondes: c.secondes ?? null }, created_by: job.created_by,
      }));
      if (rows.length) { const { error } = await db.from("ads_assets").insert(rows); if (error) throw new Error(error.message); }
      await db.from("ads_jobs").update({ statut: body.erreur && !rows.length ? "erreur" : "fini", erreur: body.erreur?.slice(0, 500) ?? null, resultat: { clips: rows.length }, updated_at: new Date().toISOString() }).eq("id", job.id);
      return NextResponse.json({ ok: true, clips: rows.length });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
