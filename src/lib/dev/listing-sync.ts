import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ascGet, ascSend, playApi, playReady } from "@/lib/agent/stores";
import { PLAY_CODES, pkgOf, playLang, qgLang, withEdit } from "@/lib/dev/play";
import { ascAppOf } from "@/lib/dev/release";

/**
 * Fiches des stores : lecture de ce qui est en ligne (App Store Connect et Google Play) vers le QG,
 * et envoi d'une langue vers chaque store, seulement sur un clic d'un membre.
 */
type Row<A> = { id: string; attributes: A };
type List<A> = { data: Row<A>[] };
type VerLoc = { locale: string; description: string | null; keywords: string | null; promotionalText: string | null; whatsNew: string | null };
type InfoLoc = { locale: string; name: string | null; subtitle: string | null };

const EDITABLE = ["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"];
const LIVE = ["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"];

async function ascTargets(db: SupabaseClient, slug: string) {
  const app = await ascAppOf(db, slug);
  const [versions, infos] = await Promise.all([
    ascGet<List<{ versionString: string; appStoreState: string; createdDate: string }>>(`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`, app.account),
    ascGet<List<{ appStoreState?: string; state?: string }>>(`/apps/${app.id}/appInfos`, app.account),
  ]);
  const sorted = [...versions.data].sort((a, b) => b.attributes.createdDate.localeCompare(a.attributes.createdDate));
  const editable = sorted.find((v) => EDITABLE.includes(v.attributes.appStoreState)) ?? null;
  const live = sorted.find((v) => LIVE.includes(v.attributes.appStoreState)) ?? null;
  const infoState = (i: Row<{ appStoreState?: string; state?: string }>) => i.attributes.appStoreState ?? i.attributes.state ?? "";
  const infoEditable = infos.data.find((i) => !LIVE.includes(infoState(i)) && infoState(i) !== "READY_FOR_DISTRIBUTION") ?? null;
  const infoLive = infos.data.find((i) => LIVE.includes(infoState(i))) ?? infos.data[0] ?? null;
  return { app, editable, live, read: editable ?? live ?? sorted[0] ?? null, infoEditable, infoRead: infoEditable ?? infoLive };
}

