import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { playApi, playReady } from "@/lib/agent/stores";

/**
 * Google Play pour une app : les versions sur chaque canal (test interne, fermé, ouvert, production),
 * la publication en production et l'envoi de la fiche. Les écritures ne partent que sur un clic d'un membre.
 * Chez Google, publier en production envoie aussi en revue.
 */
export type PlayRelease = { canal: string; nom: string | null; codes: string[]; statut: string; part: number | null; notes: Record<string, string> };

/** Langues du QG (codes App Store) → codes Google Play. */
const PLAY_LANG: Record<string, string> = {
  "en-US": "en-US", "en-GB": "en-GB", "en-AU": "en-AU", "en-CA": "en-CA", "fr-FR": "fr-FR", "fr-CA": "fr-CA", "es-ES": "es-ES", "es-MX": "es-419", "de-DE": "de-DE",
  it: "it-IT", "pt-BR": "pt-BR", "pt-PT": "pt-PT", "nl-NL": "nl-NL", pl: "pl-PL", tr: "tr-TR", ja: "ja-JP", ko: "ko-KR", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW",
  ro: "ro", hu: "hu-HU", sv: "sv-SE", "ar-SA": "ar", da: "da-DK", cs: "cs-CZ", el: "el-GR", fi: "fi-FI", he: "iw-IL", no: "no-NO", ru: "ru-RU", "sl-SI": "sl",
  sk: "sk", hr: "hr", uk: "uk", vi: "vi", th: "th", id: "id", ms: "ms", hi: "hi-IN", ca: "ca", bg: "bg", et: "et",
};
export const PLAY_CODES = Object.values(PLAY_LANG);
export const playLang = (l: string) => PLAY_LANG[l] ?? l;
/** Code Google Play → code du QG (App Store). */
export const qgLang = (l: string) => Object.entries(PLAY_LANG).find(([, v]) => v === l)?.[0] ?? l;

export async function pkgOf(db: SupabaseClient, slug: string) {
  if (!playReady()) throw new Error("Google Play non branché.");
  const { data } = await db.from("apps").select("play_package, bundle_id").eq("slug", slug).single();
  const pkg = data?.play_package ?? data?.bundle_id;
  if (!pkg) throw new Error("Nom du paquet Android inconnu : renseigne-le dans Développement.");
  return pkg as string;
}

/** Ouvre une modification, la passe à `fn`, puis la valide (commit) ou la jette. */
export async function withEdit<T>(pkg: string, commit: boolean, fn: (edit: string) => Promise<T>): Promise<T> {
  const { id } = await playApi<{ id: string }>("POST", `${pkg}/edits`);
  try {
    const out = await fn(id);
    if (commit) await playApi("POST", `${pkg}/edits/${id}:commit`);
    else await playApi("DELETE", `${pkg}/edits/${id}`).catch(() => null);
    return out;
  } catch (e) {
    await playApi("DELETE", `${pkg}/edits/${id}`).catch(() => null);
    throw e;
  }
}

type Track = { track: string; releases?: { name?: string; versionCodes?: string[]; status: string; userFraction?: number; releaseNotes?: { language: string; text: string }[] }[] };

/** Lecture seule : ce qu'il y a sur chaque canal. */
export async function playState(db: SupabaseClient, slug: string) {
  const pkg = await pkgOf(db, slug);
  const tracks = await withEdit(pkg, false, (edit) => playApi<{ tracks?: Track[] }>("GET", `${pkg}/edits/${edit}/tracks`));
  const releases: PlayRelease[] = (tracks.tracks ?? []).flatMap((t) => (t.releases ?? []).map((r) => ({
    canal: t.track, nom: r.name ?? null, codes: r.versionCodes ?? [], statut: r.status, part: r.userFraction ?? null,
    notes: Object.fromEntries((r.releaseNotes ?? []).map((n) => [n.language, n.text])),
  })));
  return { pkg, releases };
}

/** Sur un clic : met une version (déjà envoyée sur un canal de test) en production, avec ses notes. */
export async function publishPlay(db: SupabaseClient, slug: string, input: { version: string; code: string; notes: Record<string, string> }, who: string) {
  const pkg = await pkgOf(db, slug);
  const releaseNotes = Object.entries(input.notes).filter(([, t]) => t.trim()).map(([l, t]) => ({ language: playLang(l), text: t.trim().slice(0, 500) }));
  const now = new Date().toISOString();
  const save = (patch: Record<string, unknown>) => db.from("dev_releases").upsert({ app_slug: slug, version: input.version, ...patch }, { onConflict: "app_slug,version" });
  try {
    await withEdit(pkg, true, (edit) => playApi("PUT", `${pkg}/edits/${edit}/tracks/production`, {
      track: "production",
      releases: [{ name: input.version, versionCodes: [input.code], status: "completed", ...(releaseNotes.length ? { releaseNotes } : {}) }],
    }));
    await save({ play_statut: "envoye", play_erreur: null, play_le: now, play_par: who, play_code: input.code });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await save({ play_statut: "erreur", play_erreur: msg.slice(0, 500), play_code: input.code });
    throw e;
  }
}

/** Sur un clic : envoie la fiche Play (titre, description courte et longue) d'une langue. */
export async function pushPlayListing(db: SupabaseClient, slug: string, locale: string) {
  const pkg = await pkgOf(db, slug);
  const { data: l } = await db.from("dev_listings").select("nom, play_titre, play_courte, play_longue, description").eq("app_slug", slug).eq("locale", locale).maybeSingle();
  if (!l?.play_courte || !(l.play_longue || l.description)) throw new Error("Rédige d'abord la description courte et longue Google Play.");
  const body = { language: playLang(locale), ...(l.play_titre || l.nom ? { title: String(l.play_titre || l.nom).slice(0, 30) } : {}), shortDescription: String(l.play_courte).slice(0, 80), fullDescription: String(l.play_longue || l.description).slice(0, 4000) };
  await withEdit(pkg, true, (edit) => playApi("PUT", `${pkg}/edits/${edit}/listings/${body.language}`, body));
  await db.from("dev_listings").update({ envoye_play_le: new Date().toISOString() }).eq("app_slug", slug).eq("locale", locale);
  return { ok: true, langue: body.language };
}
