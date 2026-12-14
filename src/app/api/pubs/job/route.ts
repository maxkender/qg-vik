import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { renderProps } from "@/lib/gen/plan";
import { checkJob, clipPath, sourceLink } from "@/lib/pubs/recording";

export const maxDuration = 300;

/** Appelée par le Mac de GitHub, avec le jeton à usage unique de son travail (pas de session). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { job?: string; token?: string; action?: string; langue?: string; n?: number; clips?: { langue: string; n: number; secondes?: number }[]; erreur?: string; id?: string; fichier?: string; apercu?: string };
  const db = adminDb();
  const job = await checkJob(db, body.job ?? "", body.token ?? "");
  if (!job) return NextResponse.json({ error: "Travail inconnu ou terminé." }, { status: 403 });
  const touch = (extra: Record<string, unknown> = {}) => db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString(), ...extra }).eq("id", job.id);
  try {
    if (job.kind === "rendu") {
      const faits = job.resultat?.faits ?? [];
      if (body.action === "suivante") {
        // Un rendu peut d'abord prendre les sons des concurrents et les répartir sur toutes les créas en cours.
        const r = (job.resultat ?? {}) as { sons?: boolean; sons_fait?: boolean; veo?: { categorie: string; prompt: string }[]; veo_fait?: boolean; importer?: boolean; importer_fait?: boolean };
        // Lancer des vidéos Veo demandées avec le travail (elles arrivent ensuite dans Photos, à valider).
        if (r.veo?.length && !r.veo_fait) {
          await touch({ resultat: { ...job.resultat, veo_fait: true } });
          job.resultat = { ...job.resultat, veo_fait: true } as typeof job.resultat;
          const veo = await import("@/lib/pubs/veo");
          const errs: string[] = [];
          for (const v of r.veo.slice(0, 12)) await veo.startVideos(db, { categorie: v.categorie, prompt: v.prompt.slice(0, 1200), n: 1, app_slug: null, who: job.created_by ?? "?" }).catch((e) => errs.push(e instanceof Error ? e.message : String(e)));
          if (errs.length) { job.resultat = { ...job.resultat, veo_erreur: errs[0].slice(0, 300) } as typeof job.resultat; await touch({ resultat: job.resultat }); }
        }
        // Importer les concurrents encore vides (Apify peut être long : une étape à elle seule, au passage suivant).
        if (r.importer && !r.importer_fait && r.sons_fait) {
          job.resultat = { ...job.resultat, importer_fait: true } as typeof job.resultat;
          await touch({ resultat: job.resultat });
          const out = await (await import("@/lib/gen/sons")).sonsConcurrents(db, { who: job.created_by ?? "?", lancer: false, appliquer: false }).then((o) => ({ import_bilan: o }), (e) => ({ import_erreur: (e instanceof Error ? e.message : String(e)).slice(0, 300) }));
          job.resultat = { ...job.resultat, ...out } as typeof job.resultat;
          await touch({ resultat: job.resultat });
        }
        if (r.sons && !r.sons_fait) {
          await touch({ resultat: { ...job.resultat, sons_fait: true } });
          job.resultat = { ...job.resultat, sons_fait: true } as typeof job.resultat;
          const out = await (await import("@/lib/gen/sons")).sonsConcurrents(db, { who: job.created_by ?? "?", lancer: false, importer: false }).then((o) => ({ sons_bilan: o }), (e) => ({ sons_erreur: (e instanceof Error ? e.message : String(e)).slice(0, 300) }));
          job.resultat = { ...job.resultat, ...out } as typeof job.resultat;
          await touch({ resultat: job.resultat });
        }
        // La plus ancienne créa en attente de la semaine, pas encore tentée par ce travail.
        const { data: rows } = await db.from("gen_creas").select("id, nom").eq("statut", "en_attente").gt("updated_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).order("updated_at").limit(50);
        const next = (rows ?? []).find((r) => !faits.includes(r.id as string));
        await touch({ resultat: { ...job.resultat, faits: next ? [...faits, next.id] : faits } });
        if (!next) return NextResponse.json({ fini: true });
        try {
          return NextResponse.json({ id: next.id, ...(await renderProps(db, next.id as string)) });
        } catch (e) {
          await db.from("gen_creas").update({ statut: "erreur", erreur: e instanceof Error ? e.message : String(e) }).eq("id", next.id);
          return NextResponse.json({ id: next.id, sauter: true });
        }
      }
      if (body.action === "envoi_rendu" && body.id && faits.includes(body.id)) {
        const { data: c } = await db.from("gen_creas").select("nom").eq("id", body.id).single();
        const stamp = Date.now().toString(36);
        const video = `gen/${c!.nom}-${stamp}.mp4`, apercu = `gen/${c!.nom}-${stamp}.jpg`;
        const [v, a] = await Promise.all([db.storage.from("creas").createSignedUploadUrl(video), db.storage.from("creas").createSignedUploadUrl(apercu)]);
        if (v.error || a.error) throw new Error((v.error ?? a.error)!.message);
        return NextResponse.json({ video: { path: video, url: v.data.signedUrl }, apercu: { path: apercu, url: a.data.signedUrl } });
      }
      if (body.action === "rendu" && body.id && faits.includes(body.id) && body.fichier?.startsWith("gen/") && body.apercu?.startsWith("gen/")) {
        const { data: c } = await db.from("gen_creas").select("fichier, apercu, asset_id").eq("id", body.id).single();
        const old = [c?.fichier, c?.apercu].filter((x): x is string => Boolean(x) && x !== body.fichier && x !== body.apercu);
        if (old.length) await db.storage.from("creas").remove(old);
        await db.from("gen_creas").update({ statut: c?.asset_id ? "gardee" : "rendu", fichier: body.fichier, apercu: body.apercu, erreur: null, updated_at: new Date().toISOString() }).eq("id", body.id);
        if (c?.asset_id) await db.from("ads_assets").update({ fichier: body.fichier }).eq("id", c.asset_id);
        await touch();
        return NextResponse.json({ ok: true });
      }
      if (body.action === "erreur_crea" && body.id && faits.includes(body.id)) {
        await db.from("gen_creas").update({ statut: "erreur", erreur: (body.erreur ?? "Rendu impossible").slice(0, 400) }).eq("id", body.id);
        return NextResponse.json({ ok: true });
      }
      if (body.action === "fini") {
        await db.from("ads_jobs").update({ statut: body.erreur ? "erreur" : "fini", erreur: body.erreur?.slice(0, 500) ?? null, updated_at: new Date().toISOString() }).eq("id", job.id);
        return NextResponse.json({ ok: true });
      }
      return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    }
    if (body.action === "source") {
      await db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString() }).eq("id", job.id);
      return NextResponse.json({ url: await sourceLink() });
    }
    if (body.action === "envoi" && body.langue && job.langues.includes(body.langue)) {
      const { data, error } = await db.storage.from("creas").createSignedUploadUrl(clipPath(job.id, body.langue, Number(body.n) || 1), { upsert: true });
      if (error) throw new Error(error.message);
      return NextResponse.json({ url: data.signedUrl });
    }
    if (body.action === "fini") {
      const clips = (body.clips ?? []).filter((c) => job.langues.includes(c.langue)).slice(0, 40);
      const rows = clips.map((c) => ({
        app_slug: "artura", type: "video", nom: `Artura · ${c.n === 2 ? "fil" : "cours"} · ${c.langue}`, fichier: clipPath(job.id, c.langue, c.n), taille: null,
        tags: ["enregistrement", c.langue, ...(c.n === 2 ? ["fil"] : [])], formats: ["9:16"], source: `simulateur:${job.id}:${c.langue}:${c.n}`, licence: "Notre app", meta: { job: job.id, langue: c.langue, secondes: c.secondes ?? null }, created_by: job.created_by,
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