/** Lit les deux stores et remplit les fiches du QG (écrase ce qui est dans le QG pour les langues trouvées). */
export async function importListings(db: SupabaseClient, slug: string) {
  const rows = new Map<string, Record<string, unknown>>();
  const get = (locale: string) => rows.get(locale) ?? (rows.set(locale, { app_slug: slug, locale }), rows.get(locale)!);
  const errors: string[] = [];

  try {
    const t = await ascTargets(db, slug);
    const [ver, info] = await Promise.all([
      t.read ? ascGet<List<VerLoc>>(`/appStoreVersions/${t.read.id}/appStoreVersionLocalizations?limit=50`, t.app.account) : { data: [] },
      t.infoRead ? ascGet<List<InfoLoc>>(`/appInfos/${t.infoRead.id}/appInfoLocalizations?limit=50`, t.app.account) : { data: [] },
    ]);
    for (const l of ver.data) Object.assign(get(l.attributes.locale), { description: l.attributes.description, mots_cles: l.attributes.keywords, promo: l.attributes.promotionalText, nouveautes: l.attributes.whatsNew });
    for (const l of info.data) Object.assign(get(l.attributes.locale), { nom: l.attributes.name, sous_titre: l.attributes.subtitle });
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  if (playReady()) {
    try {
      const pkg = await pkgOf(db, slug);
      const out = await withEdit(pkg, false, (edit) => playApi<{ listings?: { language: string; title?: string; shortDescription?: string; fullDescription?: string }[] }>("GET", `${pkg}/edits/${edit}/listings`));
      for (const l of out.listings ?? []) Object.assign(get(qgLang(l.language)), { play_titre: l.title ?? null, play_courte: l.shortDescription ?? null, play_longue: l.fullDescription ?? null });
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  const now = new Date().toISOString();
  const list = [...rows.values()].map((r) => ({ ...r, importe_le: now, updated_at: now }));
  if (list.length) {
    const { error } = await db.from("dev_listings").upsert(list, { onConflict: "app_slug,locale" });
    if (error) throw new Error(error.message);
  }
  // Anciennes lignes au code Google (da-DK…) quand la langue a un code App Store (da) : fusionnées ci-dessus.
  const stale = PLAY_CODES.filter((c) => qgLang(c) !== c);
  if (stale.length) await db.from("dev_listings").delete().eq("app_slug", slug).in("locale", stale);
  return { langues: list.length, erreurs: errors };
}

/**
 * Sur un clic : envoie une langue sur App Store Connect.
 * Description, mots-clés et nouveautés ne se changent que sur une version en préparation ; le texte promo, à tout moment.
 * Nom et sous-titre se changent avec une version en préparation.
 */
export async function pushAscListing(db: SupabaseClient, slug: string, locale: string) {
  const { data: l } = await db.from("dev_listings").select("nom, sous_titre, mots_cles, promo, description, nouveautes").eq("app_slug", slug).eq("locale", locale).single();
  if (!l) throw new Error("Fiche introuvable.");
  const t = await ascTargets(db, slug);
  const acc = t.app.account;
  const done: string[] = [];
  const skipped: string[] = [];
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ""));

  // Textes de la version
  const target = t.editable ?? t.live;
  if (target) {
    const attrs = t.editable
      ? clean({ description: l.description, keywords: l.mots_cles, promotionalText: l.promo, ...(t.live ? { whatsNew: l.nouveautes } : {}) })
      : clean({ promotionalText: l.promo });
    if (!t.editable) skipped.push("description, mots-clés et nouveautés (pas de version en préparation : crée-la dans Versions)");
    const locs = await ascGet<List<{ locale: string }>>(`/appStoreVersions/${target.id}/appStoreVersionLocalizations?limit=50`, acc);
    const existing = locs.data.find((x) => x.attributes.locale === locale);
    if (Object.keys(attrs).length) {
      if (existing) await ascSend("PATCH", `/appStoreVersionLocalizations/${existing.id}`, { data: { type: "appStoreVersionLocalizations", id: existing.id, attributes: attrs } }, acc);
      else if (t.editable) await ascSend("POST", "/appStoreVersionLocalizations", { data: { type: "appStoreVersionLocalizations", attributes: { locale, ...attrs }, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: target.id } } } } }, acc);
      else skipped.push(`langue ${locale} absente de la version en ligne`);
      done.push(t.editable ? `textes de la v${t.editable.attributes.versionString}` : "texte promo");
    }
  } else skipped.push("aucune version sur App Store Connect");

  // Nom et sous-titre
  if (t.infoEditable && (l.nom || l.sous_titre)) {
    const locs = await ascGet<List<InfoLoc>>(`/appInfos/${t.infoEditable.id}/appInfoLocalizations?limit=50`, acc);
    const existing = locs.data.find((x) => x.attributes.locale === locale);
    const attrs = clean({ name: l.nom, subtitle: l.sous_titre });
    if (existing) await ascSend("PATCH", `/appInfoLocalizations/${existing.id}`, { data: { type: "appInfoLocalizations", id: existing.id, attributes: attrs } }, acc);
    else if (l.nom) await ascSend("POST", "/appInfoLocalizations", { data: { type: "appInfoLocalizations", attributes: { locale, ...attrs }, relationships: { appInfo: { data: { type: "appInfos", id: t.infoEditable.id } } } } }, acc);
    done.push("nom et sous-titre");
  } else if (l.nom || l.sous_titre) skipped.push("nom et sous-titre (modifiables seulement avec une version en préparation)");

  await db.from("dev_listings").update({ envoye_asc_le: new Date().toISOString() }).eq("app_slug", slug).eq("locale", locale);
  return { fait: done, ignore: skipped, langue_play: playLang(locale) };
}
