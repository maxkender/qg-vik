import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Enregistrements de l'app Artura sur un Mac de GitHub (workflow « artura-demo » du dépôt du QG).
 * Aucune clé n'est donnée au Mac : le QG lui passe un jeton à usage unique, puis lui fournit
 * un lien temporaire vers le code de l'app et des liens d'envoi vers son propre stockage.
 */
export const QG_REPO = "maxkender/qg-vik";
export const ARTURA_REPO = "adrienmrtn/artura";
export const LANGUES_APP = ["fr", "en", "es", "de", "it", "pt-BR", "nl", "pl", "sv", "da", "no", "fi", "cs", "sk", "hu", "ro", "hr", "sl", "el", "tr", "ru", "ja", "ko", "he", "ar"];

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const gh = (path: string, init?: RequestInit) => fetch(`https://api.github.com${path}`, {
  ...init, cache: "no-store", redirect: "manual",
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
});

export async function launchRecording(db: SupabaseClient, opts: { langues: string[]; who: string; origin: string }) {
  if (!process.env.GITHUB_TOKEN) throw new Error("GitHub non branché (GITHUB_TOKEN).");
  const langues = opts.langues.filter((l) => LANGUES_APP.includes(l)).slice(0, 12);
  if (!langues.length) throw new Error("Aucune langue.");
  const token = randomBytes(24).toString("hex");
  const { data: job, error } = await db.from("ads_jobs").insert({ kind: "enregistrement", app_slug: "artura", langues, token_hash: sha(token), created_by: opts.who }).select("id").single();
  if (error) throw new Error(error.message);
  const res = await gh(`/repos/${QG_REPO}/actions/workflows/artura-demo.yml/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", inputs: { job: job.id, token, qg: opts.origin, langues: langues.join(" ") } }) });
  if (res.status !== 204) {
    const msg = `GitHub refuse de lancer le Mac (${res.status}) : ${(await res.text()).slice(0, 200)}`;
    await db.from("ads_jobs").update({ statut: "erreur", erreur: msg }).eq("id", job.id);
    throw new Error(msg);
  }
  return { job: job.id, langues };
}

type Job = { id: string; statut: string; token_hash: string; expires_at: string; langues: string[]; created_by: string | null };

/** Vérifie le jeton d'un travail en cours. */
export async function checkJob(db: SupabaseClient, id: string, token: string): Promise<Job | null> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{48}$/.test(token)) return null;
  const { data } = await db.from("ads_jobs").select("id, statut, token_hash, expires_at, langues, created_by").eq("id", id).maybeSingle();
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
