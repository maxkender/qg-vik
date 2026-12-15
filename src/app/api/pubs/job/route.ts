import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { prepare, renderProps } from "@/lib/gen/plan";
import { checkJob, clipPath, sourceLink } from "@/lib/pubs/recording";

export const maxDuration = 300;

/** Appelée par le Mac de GitHub, avec le jeton à usage unique de son travail (pas de session). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { job?: string; token?: string; action?: string; langue?: string; n?: number; clips?: { langue: string; n: number; secondes?: number }[]; erreur?: string; id?: string; fichier?: string; apercu?: string };
  const db = adminDb();
  const job = await checkJob(db, body.job ?? "", body.token ?? "");
  if (!job) return NextResponse.json({ error: "Travail inconnu ou terminé." }, { status: 403 });
  // Signe de vie à chaque appel : un travail muet depuis 12 min est repris par le serveur de montage.
  await db.from("ads_jobs").update({ updated_at: new Date().toISOString() }).eq("id", job.id);
  const touch = (extra: Record<string, unknown> = {}) => db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString(), ...extra }).eq("id", job.id);
  try {
    if (job.kind === "rendu") {
      const faits = job.resultat?.faits ?? [];
      if (body.action === "suivante") {
        // Préparatifs demandés avec le travail, une étape par demande (chacune a ses 5 min) ; le rendu commence ensuite.
        type Prep = { sons?: boolean; sons_fait?: boolean; veo?: { categorie: string; prompt: string }[]; veo_fait?: boolean; rafraichir?: string[]; rafraichis?: string[]; preparer?: { app: string; format: string; langue: string; n: number; musique?: string; accroches?: string[] }[]; prepares?: number };
        const r = (job.resultat ?? {}) as Prep;
        const save = async (extra: Record<string, unknown>) => { job.resultat = { ...job.resultat, ...extra } as typeof job.resultat; await touch({ resultat: job.resultat }); };
        const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
        // 0 bis. Sons repris des concurrents : l'IA reconnaît le morceau, puis on va chercher l'original libre de droits.
        {
          const { sonAIdentifier, identifierSon, remplacerParOriginal } = await import("@/lib/gen/morceau");
          const son = await sonAIdentifier(db);
          if (son) {
            await identifierSon(db, son).then(() => remplacerParOriginal(db, son, job.created_by ?? "?")).then(async (o) => {
              if (!o.ok) { const { data: a } = await db.from("ads_assets").select("meta").eq("id", son).single(); await db.from("ads_assets").update({ meta: { ...((a?.meta as object) ?? {}), original_raison: o.raison } }).eq("id", son); }
            }, async (e) => {
              const { data: a } = await db.from("ads_assets").select("meta").eq("id", son).single();
              await db.from("ads_assets").update({ meta: { ...((a?.meta as object) ?? {}), morceau_erreur: msg(e) } }).eq("id", son);
            });
            return NextResponse.json({ sauter: true });
          }
        }
        // 1. Vidéos Veo (elles arrivent ensuite dans Photos, à valider).
        if (r.veo?.length && !r.veo_fait) {
          await save({ veo_fait: true });
          const veo = await import("@/lib/pubs/veo");
          const errs: string[] = [];
          for (const v of r.veo.slice(0, 12)) await veo.startVideos(db, { categorie: v.categorie, prompt: v.prompt.slice(0, 1200), n: 1, app_slug: null, who: job.created_by ?? "?" }).catch((e) => errs.push(msg(e)));
          if (errs.length) await save({ veo_erreur: errs[0] });
          return NextResponse.json({ sauter: true });
        }
        // 2. Réimport d'un concurrent (liens vidéo neufs : ceux de Meta expirent), un par demande.
        const reste = (r.rafraichir ?? []).filter((p) => !(r.rafraichis ?? []).includes(p));
        if (reste.length) {
          await save({ rafraichis: [...(r.rafraichis ?? []), reste[0]] });
          const { data: c } = await db.from("ads_concurrents").select("nom, page_id, app_slug").eq("page_id", reste[0]).maybeSingle();
          const { importAds } = await import("@/lib/pubs/importer");
          await importAds(db, { page_id: reste[0], page_name: c?.nom ?? "", app_slug: c?.app_slug ?? null, who: job.created_by ?? "?" }).catch(async (e) => save({ [`import_${reste[0]}`]: msg(e) }));
          return NextResponse.json({ sauter: true });
        }
        // 3. Sons des concurrents, répartis sur toutes les créas en cours.
        if (r.sons && !r.sons_fait) {
          await save({ sons_fait: true });
          const out = await (await import("@/lib/gen/sons")).sonsConcurrents(db, { who: job.created_by ?? "?", lancer: false, importer: false }).then((o) => ({ sons_bilan: o }), (e) => ({ sons_erreur: msg(e) }));
          await save(out);
          return NextResponse.json({ sauter: true });
        }
        // 3 bis. Sons TikTok du moment dans la niche de l'app.
        if ((r as { tendance?: string }).tendance && !(r as { tendance_fait?: boolean }).tendance_fait) {
          await save({ tendance_fait: true });
          const out = await (await import("@/lib/gen/son-lien")).sonsTendance(db, { app: (r as { tendance?: string }).tendance, who: job.created_by ?? "?" }).then((o) => ({ tendance_bilan: o }), (e) => ({ tendance_erreur: msg(e) }));
          await save(out);
          return NextResponse.json({ sauter: true });
        }
        // 3 ter. Vidéos de démo (après Veo et les imports, qui tournent pendant ce temps) pas encore découpées en passages par l'IA (une par demande).
        {
          const { aAnalyser, analyserVideo } = await import("@/lib/gen/moments");
          const [vid] = await aAnalyser(db);
          if (vid) {
            await analyserVideo(db, vid).catch(async (e) => {
              const { data: a } = await db.from("ads_assets").select("meta").eq("id", vid).single();
              await db.from("ads_assets").update({ meta: { ...((a?.meta as object) ?? {}), moments_erreur: msg(e) } }).eq("id", vid);
            });
            return NextResponse.json({ sauter: true });
          }
        }
        // 4. Nouvelles créas (comme « Générer » dans l'app), un lot par demande, après les sons pour garder leur musique.
        const k = r.prepares ?? 0;
        if (r.preparer && k < r.preparer.length) {
          await save({ prepares: k + 1 });
          const out = await prepare(db, { ...r.preparer[k], n: Math.min(20, r.preparer[k].n), who: job.created_by ?? "?" }).then((o) => ({ [`lot_${k}`]: o.lot }), (e) => ({ [`preparer_${k}`]: msg(e) }));
          await save(out);
          return NextResponse.json({ sauter: true });
        }
        // Vidéos Veo terminées : rapatriées dans Photos pendant que les rendus avancent.
        {
          const { count } = await db.from("ads_video_ops").select("name", { count: "exact", head: true });
          if (count) await (await import("@/lib/pubs/veo")).followVideos(db, { who: job.created_by ?? "?" }).catch(() => null);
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
      const clips = (body.clips ?? []).filter((c) => job.langues.includes(c.langue)).slice(0, 120);
      const rows = clips.map((c) => ({
        app_slug: "artura", type: "video", nom: `Artura · ${c.n === 2 ? "fil" : `cours ${c.n === 1 ? 1 : c.n - 1}`} · ${c.langue}`, fichier: clipPath(job.id, c.langue, c.n), taille: null,
        tags: ["enregistrement", c.langue, ...(c.n === 2 ? ["fil"] : [])], formats: ["9:16"], source: `simulateur:${job.id}:${c.langue}:${c.n}`, licence: "Notre app", meta: { job: job.id, langue: c.langue, secondes: c.secondes ?? null }, created_by: job.created_by,
      }));
      if (rows.length) { const { error } = await db.from("ads_assets").insert(rows); if (error) throw new Error(error.message); }
      await db.from("ads_jobs").update({ statut: body.erreur && !rows.length ? "erreur" : "fini", erreur: body.erreur?.slice(0, 500) ?? null, resultat: { clips: rows.length }, updated_at: new Date().toISOString() }).eq("id", job.id);
      return NextResponse.json({ ok: true, clips: rows.length });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    const err = (e instanceof Error ? `${e.message} ${e.stack?.split("\n").slice(1, 3).join(" ") ?? ""}` : String(e)).slice(0, 500);
    console.error("job", body.action, err);
    await db.from("ads_jobs").update({ erreur: err, updated_at: new Date().toISOString() }).eq("id", job.id);
    return NextResponse.json({ error: err }, { status: 502 });
  }
}
