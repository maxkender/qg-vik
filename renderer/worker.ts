/**
 * Rendu des créas : prend les créas en attente une à une auprès du QG, les rend, dépose la vidéo et l'aperçu
 * par des liens d'envoi temporaires, puis prévient le QG.
 * - Sur GitHub (render.yml) : JOB, TOKEN et QG viennent du workflow, un seul travail.
 * - Sur Railway : QG_URL et RENDER_WORKER_SECRET, toujours allumé, prend les rendus mis en file par le QG.
 * Aucune clé de base de données ici.
 */
import { readFileSync } from "node:fs";
import { renderCrea } from "./render";

/** Rend toutes les créas d'un travail du QG, une par une, avec son jeton à usage unique. */
async function runJob(QG: string, JOB: string, TOKEN: string) {
  const call = async (body: Record<string, unknown>) => {
    const res = await fetch(`${QG}/api/pubs/job`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: JOB, token: TOKEN, ...body }), signal: AbortSignal.timeout(330_000) });
    const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(out.error ?? res.status));
    return out;
  };
  // RENDER_CONCURRENCY boucles en parallèle (3 par défaut) : la première prépare puis monte, les autres montent dès que les sons sont prêts.
  // Signe de vie toutes les 30 s (même pendant une longue étape) ; à l'arrêt, les créas en cours sont rendues à la file.
  const enCours = new Set<string>();
  const ping = setInterval(() => { call({ action: "ping", ids: [...enCours] }).catch(() => {}); }, 30_000);
  arreter = async () => { clearInterval(ping); await call({ action: "liberer", ids: [...enCours] }).catch(() => {}); };
  const N = Math.min(8, Math.max(1, Number(process.env.RENDER_CONCURRENCY) || 3));
  let n = 0;
  let echec = "";
  const boucle = async (k: number) => {
    const aide = k > 0;
    const out = `out-${k}.mp4`, img = `out-${k}.jpg`;
    for (let i = 0; i < 400 && !echec; i++) {
      // Une demande peut échouer (étape longue côté QG, réseau) : on réessaie deux fois avant d'abandonner.
      let next: Record<string, unknown> | null = null;
      let derniere = "";
      for (let essai = 0; essai < 3 && !next; essai++) next = await call({ action: "suivante", aide }).catch((e) => { derniere = e instanceof Error ? e.message : String(e); console.error("suivante", k, e); return null; });
      if (!next) { if (!aide) echec = `Préparation : ${derniere}`; return; }
      if (next.fini) return;
      if (next.attendre) { await new Promise((r) => setTimeout(r, 10_000)); continue; }
      if (next.sauter) continue;
      const id = next.id as string;
      enCours.add(id);
      try {
        const t = Date.now();
        await renderCrea(next.props as Record<string, unknown>, out, img);
        const up = (await call({ action: "envoi_rendu", id })) as { video: { path: string; url: string }; apercu: { path: string; url: string } };
        await put(up.video.url, out, "video/mp4");
        await put(up.apercu.url, img, "image/jpeg");
        await call({ action: "rendu", id, fichier: up.video.path, apercu: up.apercu.path });
        n++;
        console.log(`[${k}] ${next.nom} : ${Math.round((Date.now() - t) / 1000)} s`);
      } catch (e) {
        console.error(next.nom, e);
        await call({ action: "erreur_crea", id, erreur: e instanceof Error ? e.message : String(e) }).catch(() => {});
      } finally {
        enCours.delete(id);
      }
    }
  };
  await Promise.all(Array.from({ length: N }, (_, k) => boucle(k))).finally(() => { clearInterval(ping); arreter = null; });
  if (echec) { await call({ action: "fini", erreur: echec }).catch(() => {}); return; }
  await call({ action: "fini" }).catch((e) => console.error("fini", e));
  console.log(`${n} créas rendues`);
}

/** Arrêt demandé (Railway redémarre le serveur) : on rend le travail en cours avant de partir. */
let arreter: (() => Promise<void>) | null = null;
for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => { console.log(`${sig} : créas en cours rendues à la file`); void (arreter?.() ?? Promise.resolve()).finally(() => process.exit(0)); });

const put = async (url: string, file: string, type: string) => {
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": type }, body: readFileSync(file), signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`Envoi refusé (${res.status}) : ${(await res.text()).slice(0, 200)}`);
};

const { JOB, TOKEN, QG, QG_URL, RENDER_WORKER_SECRET } = process.env;
if (JOB && TOKEN && QG) {
  // Une machine de GitHub (render.yml) : un seul travail, puis elle s'arrête.
  await runJob(QG, JOB, TOKEN);
} else if (QG_URL && RENDER_WORKER_SECRET) {
  // Serveur de montage (Railway) : toujours allumé, il demande au QG toutes les 10 s s'il y a un rendu en file.
  if (!/^https:\/\/qg-vik\.vercel\.app$/.test(QG_URL)) throw new Error("QG_URL inattendue.");
  console.log("Serveur de montage prêt.");
  for (;;) {
    const job = await fetch(`${QG_URL}/api/pubs/worker`, { method: "POST", headers: { "x-worker-secret": RENDER_WORKER_SECRET }, signal: AbortSignal.timeout(60_000) })
      .then(async (r) => { if (r.status === 401) console.error("Secret refusé : RENDER_WORKER_SECRET doit être identique dans Railway et Vercel."); return r.ok ? ((await r.json()) as { job?: string; token?: string }) : null; })
      .catch((e) => { console.error("QG injoignable", e); return null; });
    if (job?.job && job.token) {
      console.log(`Travail ${job.job}`);
      await runJob(QG_URL, job.job, job.token).catch((e) => console.error("Travail", e));
    } else await new Promise((r) => setTimeout(r, 10_000));
  }
} else {
  throw new Error("Il faut JOB, TOKEN et QG (GitHub) ou QG_URL et RENDER_WORKER_SECRET (Railway).");
}
