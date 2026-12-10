import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { ascApps, ascGet, ascReady, ascSend } from "@/lib/agent/stores";

/**
 * Prochaine version d'une app : les builds reçus sur TestFlight, les notes de version, et l'envoi en review.
 * L'envoi à Apple (créer la version, poser les notes, attacher le build, soumettre) ne part que sur un clic d'un membre.
 */
type Data<A> = { data: { id: string; attributes: A; relationships?: Record<string, { data?: { id: string } | null }> }[]; included?: { id: string; type: string; attributes: Record<string, unknown> }[] };
export type Build = { id: string; version: string | null; numero: string; envoye_le: string; etat: string; expire: boolean; chiffrement: boolean | null };
export type AscVersion = { id: string; version: string; etat: string };

const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
async function ascAppOf(db: SupabaseClient, slug: string) {
  if (!ascReady()) throw new Error("App Store Connect non branché.");
  const { data: app } = await db.from("apps").select("name, bundle_id, asc_app_id").eq("slug", slug).single();
  if (!app) throw new Error("App inconnue.");
  const all = await ascApps();
  const hit = all.find((a) => a.id === app.asc_app_id) ?? all.find((a) => a.bundleId === app.bundle_id) ?? all.find((a) => norm(a.name).startsWith(norm(app.name.replace(/\(.*\)/, ""))));
  if (!hit) throw new Error("App introuvable dans App Store Connect : crée-la d'abord (Apple n'a pas d'API pour ça).");
  return hit;
}

/** Les derniers builds et les versions en cours, pour savoir quoi envoyer. */
export async function releaseState(db: SupabaseClient, slug: string) {
  const app = await ascAppOf(db, slug);
  const [builds, versions] = await Promise.all([
    ascGet<Data<{ version: string; uploadedDate: string; processingState: string; expired: boolean; usesNonExemptEncryption: boolean | null }>>(`/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=8&include=preReleaseVersion`, app.account),
    ascGet<Data<{ versionString: string; appStoreState: string; createdDate: string }>>(`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=6`, app.account),
  ]);
  const pre = new Map((builds.included ?? []).filter((i) => i.type === "preReleaseVersions").map((i) => [i.id, String(i.attributes.version)]));
  return {
    app_id: app.id,
    builds: builds.data.map((b): Build => ({ id: b.id, version: pre.get(b.relationships?.preReleaseVersion?.data?.id ?? "") ?? null, numero: b.attributes.version, envoye_le: b.attributes.uploadedDate, etat: b.attributes.processingState, expire: b.attributes.expired, chiffrement: b.attributes.usesNonExemptEncryption })),
    versions: versions.data.map((v) => ({ id: v.id, version: v.attributes.versionString, etat: v.attributes.appStoreState, date: v.attributes.createdDate })).sort((a, b) => b.date.localeCompare(a.date)).map(({ id, version, etat }): AscVersion => ({ id, version, etat })),
  };
}

const Notes = z.record(z.string(), z.preprocess((v) => (typeof v === "string" ? v : Array.isArray(v) ? v.join("\n") : String(v ?? "")), z.string().trim().max(4000)));

