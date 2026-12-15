import { NextResponse, after, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { checkWorker, takeRenderJob } from "@/lib/pubs/recording";

let dernierSuivi = 0;

/** Appelée par le serveur de montage (Railway) toutes les quelques secondes : y a-t-il un rendu à faire ? */
export async function POST(request: NextRequest) {
  if (!checkWorker(request.headers.get("x-worker-secret"))) return NextResponse.json({ error: "Refusé." }, { status: 401 });
  const db = adminDb();
  // Les vidéos Veo n'attendent pas la file de rendu : lancées tout de suite, à côté.
  const { data: v } = await db.from("ads_jobs").select("id, resultat, created_by").eq("kind", "veo").eq("statut", "file").limit(1).maybeSingle();
  if (v) {
    const { data: pris } = await db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString() }).eq("id", v.id).eq("statut", "file").select("id");
    if (pris?.length) after(async () => {
      const veo = await import("@/lib/pubs/veo");
      const prompts = ((v.resultat as { veo?: { categorie: string; prompt: string }[] } | null)?.veo ?? []).slice(0, 12);
      const errs: string[] = [];
      let lancees = 0, modele = "";
      for (const p of prompts) {
        await veo.startVideos(db, { categorie: p.categorie, prompt: p.prompt.slice(0, 1200), n: 1, app_slug: null, who: v.created_by ?? "?" })
          .then((o) => { lancees += o.ops.length; modele = o.modele; }, (e: unknown) => { errs.push((e instanceof Error ? e.message : String(e)).slice(0, 600)); });
        if (!lancees && errs.length) break;
      }
      await db.from("ads_jobs").update({ statut: lancees ? "fini" : "erreur", erreur: errs[0] ?? null, resultat: { ...(v.resultat as object), lancees, modele, erreurs: errs.slice(0, 3) }, updated_at: new Date().toISOString() }).eq("id", v.id);
    });
  }
  // Les vidéos Veo en cours sont récupérées dès qu'elles sont prêtes (au plus toutes les 20 s).
  if (Date.now() - dernierSuivi > 20_000) {
    dernierSuivi = Date.now();
    const { count } = await db.from("ads_video_ops").select("name", { count: "exact", head: true });
    if (count) after(async () => { await (await import("@/lib/pubs/veo")).followVideos(db, { who: "veo" }).catch(() => null); });
  }
  const job = await takeRenderJob(db);
  return NextResponse.json(job ?? { rien: true });
}
