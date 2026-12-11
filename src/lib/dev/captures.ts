import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ascGet, ascSend, playApi, playUpload } from "@/lib/agent/stores";
import { pkgOf, playLang } from "@/lib/dev/play";
import { ascAppOf } from "@/lib/dev/release";

/**
 * Envoi des captures d'écran, sur un clic d'un membre, une image à la fois (les images viennent du navigateur).
 * App Store : remplace les captures d'une langue et d'une taille sur la version en préparation.
 * Google Play : remplace les captures téléphone d'une langue, dans une modification validée à la fin.
 */
type Row<A> = { id: string; attributes: A };
type List<A> = { data: Row<A>[] };
const EDITABLE = ["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"];
export const ASC_TYPES: Record<string, string> = { "6.9": "APP_IPHONE_67", "6.5": "APP_IPHONE_65" };

async function ascSet(db: SupabaseClient, slug: string, locale: string, displayType: string, reset: boolean) {
  const app = await ascAppOf(db, slug);
  const acc = app.account;
  const versions = await ascGet<List<{ appStoreState: string; versionString: string }>>(`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`, acc);
  const version = versions.data.find((v) => EDITABLE.includes(v.attributes.appStoreState));
  if (!version) throw new Error("Pas de version en préparation sur App Store Connect : crée-la dans Versions (Apple n'accepte de nouvelles captures que là).");
  const locs = await ascGet<List<{ locale: string }>>(`/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`, acc);
  const loc = locs.data.find((l) => l.attributes.locale === locale);
  if (!loc) throw new Error(`La langue ${locale} n'existe pas dans la v${version.attributes.versionString} : envoie d'abord sa fiche.`);
  const sets = await ascGet<List<{ screenshotDisplayType: string }>>(`/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`, acc);
  let set = sets.data.find((s) => s.attributes.screenshotDisplayType === displayType);
  if (!set) {
    const made = await ascSend<{ data: Row<{ screenshotDisplayType: string }> }>("POST", "/appScreenshotSets", { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: displayType }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: loc.id } } } } }, acc);
    set = made.data;
  } else if (reset) {
    const old = await ascGet<List<unknown>>(`/appScreenshotSets/${set.id}/appScreenshots?limit=10`, acc);
    for (const s of old.data) await ascSend("DELETE", `/appScreenshots/${s.id}`, undefined, acc);
  }
  return { setId: set.id, acc, version: version.attributes.versionString };
}

/** Une capture vers App Store Connect : réservation, envoi des morceaux, validation. */
export async function ascUploadShot(db: SupabaseClient, slug: string, input: { locale: string; size: string; reset: boolean; name: string; bytes: Uint8Array }) {
  const type = ASC_TYPES[input.size];
  if (!type) throw new Error("Taille inconnue.");
  const { setId, acc, version } = await ascSet(db, slug, input.locale, type, input.reset);
  type Op = { method: string; url: string; length: number; offset: number; requestHeaders: { name: string; value: string }[] };
  const shot = await ascSend<{ data: Row<{ uploadOperations: Op[] }> }>("POST", "/appScreenshots", { data: { type: "appScreenshots", attributes: { fileName: input.name, fileSize: input.bytes.byteLength }, relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: setId } } } } }, acc);
  for (const op of shot.data.attributes.uploadOperations) {
    const res = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])), body: input.bytes.slice(op.offset, op.offset + op.length) as BodyInit });
    if (!res.ok) throw new Error(`Envoi de l'image chez Apple refusé (${res.status}).`);
  }
  const md5 = createHash("md5").update(input.bytes).digest("hex");
  await ascSend("PATCH", `/appScreenshots/${shot.data.id}`, { data: { type: "appScreenshots", id: shot.data.id, attributes: { uploaded: true, sourceFileChecksum: md5 } } }, acc);
  return { ok: true, version };
}

/** Google Play : ouvre une modification et vide les captures téléphone de la langue. */
export async function playShotsStart(db: SupabaseClient, slug: string, locale: string) {
  const pkg = await pkgOf(db, slug);
  const { id } = await playApi<{ id: string }>("POST", `${pkg}/edits`);
  await playApi("DELETE", `${pkg}/edits/${id}/listings/${playLang(locale)}/phoneScreenshots`);
  return { edit: id };
}
export async function playShotUpload(db: SupabaseClient, slug: string, edit: string, locale: string, bytes: Uint8Array, mime: string) {
  const pkg = await pkgOf(db, slug);
  await playUpload(`${pkg}/edits/${edit}/listings/${playLang(locale)}/phoneScreenshots`, bytes, mime);
  return { ok: true };
}
export async function playShotsEnd(db: SupabaseClient, slug: string, edit: string, commit: boolean) {
  const pkg = await pkgOf(db, slug);
  if (commit) await playApi("POST", `${pkg}/edits/${edit}:commit`);
  else await playApi("DELETE", `${pkg}/edits/${edit}`).catch(() => null);
  return { ok: true };
}
