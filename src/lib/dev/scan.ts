import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ascApps, ascGet, ascReady } from "@/lib/agent/stores";

/**
 * L'analyse d'une app pour la page Développement, en lecture seule :
 * - le code, sur son dépôt GitHub (GITHUB_TOKEN, lecture seule) : demande de note, RevenueCat, restauration, AdServices… ;
 * - App Store Connect : la fiche dans chaque langue, les captures, les URL, la version en ligne ou en revue ;
 * - le QG : clé RevenueCat, support branché, codes promo en stock.
 * Rien n'est jamais écrit ailleurs.
 */
export type Check = { ok: boolean | null; detail: string };
export type AscLocale = { locale: string; nom: string | null; sous_titre: string | null; description: number; mots_cles: number; promo: number; captures: number; support_url: string | null };
export type Scan = {
  checks: Record<string, Check>;
  code?: { repo: string; fichiers: number; erreur?: string };
  asc?: { app_id: string; version: string | null; etat: string | null; versions: { version: string; etat: string; date: string }[]; locales: AscLocale[]; privacy_url: string | null; erreur?: string };
};

export const githubReady = () => Boolean(process.env.GITHUB_TOKEN);

/** Les motifs cherchés dans le code (Swift, React Native, Expo, Flutter). */
const CODE: Record<string, { label: string; re: RegExp; file?: RegExp }> = {
  code_note: { label: "demande de note", re: /SKStoreReviewController|requestReview|StoreReview\.|expo-store-review|in_app_review|InAppReview|react-native-rate/ },
  code_revenuecat: { label: "RevenueCat", re: /Purchases\.configure|Purchases\.shared|react-native-purchases|purchases_flutter|configureWithAPIKey/ },
  code_restore: { label: "restauration des achats", re: /restorePurchases|restoreTransactions|restore_purchases|Restaurer les achats|Restore Purchases/i },
  code_adservices: { label: "attribution AdServices", re: /enableAdServicesAttributionTokenCollection|AdServices|adServicesAttribution/ },
  code_support: { label: "lien support", re: /support@vikstudios\.com|mailto:support|support@[a-z0-9-]+\.(com|app|io)/i },
  code_legal: { label: "CGU et confidentialité", re: /(terms|cgu|eula)[^\n]{0,120}(privacy|confidentialit)|(privacy|confidentialit)[^\n]{0,120}(terms|cgu|eula)/i },
  code_privacy_manifest: { label: "PrivacyInfo.xcprivacy", re: /$^/, file: /PrivacyInfo\.xcprivacy$/ },
  code_i18n: { label: "traductions", re: /$^/, file: /\.lproj\/|Localizable\.(strings|xcstrings)$|\/(locales|i18n|translations|l10n)\/|\.arb$/ },
};
const SOURCE = /\.(swift|m|mm|ts|tsx|js|jsx|dart|kt|java|json|plist|strings|xcstrings)$/;
const SKIP = /(^|\/)(node_modules|Pods|build|dist|\.next|\.expo|ios\/Pods|android\/build|vendor|\.git)\//;

