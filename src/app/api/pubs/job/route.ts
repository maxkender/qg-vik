import { after, NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { prepare, renderProps } from "@/lib/gen/plan";
import { checkJob, clipPath, sourceLink } from "@/lib/pubs/recording";

export const maxDuration = 300;

/** Appelée par le Mac de GitHub, avec le jeton à usage unique de son travail (pas de session). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { job?: string; token?: string; action?: string; langue?: string; n?: number; clips?: { langue: string; n: number; secondes?: number }[]; erreur?: string; id?: string; fichier?: string; apercu?: string; ids?: string[] };
  const db = adminDb();
  const job = await checkJob(db, body.job ?? "", body.token ?? "");
  if (!job) return NextResponse.json({ error: "Travail inconnu ou terminé." }, { status: 403 });
  // Signe de vie à chaque appel : un travail muet depuis 2 min est repris par le serveur de montage.
  await db.from("ads_jobs").update({ updated_at: new Date().toISOString() }).eq("id", job.id);
  const touch = (extra: Record<string, unknown> = {}) => db.from("ads_jobs").update({ statut: "en_cours", updated_at: new Date().toISOString(), ...extra }).eq("id", job.id);
  try {
    if (job.kind === "rendu") {
      const reservee = async (id: string) => (await db.from("gen_creas").select("rendu_job").eq("id", id).maybeSingle()).data?.rendu_job === job.id;
      await (await import("@/lib/pubs/veo-file")).veoEnFile(db).catch(() => null);
      const ids = (body.ids ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 16);
      // Signe de vie du serveur de montage (toutes les 30 s) : ses créas en cours restent à lui.
      if (body.action === "ping") {
        if (ids.length) await db.from("gen_creas").update({ rendu_claim: new Date().toISOString() }).in("id", ids).eq("rendu_job", job.id).eq("statut", "en_attente");
        return NextResponse.json({ ok: true });
      }
      // Le serveur s'arrête (redémarrage) : il rend ses créas et le travail, repris tout de suite par le suivant.
      if (body.action === "liberer") {
        if (ids.length) await db.from("gen_creas").update({ rendu_job: null, rendu_claim: null }).in("id", ids).eq("rendu_job", job.id);
        await db.from("ads_jobs").update({ statut: "file", updated_at: new Date(0).toISOString() }).eq("id", job.id);
        return NextResponse.json({ ok: true });
      }
      if (body.action === "suivante") {
        // Le serveur de montage tourne plusieurs boucles en parallèle : la première prépare puis monte, les autres (aide) ne font que monter.
        const aide = (body as { aide?: boolean }).aide === true;
        const rr = (job.resultat ?? {}) as { sons_prets?: boolean; prep_fini?: boolean };
        if (aide && !rr.sons_prets) return NextResponse.json({ attendre: true });
        if (!aide) {
        // Préparatifs demandés avec le travail, une étape par demande (chacune a ses 5 min) ; le rendu commence ensuite.
        type Prep = { sons?: boolean; sons_fait?: boolean; sons_passes?: number; veo?: { categorie: string; prompt: string }[]; veo_fait?: boolean; rafraichir?: string[]; rafraichis?: string[]; preparer?: { app: string; format: string; langue: string; n: number; musique?: string; accroches?: string[] }[]; prepares?: number };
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
          // Par petits lots : chaque passage copie ~2 min de vidéos, jusqu'à 10 passages.
          const passes = ((r as { sons_passes?: number }).sons_passes ?? 0) + 1;
          await save({ sons_passes: passes, ...(passes >= 10 ? { sons_fait: true } : {}) });
          const out = await (await import("@/lib/gen/sons")).sonsConcurrents(db, { who: job.created_by ?? "?", lancer: false, importer: false, appliquer: false, budget: 120_000 }).then((o) => ({ sons_bilan: o, ...(o.reste ? {} : { sons_fait: true }) }), (e) => ({ sons_erreur: msg(e), sons_fait: true }));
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
        // Les sons sont prêts : les boucles d'aide peuvent commencer à monter pendant la suite.
        if (!(r as { sons_prets?: boolean }).sons_prets) await save({ sons_prets: true });
        // 4. Nouvelles créas (comme « Générer » dans l'app), un lot par demande, après les sons pour garder leur musique.
        const k = r.prepares ?? 0;
        if (r.preparer && k < r.preparer.length) {
          await save({ prepares: k + 1 });
          const out = await prepare(db, { ...r.preparer[k], n: Math.min(20, r.preparer[k].n), who: job.created_by ?? "?" }).then((o) => ({ [`lot_${k}`]: o.lot }), (e) => ({ [`preparer_${k}`]: msg(e) }));
          await save(out);
          return NextResponse.json({ sauter: true });
        }
        // 5. (en dernier, c'est long) Vidéos de démo (après Veo et les imports, qui tournent pendant ce temps) pas encore découpées en passages par l'IA (une par demande).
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
        if (!(r as { prep_fini?: boolean }).prep_fini) await save({ prep_fini: true });
        }
        // Vidéos Veo terminées : rapatriées dans Photos pendant que les rendus avancent.
        {
          const { count } = await db.from("ads_video_ops").select("name", { count: "exact", head: true });
          if (count) await (await import("@/lib/pubs/veo")).followVideos(db, { who: job.created_by ?? "?" }).catch(() => null);
        }
        // La plus ancienne créa en attente de la semaine, réservée pour cette boucle (sans signe de vie depuis 2 min, la réservation est périmée).
        const { data: rows } = await db.from("gen_creas").select("id, nom, rendu_job, rendu_claim").eq("statut", "en_attente").gt("updated_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).order("updated_at").limit(50);
        let next: { id: string; nom: string } | null = null;
        for (const row of rows ?? []) {
          if (row.rendu_job && row.rendu_claim && Date.parse(row.rendu_claim as string) > Date.now() - 2 * 60_000) continue;
          let q = db.from("gen_creas").update({ rendu_job: job.id, rendu_claim: new Date().toISOString() }).eq("id", row.id).eq("statut", "en_attente");
          q = row.rendu_claim ? q.eq("rendu_claim", row.rendu_claim as string) : q.is("rendu_claim", null);
          const { data: pris } = await q.select("id, nom");
          if (pris?.length) { next = pris[0] as { id: string; nom: string }; break; }
        }
        if (!next) {
          const fraiche = (await db.from("ads_jobs").select("resultat").eq("id", job.id).single()).data?.resultat as { prep_fini?: boolean } | undefined;
          return NextResponse.json(aide && !fraiche?.prep_fini ? { attendre: true } : { fini: true });
        }
        try {
          return NextResponse.json({ id: next.id, ...(await renderProps(db, next.id as string)) });
        } catch (e) {
          await db.from("gen_creas").update({ statut: "erreur", erreur: e instanceof Error ? e.message : String(e) }).eq("id", next.id);
          return NextResponse.json({ id: next.id, sauter: true });
        }
      }
      if (body.action === "envoi_rendu" && body.id && (await reservee(body.id))) {
        const { data: c } = await db.from("gen_creas").select("nom").eq("id", body.id).single();
        const stamp = Date.now().toString(36);
        const video = `gen/${c!.nom}-${stamp}.mp4`, apercu = `gen/${c!.nom}-${stamp}.jpg`;
        const [v, a] = await Promise.all([db.storage.from("creas").createSignedUploadUrl(video), db.storage.from("creas").createSignedUploadUrl(apercu)]);
        if (v.error || a.error) throw new Error((v.error ?? a.error)!.message);
        return NextResponse.json({ video: { path: video, url: v.data.signedUrl }, apercu: { path: apercu, url: a.data.signedUrl } });
      }
      if (body.action === "rendu" && body.id && (await reservee(body.id)) && body.fichier?.startsWith("gen/") && body.apercu?.startsWith("gen/")) {
        const { data: c } = await db.from("gen_creas").select("fichier, apercu, asset_id, props").eq("id", body.id).single();
        const old = [c?.fichier, c?.apercu].filter((x): x is string => Boolean(x) && x !== body.fichier && x !== body.apercu);
        if (old.length) await db.storage.from("creas").remove(old);
        // L'ancien contrôle ne vaut plus pour la nouvelle vidéo.
        const { qa: _qa, ...props } = (c?.props ?? {}) as Record<string, unknown>;
        await db.from("gen_creas").update({ statut: c?.asset_id ? "gardee" : "rendu", fichier: body.fichier, apercu: body.apercu, erreur: null, props, updated_at: new Date().toISOString() }).eq("id", body.id);
        // Contrôle qualité par l'IA, après la réponse : le serveur de montage passe déjà à la suivante.
        const id = body.id;
        after(async () => { await (await import("@/lib/gen/qa")).controler(db, id).catch((e) => console.error("qa", id, e)); });
        if (c?.asset_id) await db.from("ads_assets").update({ fichier: body.fichier }).eq("id", c.asset_id);
        await touch();
        return NextResponse.json({ ok: true });
      }
      if (body.action === "erreur_crea" && body.id && (await reservee(body.id))) {
        // Son sans piste audio : on l'écarte pour de bon et la créa repart avec une autre musique.
        if (/does not contain any stream|Could not play audio|Invalid data found/i.test(body.erreur ?? "")) {
          const { data: c } = await db.from("gen_creas").select("musique").eq("id", body.id).single();
          const { data: son } = c?.musique ? await db.from("ads_assets").select("id, tags").eq("id", c.musique).single() : { data: null };
          if (son) await db.from("ads_assets").update({ tags: [...new Set([...((son.tags as string[]) ?? []), "muet"])] }).eq("id", son.id);
          const { data: autres } = await db.from("ads_assets").select("id").eq("type", "son").contains("tags", ["musique"]).not("tags", "cs", "{muet}").not("tags", "cs", "{japonais}").not("tags", "cs", "{rejete}").not("tags", "cs", "{a-valider}").not("tags", "cs", "{extrait-remplace}").neq("id", c?.musique ?? "").limit(200);
          const pick = autres?.length ? autres[Math.floor(Math.random() * autres.length)].id : null;
          if (pick) {
            await db.from("gen_creas").update({ musique: pick, statut: "en_attente", erreur: null, rendu_job: null, rendu_claim: null, updated_at: new Date().toISOString() }).eq("id", body.id).neq("statut", "jetee");
            return NextResponse.json({ ok: true });
          }
        }
        // Rendu trop lent (serveur chargé) : on réessaie deux fois avant de déclarer l'erreur.
        if (/Timeout|delayRender/i.test(body.erreur ?? "")) {
          const { data: c } = await db.from("gen_creas").select("props").eq("id", body.id).single();
          const p = (c?.props ?? {}) as Record<string, unknown>;
          const essais = Number(p._essais ?? 0);
          if (essais < 2) {
            await db.from("gen_creas").update({ props: { ...p, _essais: essais + 1 }, statut: "en_attente", erreur: null, rendu_job: null, rendu_claim: null, updated_at: new Date().toISOString() }).eq("id", body.id).neq("statut", "jetee");
            return NextResponse.json({ ok: true });
          }
        }
        await db.from("gen_creas").update({ statut: "erreur", erreur: (body.erreur ?? "Rendu impossible").slice(0, 400) }).eq("id", body.id).neq("statut", "jetee");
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
