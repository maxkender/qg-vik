import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ascApps, ascGet, ascReady, ascSend, playApi, playReady } from "@/lib/agent/stores";
import type { ProjectSpec } from "@/lib/dev/project-types";

/**
 * Mise en place d'une nouvelle app sur les stores. Apple et Google ne laissent pas créer une app par API :
 * le QG crée l'identifiant (Bundle ID), détecte l'app une fois créée à la main, puis la configure.
 * Toutes les écritures partent d'un clic d'un membre.
 */
type Row<A> = { id: string; attributes: A };
type List<A> = { data: Row<A>[]; included?: Row<Record<string, unknown>>[] };
const SITE: Record<string, string> = { unswap: "unswipe", nutria: "calyra" };
const PERIOD: Record<string, string> = { weekly: "ONE_WEEK", monthly: "ONE_MONTH", annual: "ONE_YEAR" };
const TRIAL: Record<number, string> = { 3: "THREE_DAYS", 7: "ONE_WEEK", 14: "TWO_WEEKS", 30: "ONE_MONTH" };

async function load(db: SupabaseClient, slug: string) {
  const [{ data: app }, { data: project }] = await Promise.all([
    db.from("apps").select("slug, name, bundle_id, play_package, asc_app_id").eq("slug", slug).single(),
    db.from("dev_projects").select("spec, locales").eq("app_slug", slug).maybeSingle(),
  ]);
  if (!app) throw new Error("App inconnue.");
  const spec = (project?.spec ?? null) as ProjectSpec | null;
  const bundle = (app.bundle_id as string | null) ?? spec?.asc.bundle_id ?? null;
  return { app, spec, bundle, locale: (project?.locales as string[] | undefined)?.[0] ?? "en-US" };
}