async function gh<T>(path: string, raw = false): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, { cache: "no-store", headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } });
  if (!res.ok) throw new Error(`GitHub : réponse ${res.status} (${(await res.text()).slice(0, 120)})`);
  return (raw ? await res.text() : await res.json()) as T;
}
export const repoOf = (v: string | null | undefined) => (v ? /github\.com[/:]([^/]+\/[^/.#?]+)/.exec(v)?.[1] ?? (/^[\w.-]+\/[\w.-]+$/.test(v) ? v : null) : null);

const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Les dépôts que le token GitHub voit, les plus récents d'abord. */
export async function listRepos(): Promise<{ full_name: string; name: string; pushed_at: string }[]> {
  const repos: { full_name: string; name: string; pushed_at: string }[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await gh<{ full_name: string; name: string; pushed_at: string }[]>(`/user/repos?per_page=100&page=${page}&sort=pushed`).catch(() => []);
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos;
}
/** Sans dépôt renseigné, prend le dépôt qui porte exactement le nom de l'app (jamais un dépôt « -os » ou voisin). */
async function findRepo(app: { slug: string; name: string; bundle_id: string | null }): Promise<string | null> {
  const keys = new Set([norm(app.name.replace(/\(.*\)/, "")), norm(app.slug)].filter((k) => k.length >= 3));
  const hits = (await listRepos()).filter((r) => [...keys].some((k) => [k, `${k}app`, `${k}ios`, `app${k}`].includes(norm(r.name))));
  return hits.length === 1 ? hits[0].full_name : null;
}

async function scanCode(repo: string, checks: Record<string, Check>): Promise<Scan["code"]> {
  const tree = await gh<{ tree: { path: string; type: string; sha: string; size?: number }[] }>(`/repos/${repo}/git/trees/HEAD?recursive=1`);
  const paths = tree.tree.filter((f) => f.type === "blob" && !SKIP.test(`/${f.path}`));
  const found: Record<string, string> = {};
  for (const [key, c] of Object.entries(CODE)) {
    const hit = c.file && paths.find((f) => c.file!.test(`/${f.path}`));
    if (hit) found[key] = hit.path;
  }
  const files = paths.filter((f) => SOURCE.test(f.path) && (f.size ?? 0) < 300_000).slice(0, 500);
  for (let i = 0; i < files.length && Object.keys(found).length < Object.keys(CODE).length; i += 20) {
    const texts = await Promise.all(files.slice(i, i + 20).map((f) => gh<string>(`/repos/${repo}/git/blobs/${f.sha}`, true).catch(() => "")));
    texts.forEach((text, j) => {
      for (const [key, c] of Object.entries(CODE)) {
        if (found[key] || c.file) continue;
        const m = c.re.exec(text);
        if (m) found[key] = `${files[i + j].path}:${text.slice(0, m.index).split("\n").length}`;
      }
    });
  }
  for (const [key, c] of Object.entries(CODE)) checks[key] = found[key] ? { ok: true, detail: found[key] } : { ok: false, detail: `${c.label} introuvable dans ${repo}` };
  return { repo, fichiers: files.length };
}

type Data<A> = { data: { id: string; attributes: A; relationships?: Record<string, { data?: { id: string }[] }> }[] };
async function scanAsc(appId: string, account: string, checks: Record<string, Check>): Promise<Scan["asc"]> {
  const versions = await ascGet<Data<{ versionString: string; appStoreState: string; createdDate: string; platform: string }>>(`/apps/${appId}/appStoreVersions?limit=10&filter[platform]=IOS`, account);
  const list = versions.data.map((v) => ({ id: v.id, version: v.attributes.versionString, etat: v.attributes.appStoreState, date: v.attributes.createdDate })).sort((a, b) => b.date.localeCompare(a.date));
  const current = list[0];
  const infos = await ascGet<Data<{ appStoreState?: string; state?: string }>>(`/apps/${appId}/appInfos`, account);
  const info = infos.data[0];
  const infoLocs = info ? await ascGet<Data<{ locale: string; name: string | null; subtitle: string | null; privacyPolicyUrl: string | null }>>(`/appInfos/${info.id}/appInfoLocalizations?limit=50`, account) : { data: [] };
  const verLocs = current ? await ascGet<Data<{ locale: string; description: string | null; keywords: string | null; promotionalText: string | null; supportUrl: string | null }>>(`/appStoreVersions/${current.id}/appStoreVersionLocalizations?limit=50`, account) : { data: [] };
  const locales: AscLocale[] = [];
  for (const l of verLocs.data) {
    const sets = await ascGet<Data<{ screenshotDisplayType: string }>>(`/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots&limit[appScreenshots]=10`, account).catch(() => ({ data: [] }) as Data<{ screenshotDisplayType: string }>);
    const big = sets.data.filter((s) => /IPHONE_(69|67|65)/.test(s.attributes.screenshotDisplayType)).map((s) => s.relationships?.appScreenshots?.data?.length ?? 0);
    const i = infoLocs.data.find((x) => x.attributes.locale === l.attributes.locale)?.attributes;
    locales.push({ locale: l.attributes.locale, nom: i?.name ?? null, sous_titre: i?.subtitle ?? null, description: l.attributes.description?.length ?? 0, mots_cles: l.attributes.keywords?.length ?? 0, promo: l.attributes.promotionalText?.length ?? 0, captures: Math.max(0, ...big), support_url: l.attributes.supportUrl });
  }
  const privacy = infoLocs.data.map((x) => x.attributes.privacyPolicyUrl).find(Boolean) ?? null;
  const incomplete = locales.filter((l) => !l.nom || !l.sous_titre || l.description < 100 || l.mots_cles < 20);
  checks.asc_fiche = locales.length ? { ok: !incomplete.length, detail: incomplete.length ? `à compléter : ${incomplete.map((l) => l.locale).join(", ")}` : `${locales.length} langue${locales.length > 1 ? "s" : ""} complètes` } : { ok: false, detail: "aucune langue dans la version en cours" };
  const few = locales.filter((l) => l.captures < 3);
  checks.asc_captures = locales.length ? { ok: !few.length, detail: few.length ? `moins de 3 captures : ${few.map((l) => l.locale).join(", ")}` : "au moins 3 captures partout" } : { ok: false, detail: "aucune capture" };
  checks.asc_urls = { ok: Boolean(privacy) && locales.every((l) => l.support_url), detail: [privacy ? null : "URL de confidentialité manquante", locales.some((l) => !l.support_url) ? "URL de support manquante" : null].filter(Boolean).join(" · ") || "support et confidentialité renseignés" };
  const live = list.find((v) => v.etat === "READY_FOR_SALE" || v.etat === "READY_FOR_DISTRIBUTION");
  checks.asc_live = { ok: Boolean(live), detail: live ? `version ${live.version} en ligne` : "aucune version en ligne" };
  return { app_id: appId, version: current?.version ?? null, etat: current?.etat ?? null, versions: list.slice(0, 5).map(({ version, etat, date }) => ({ version, etat, date })), locales, privacy_url: privacy };
}

export async function scanApp(db: SupabaseClient, slug: string): Promise<Scan> {
  const [{ data: app }, { data: settings }] = await Promise.all([
    db.from("apps").select("slug, name, bundle_id, asc_app_id, repo_url").eq("slug", slug).single(),
    db.from("dev_app_settings").select("repo").eq("app_slug", slug).maybeSingle(),
  ]);
  if (!app) throw new Error("App inconnue.");
  const checks: Record<string, Check> = {};
  const scan: Scan = { checks };

  // Le code
  let repo = repoOf(settings?.repo ?? app.repo_url);
  if (!repo && githubReady()) {
    repo = await findRepo(app);
    if (repo) await db.from("dev_app_settings").upsert({ app_slug: slug, repo, updated_at: new Date().toISOString() }, { onConflict: "app_slug" });
  }
  if (!repo) for (const k of Object.keys(CODE)) checks[k] = { ok: null, detail: "dépôt GitHub non renseigné" };
  else if (!githubReady()) for (const k of Object.keys(CODE)) checks[k] = { ok: null, detail: "GitHub non branché (GITHUB_TOKEN)" };
  else scan.code = await scanCode(repo, checks).catch((e) => { for (const k of Object.keys(CODE)) checks[k] = { ok: null, detail: String(e instanceof Error ? e.message : e) }; return { repo, fichiers: 0, erreur: String(e) }; });

  // App Store Connect
  const ascKeys = ["asc_fiche", "asc_captures", "asc_urls", "asc_live"];
  if (!ascReady()) ascKeys.forEach((k) => (checks[k] = { ok: null, detail: "App Store Connect non branché" }));
  else {
    const all = await ascApps().catch(() => []);
    const hit = all.find((a) => a.id === app.asc_app_id) ?? (app.bundle_id ? all.find((a) => a.bundleId === app.bundle_id) : undefined) ?? all.find((a) => norm(a.name).startsWith(norm(app.name.replace(/\(.*\)/, ""))));
    if (hit && (!app.asc_app_id || !app.bundle_id)) await db.from("apps").update({ asc_app_id: app.asc_app_id ?? hit.id, bundle_id: app.bundle_id ?? hit.bundleId }).eq("slug", slug);
    if (!hit) ascKeys.forEach((k) => (checks[k] = { ok: null, detail: "app introuvable dans App Store Connect (bundle id ?)" }));
    else scan.asc = await scanAsc(hit.id, hit.account, checks).catch((e) => { ascKeys.forEach((k) => (checks[k] = { ok: null, detail: String(e instanceof Error ? e.message : e).slice(0, 160) })); return { app_id: hit.id, version: null, etat: null, versions: [], locales: [], privacy_url: null, erreur: String(e) }; });
  }

  // Le QG
  const key = `REVENUECAT_KEY_${slug.toUpperCase()}`;
  checks.qg_revenuecat = { ok: Boolean(process.env[key]), detail: process.env[key] ? `${key} présente` : `${key} absente de Vercel` };
  const [{ count: retours }, { count: apple }, { count: play }] = await Promise.all([
    db.from("feedback_items").select("id", { count: "exact", head: true }).eq("app_slug", slug).gte("recu_le", new Date(Date.now() - 60 * 864e5).toISOString()),
    db.from("promo_codes").select("id", { count: "exact", head: true }).eq("app_slug", slug).eq("store", "app_store").is("used_at", null),
    db.from("promo_codes").select("id", { count: "exact", head: true }).eq("app_slug", slug).eq("store", "play").is("used_at", null),
  ]);
  checks.qg_support = { ok: (retours ?? 0) > 0, detail: retours ? `${retours} mails ou avis lus sur 60 jours` : "aucun mail ni avis lu par l'agent sur 60 jours" };
  checks.qg_codes = { ok: (apple ?? 0) > 0 && (play ?? 0) > 0, detail: `App Store : ${apple ?? 0} · Google Play : ${play ?? 0}` };

  await db.from("dev_app_settings").upsert({ app_slug: slug, scan, scan_at: new Date().toISOString(), scan_error: null, updated_at: new Date().toISOString() }, { onConflict: "app_slug" });
  return scan;
}