/** Notes de version (« Nouveautés ») dans chaque langue, à partir des changements cochés. */
export async function writeNotes(db: SupabaseClient, slug: string, ids: string[], locales: string[]) {
  const [{ data: app }, { data: changes }] = await Promise.all([
    db.from("apps").select("name").eq("slug", slug).single(),
    db.from("dev_changes").select("titre, detail, source").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const langs = locales.length ? locales.slice(0, 16) : ["en-US", "fr-FR"];
  const list = (changes ?? []).filter((c) => c.source !== "checklist").map((c) => `- ${c.titre}${c.detail ? ` (${c.detail.slice(0, 200)})` : ""}`).join("\n");
  return llmJson(
    Notes,
    `Tu écris les notes de version App Store (« What's New ») de l'app ${app?.name ?? slug}. Pour chaque langue demandée, 2 à 5 lignes courtes, chaleureuses et concrètes, chacune commençant par « • ». Pas de jargon technique, pas de numéro de version, pas de mention d'Apple ni de rejet. Si la liste est vide, écris une note générique sur les améliorations et corrections.
Rends un objet JSON dont les clés sont exactement ces codes de langue : ${JSON.stringify(langs)}, et les valeurs le texte dans cette langue.`,
    `Changements de cette version :\n${list || "(aucun détail)"}`,
  );
}

const EDITABLE = ["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"];
const pick = (notes: Record<string, string>, locale: string) => notes[locale] ?? notes[Object.keys(notes).find((k) => k.slice(0, 2) === locale.slice(0, 2)) ?? ""] ?? notes["en-US"] ?? Object.values(notes)[0] ?? "";

/**
 * Envoie la version en review : version (créée ou reprise), notes, chiffrement, build, soumission.
 * Chaque étape est notée pour savoir où ça a coincé.
 */
export async function submitRelease(db: SupabaseClient, slug: string, input: { version: string; buildId: string; notes: Record<string, string>; changes: string[] }, who: string) {
  const app = await ascAppOf(db, slug);
  const steps: string[] = [];
  const save = (patch: Record<string, unknown>) => db.from("dev_releases").upsert({ app_slug: slug, version: input.version, build_id: input.buildId, notes: input.notes, changes: input.changes, ...patch }, { onConflict: "app_slug,version" });
  try {
    // 1. La version : on reprend celle en préparation (ou rejetée), sinon on la crée.
    const versions = await ascGet<Data<{ versionString: string; appStoreState: string }>>(`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`, app.account);
    const live = versions.data.some((v) => ["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"].includes(v.attributes.appStoreState));
    let version = versions.data.find((v) => EDITABLE.includes(v.attributes.appStoreState));
    if (version && version.attributes.versionString !== input.version) {
      await ascSend("PATCH", `/appStoreVersions/${version.id}`, { data: { type: "appStoreVersions", id: version.id, attributes: { versionString: input.version } } }, app.account);
      steps.push(`version ${version.attributes.versionString} renommée en ${input.version}`);
    } else if (!version) {
      const created = await ascSend<{ data: { id: string; attributes: { versionString: string; appStoreState: string } } }>("POST", "/appStoreVersions", { data: { type: "appStoreVersions", attributes: { platform: "IOS", versionString: input.version }, relationships: { app: { data: { type: "apps", id: app.id } } } } }, app.account);
      version = { id: created.data.id, attributes: created.data.attributes };
      steps.push(`version ${input.version} créée`);
    } else steps.push(`version ${input.version} reprise`);

    // 2. Les notes (« Nouveautés ») : impossible sur la toute première version.
    if (live) {
      const locs = await ascGet<Data<{ locale: string }>>(`/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`, app.account);
      let n = 0;
      for (const l of locs.data) {
        const text = pick(input.notes, l.attributes.locale);
        if (!text) continue;
        await ascSend("PATCH", `/appStoreVersionLocalizations/${l.id}`, { data: { type: "appStoreVersionLocalizations", id: l.id, attributes: { whatsNew: text } } }, app.account);
        n++;
      }
      steps.push(`notes posées dans ${n} langue${n > 1 ? "s" : ""}`);
    } else steps.push("première version : pas de notes");

    // 3. Le chiffrement du build (sinon Apple bloque la soumission).
    const build = await ascGet<{ data: { attributes: { usesNonExemptEncryption: boolean | null; processingState: string } } }>(`/builds/${input.buildId}`, app.account);
    if (build.data.attributes.processingState !== "VALID") throw new Error(`le build est encore « ${build.data.attributes.processingState} » chez Apple`);
    if (build.data.attributes.usesNonExemptEncryption == null) {
      await ascSend("PATCH", `/builds/${input.buildId}`, { data: { type: "builds", id: input.buildId, attributes: { usesNonExemptEncryption: false } } }, app.account);
      steps.push("chiffrement déclaré (standard)");
    }

    // 4. Le build attaché à la version.
    await ascSend("PATCH", `/appStoreVersions/${version.id}/relationships/build`, { data: { type: "builds", id: input.buildId } }, app.account);
    steps.push("build attaché");

    // 5. La soumission en review.
    const open = await ascGet<Data<{ state: string }>>(`/reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW,UNRESOLVED_ISSUES`, app.account);
    let sub = open.data[0]?.id;
    if (!sub) sub = (await ascSend<{ data: { id: string } }>("POST", "/reviewSubmissions", { data: { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: app.id } } } } }, app.account)).data.id;
    await ascSend("POST", "/reviewSubmissionItems", { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: sub } }, appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } } } }, app.account).catch((e) => {
      if (!/409|already/i.test(String(e))) throw e;
    });
    await ascSend("PATCH", `/reviewSubmissions/${sub}`, { data: { type: "reviewSubmissions", id: sub, attributes: { submitted: true } } }, app.account);
    steps.push("envoyée en review");

    await save({ statut: "envoye", erreur: null, envoye_le: new Date().toISOString(), envoye_par: who });
    if (input.changes.length) await db.from("dev_changes").update({ statut: "fait", dans_version: false, updated_at: new Date().toISOString() }).in("id", input.changes);
    return { ok: true, steps };
  } catch (e) {
    const erreur = `${steps.length ? `${steps.join(" · ")} · ` : ""}bloqué : ${e instanceof Error ? e.message : String(e)}`.slice(0, 600);
    await save({ statut: "erreur", erreur });
    throw new Error(erreur);
  }
}