/** Où en est l'app chez Apple et chez Google (lecture seule). */
export async function setupState(db: SupabaseClient, slug: string) {
  const { app, spec, bundle, locale } = await load(db, slug);
  const out = {
    nom: spec?.asc.nom ?? app.name, bundle, sku: spec?.asc.sku ?? slug.toUpperCase(), langue: locale, categorie: spec?.asc.categorie ?? null,
    confidentialite: `https://vikstudios.com/${SITE[slug] ?? slug}`, produits: spec?.revenuecat.produits ?? [],
    bundle_cree: null as boolean | null, asc: null as { id: string; account: string } | null, abonnements: [] as string[], play: null as boolean | null, erreurs: [] as string[],
  };
  if (ascReady() && bundle) {
    try {
      const ids = await ascGet<List<{ identifier: string }>>(`/bundleIds?filter[identifier]=${encodeURIComponent(bundle)}&limit=5`);
      out.bundle_cree = ids.data.some((b) => b.attributes.identifier === bundle);
      const hit = (await ascApps()).find((a) => a.bundleId === bundle);
      if (hit) {
        out.asc = { id: hit.id, account: hit.account };
        out.bundle_cree = true;
        if (app.asc_app_id !== hit.id || app.bundle_id !== bundle) await db.from("apps").update({ asc_app_id: hit.id, bundle_id: bundle }).eq("slug", slug);
        const groups = await ascGet<List<unknown>>(`/apps/${hit.id}/subscriptionGroups?include=subscriptions&limit=10`, hit.account);
        out.abonnements = (groups.included ?? []).filter((i) => (i as { type?: string }).type === "subscriptions").map((i) => String(i.attributes.productId));
      }
    } catch (e) {
      out.erreurs.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (playReady() && bundle) {
    const pkg = (app.play_package as string | null) ?? bundle;
    try {
      await playApi("GET", `${pkg}/reviews?maxResults=1`);
      out.play = true;
      if (!app.play_package) await db.from("apps").update({ play_package: pkg }).eq("slug", slug);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      out.play = / 404 /.test(msg) ? false : null;
      if (out.play === null) out.erreurs.push(msg);
    }
  }
  return out;
}

/** Sur un clic : crée l'identifiant de l'app (Bundle ID) chez Apple. */
export async function createBundleId(db: SupabaseClient, slug: string) {
  const { app, bundle } = await load(db, slug);
  if (!bundle) throw new Error("Pas de Bundle ID dans la spec.");
  const ids = await ascGet<List<{ identifier: string }>>(`/bundleIds?filter[identifier]=${encodeURIComponent(bundle)}&limit=5`);
  if (!ids.data.some((b) => b.attributes.identifier === bundle)) {
    await ascSend("POST", "/bundleIds", { data: { type: "bundleIds", attributes: { identifier: bundle, name: String(app.name).replace(/[^A-Za-z0-9 ]/g, "").slice(0, 60) || slug, platform: "IOS" } } });
  }
  await db.from("apps").update({ bundle_id: bundle }).eq("slug", slug);
  return { ok: true, bundle };
}

/**
 * Sur un clic : configure l'app créée dans App Store Connect.
 * Nom, sous-titre et URL de confidentialité ; groupe d'abonnement ; abonnements avec prix (États-Unis) et essai gratuit.
 */
export async function configureAsc(db: SupabaseClient, slug: string) {
  const { app, spec, bundle } = await load(db, slug);
  if (!spec) throw new Error("Pas de spec : génère d'abord le projet.");
  const hit = (await ascApps()).find((a) => a.bundleId === bundle);
  if (!hit) throw new Error("App pas encore créée dans App Store Connect.");
  const acc = hit.account;
  const done: string[] = [];
  const errors: string[] = [];
  const step = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); done.push(label); } catch (e) { errors.push(`${label} : ${(e instanceof Error ? e.message : String(e)).slice(0, 180)}`); }
  };

  // 1. Nom, sous-titre et confidentialité (fiche de l'app, langue principale).
  await step("nom, sous-titre et confidentialité", async () => {
    const infos = await ascGet<List<{ appStoreState?: string; state?: string }>>(`/apps/${hit.id}/appInfos`, acc);
    const info = infos.data.find((i) => !["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"].includes(i.attributes.appStoreState ?? i.attributes.state ?? "")) ?? infos.data[0];
    const locs = await ascGet<List<{ locale: string }>>(`/appInfos/${info.id}/appInfoLocalizations?limit=50`, acc);
    const privacy = `https://vikstudios.com/${SITE[slug] ?? slug}`;
    for (const l of locs.data) {
      await ascSend("PATCH", `/appInfoLocalizations/${l.id}`, { data: { type: "appInfoLocalizations", id: l.id, attributes: { privacyPolicyUrl: privacy, ...(l.attributes.locale.startsWith("en") ? { name: spec.asc.nom.slice(0, 30), subtitle: spec.asc.sous_titre.slice(0, 30) } : {}) } } }, acc);
    }
  });

  // 2. Groupe d'abonnement.
  let groupId = "";
  await step("groupe d'abonnement", async () => {
    const groups = await ascGet<List<{ referenceName: string }>>(`/apps/${hit.id}/subscriptionGroups?limit=10`, acc);
    groupId = groups.data[0]?.id ?? "";
    if (!groupId) {
      const g = await ascSend<{ data: Row<unknown> }>("POST", "/subscriptionGroups", { data: { type: "subscriptionGroups", attributes: { referenceName: `${app.name} Premium` }, relationships: { app: { data: { type: "apps", id: hit.id } } } } }, acc);
      groupId = g.data.id;
      await ascSend("POST", "/subscriptionGroupLocalizations", { data: { type: "subscriptionGroupLocalizations", attributes: { locale: "en-US", name: `${app.name} Premium` }, relationships: { subscriptionGroup: { data: { type: "subscriptionGroups", id: groupId } } } } }, acc);
    }
  });

  // 3. Abonnements : produit, nom affiché, prix aux États-Unis, essai gratuit.
  if (groupId) {
    const existing = await ascGet<List<{ productId: string }>>(`/subscriptionGroups/${groupId}/subscriptions?limit=50`, acc);
    for (const [i, p] of spec.revenuecat.produits.entries()) {
      const label = `abonnement ${p.id}`;
      await step(label, async () => {
        let subId = existing.data.find((s) => s.attributes.productId === p.id)?.id;
        const nice = p.type === "weekly" ? "Weekly" : p.type === "monthly" ? "Monthly" : "Yearly";
        if (!subId) {
          const s = await ascSend<{ data: Row<unknown> }>("POST", "/subscriptions", { data: { type: "subscriptions", attributes: { name: `${app.name} ${nice}`, productId: p.id, subscriptionPeriod: PERIOD[p.type], groupLevel: i + 1, familySharable: false }, relationships: { group: { data: { type: "subscriptionGroups", id: groupId } } } } }, acc);
          subId = s.data.id;
          await ascSend("POST", "/subscriptionLocalizations", { data: { type: "subscriptionLocalizations", attributes: { locale: "en-US", name: `${app.name} Premium ${nice}`.slice(0, 30), description: `Full access to ${app.name}`.slice(0, 45) }, relationships: { subscription: { data: { type: "subscriptions", id: subId } } } } }, acc);
        }
        // Prix aux États-Unis : le palier Apple le plus proche du prix de la spec.
        const points = await ascGet<List<{ customerPrice: string }>>(`/subscriptions/${subId}/pricePoints?filter[territory]=USA&limit=800`, acc);
        const best = points.data.reduce<Row<{ customerPrice: string }> | null>((b, x) => (!b || Math.abs(Number(x.attributes.customerPrice) - p.prix) < Math.abs(Number(b.attributes.customerPrice) - p.prix) ? x : b), null);
        if (best) await ascSend("POST", "/subscriptionPrices", { data: { type: "subscriptionPrices", attributes: { preserveCurrentPrice: false }, relationships: { subscription: { data: { type: "subscriptions", id: subId } }, subscriptionPricePoint: { data: { type: "subscriptionPricePoints", id: best.id } }, territory: { data: { type: "territories", id: "USA" } } } } }, acc);
        if (p.essai_jours && TRIAL[p.essai_jours]) {
          await ascSend("POST", "/subscriptionIntroductoryOffers", { data: { type: "subscriptionIntroductoryOffers", attributes: { duration: TRIAL[p.essai_jours], offerMode: "FREE_TRIAL", numberOfPeriods: 1 }, relationships: { subscription: { data: { type: "subscriptions", id: subId } }, territory: { data: { type: "territories", id: "USA" } } } } }, acc).catch(() => null);
        }
      });
    }
  }
  return { fait: done, erreurs: errors };
}
