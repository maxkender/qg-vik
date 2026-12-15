import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Enregistrements de l'app Artura sur un Mac de GitHub (workflow « artura-demo » du dépôt du QG).
 * Aucune clé n'est donnée au Mac : le QG lui passe un jeton à usage unique, puis lui fournit
 * un lien temporaire vers le code de l'app et des liens d'envoi vers son propre stockage.
 */
export const QG_REPO = "maxkender/qg-vik";
export const ARTURA_REPO = "adrienmrtn/artura";
/** Adresse publique du QG, la seule que les workflows acceptent. */
export const QG_URL = "https://qg-vik.vercel.app";
export const LANGUES_APP = ["fr", "en", "es", "de", "it", "pt-BR", "nl", "pl", "sv", "da", "no", "fi", "cs", "sk", "hu", "ro", "hr", "sl", "el", "tr", "ru", "ja", "ko", "he", "ar"];

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const gh = (path: string, init?: RequestInit) => fetch(`https://api.github.com${path}`, {
  ...init, cache: "no-store", redirect: "manual",
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
});

/** Crée un travail avec son jeton à usage unique et lance le workflow GitHub correspondant. */
async function dispatch(db: SupabaseClient, q: { kind: string; app: string | null; workflow: string; langues?: string[]; who: string }) {
  if (!process.env.GITHUB_TOKEN) throw new Error("GitHub non branché (GITHUB_TOKEN).");
  const token = randomBytes(24).toString("hex");
  const { data: job, error } = await db.from("ads_jobs").insert({ kind: q.kind, app_slug: q.app, langues: q.langues ?? [], token_hash: sha(token), created_by: q.who }).select("id").single();
  if (error) throw new Error(error.message);
  const inputs: Record<string, string> = { job: job.id, token, qg: QG_URL };
  if (q.langues) inputs.langues = q.langues.join(" ");
  const res = await gh(`/repos/${QG_REPO}/actions/workflows/${q.workflow}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", inputs }) });
  if (res.status !== 204) {
    const msg = `GitHub refuse de lancer le travail (${res.status}) : ${(await res.text()).slice(0, 200)}`;
    await db.from("ads_jobs").update({ statut: "erreur", erreur: msg }).eq("id", job.id);
    throw new Error(msg);
  }
  return job.id as string;
}

export async function launchRecording(db: SupabaseClient, opts: { langues: string[]; who: string }) {
  const langues = opts.langues.filter((l) => LANGUES_APP.includes(l)).slice(0, 12);
  if (!langues.length) throw new Error("Aucune langue.");
  const job = await dispatch(db, { kind: "enregistrement", app: "artura", workflow: "artura-demo.yml", langues, who: opts.who });
  return { job, langues };
}

/** Lance le rendu des créas en attente sur une machine Linux de GitHub, sauf si un rendu tourne déjà (il les prendra). */
export async function launchRender(db: SupabaseClient, opts: { who: string }) {
  const { data: active } = await db.from("ads_jobs").select("id, statut, updated_at").eq("kind", "rendu").in("statut", ["lance", "en_cours"]).gt("updated_at", new Date(Date.now() - 12 * 60_000).toISOString()).limit(1);
  if (active?.length) return { job: active[0].id as string, deja: true };
  // Serveur de montage branché (Railway) : le travail attend en file, le serveur le prend dans les secondes qui suivent.
  if (process.env.RENDER_WORKER_SECRET) {
    const { data: file } = await db.from("ads_jobs").select("id").eq("kind", "rendu").eq("statut", "file").limit(1);
    if (file?.length) return { job: file[0].id as string, deja: true };
    const { data: job, error } = await db.from("ads_jobs").insert({ kind: "rendu", statut: "file", token_hash: sha(randomBytes(24).toString("hex")), created_by: opts.who }).select("id").single();
    if (error) throw new Error(error.message);
    return { job: job.id as string, deja: false };
  }
  return { job: await dispatch(db, { kind: "rendu", app: null, workflow: "render.yml", who: opts.who }), deja: false };
}

type Job = { id: string; kind: string; statut: string; token_hash: string; expires_at: string; langues: string[]; resultat: { faits?: string[]; clips?: number } | null; created_by: string | null };

/** Le serveur de montage prend le plus ancien rendu en file : nouveau jeton à usage unique, valable 3 h. */
export async function takeRenderJob(db: SupabaseClient) {
  // Un travail sans signe de vie depuis 2 min (serveur de montage redémarré en route) est repris là où il en était.
  const perdu = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data: rows } = await db.from("ads_jobs").select("id, statut").eq("kind", "rendu").or(`statut.eq.file,and(statut.in.(lance,en_cours),updated_at.lt.${perdu})`).order("created_at").limit(1);
  if (!rows?.length) return null;
  const token = randomBytes(24).toString("hex");
  const { data } = await db.from("ads_jobs").update({ statut: "lance", token_hash: sha(token), expires_at: new Date(Date.now() + 3 * 3600_000).toISOString(), updated_at: new Date().toISOString() }).eq("id", rows[0].id).eq("statut", rows[0].statut as string).select("id");
  return data?.length ? { job: rows[0].id as string, token } : null;
}

/** Vérifie le secret partagé avec le serveur de montage (RENDER_WORKER_SECRET, dans Vercel et Railway). */
export function checkWorker(secret: string | null) {
  const want = process.env.RENDER_WORKER_SECRET;
  if (!want || !secret) return false;
  const a = Buffer.from(sha(secret)), b = Buffer.from(sha(want));
  return timingSafeEqual(a, b);
}

/** Vérifie le jeton d'un travail en cours. */
export async function checkJob(db: SupabaseClient, id: string, token: string): Promise<Job | null> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{48}$/.test(token)) return null;
  const { data } = await db.from("ads_jobs").select("id, kind, statut, token_hash, expires_at, langues, resultat, created_by").eq("id", id).maybeSingle();
  if (!data || ["fini", "erreur"].includes(data.statut) || new Date(data.expires_at) < new Date()) return null;
  const a = Buffer.from(sha(token)), b = Buffer.from(data.token_hash);
  return a.length === b.length && timingSafeEqual(a, b) ? (data as Job) : null;
}

/** Lien temporaire (quelques minutes) vers l'archive du code d'Artura. */
export async function sourceLink() {
  const res = await gh(`/repos/${ARTURA_REPO}/tarball/main`);
  const url = res.headers.get("location");
  if (!url) throw new Error(`Code de l'app inaccessible (${res.status}).`);
  return url;
}

export const clipPath = (job: string, langue: string, n: number) => `assets/artura/enregistrements/${job}/${langue}-${n}.mp4`;
