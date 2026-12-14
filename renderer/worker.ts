/**
 * Rendu sur une machine de GitHub (workflow render.yml) : prend les créas en attente une à une auprès du QG,
 * les rend, dépose la vidéo et l'aperçu par des liens d'envoi temporaires, puis prévient le QG.
 * JOB, TOKEN et QG viennent du workflow ; aucune clé ici.
 */
import { readFileSync } from "node:fs";
import { renderCrea } from "./render";

const { JOB, TOKEN, QG } = process.env;
const call = async (body: Record<string, unknown>) => {
  const res = await fetch(`${QG}/api/pubs/job`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: JOB, token: TOKEN, ...body }) });
  const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(out.error ?? res.status));
  return out;
};
const put = async (url: string, file: string, type: string) => {
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": type }, body: readFileSync(file) });
  if (!res.ok) throw new Error(`Envoi refusé (${res.status}) : ${(await res.text()).slice(0, 200)}`);
};

let n = 0;
for (let i = 0; i < 60; i++) {
  // Une demande peut échouer (étape longue côté QG, réseau) : on réessaie deux fois avant d'abandonner.
  let next: Record<string, unknown> | null = null;
  for (let essai = 0; essai < 3 && !next; essai++) next = await call({ action: "suivante" }).catch((e) => { console.error("suivante", e); return null; });
  if (!next) break;
  if (next.fini) break;
  if (next.sauter) continue;
  const id = next.id as string;
  try {
    const t = Date.now();
    await renderCrea(next.props as Record<string, unknown>, "out.mp4", "out.jpg");
    const up = (await call({ action: "envoi_rendu", id })) as { video: { path: string; url: string }; apercu: { path: string; url: string } };
    await put(up.video.url, "out.mp4", "video/mp4");
    await put(up.apercu.url, "out.jpg", "image/jpeg");
    await call({ action: "rendu", id, fichier: up.video.path, apercu: up.apercu.path });
    n++;
    console.log(`${next.nom} : ${Math.round((Date.now() - t) / 1000)} s`);
  } catch (e) {
    console.error(next.nom, e);
    await call({ action: "erreur_crea", id, erreur: e instanceof Error ? e.message : String(e) }).catch(() => {});
  }
}
await call({ action: "fini" });
console.log(`${n} créas rendues`);
