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

/** Le nom de l'app sur vikstudios.com quand il diffère de celui du QG. */
export const SITE_SLUG: Record<string, string> = { unswap: "unswipe", nutria: "calyra" };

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
  code_delete: { label: "suppression du compte", re: /deleteAccount|delete_account|deleteUser|delete account|supprimer (mon|le) compte|Supprimer le compte|Delete Account/i },
  code_i18n: { label: "traductions", re: /$^/, file: /\.lproj\/|Localizable\.(strings|xcstrings)$|\/(locales|i18n|translations|l10n)\/|\.arb$/ },
};
/** Signaux lus dans le code pour les règles conditionnelles (connexion Apple, ATT). */
const SIGNALS: Record<string, RegExp> = {
  social: /GoogleSignIn|GIDSignIn|signInWithGoogle|@react-native-google-signin|google_sign_in|FBSDKLoginKit|LoginManager\(\)|flutter_facebook_auth/,
  siwa: /ASAuthorizationAppleIDProvider|expo-apple-authentication|SignInWithAppleButton|sign_in_with_apple|AppleAuthentication/,
  login: /signIn|sign_in|createUser|signUp|auth\.|Auth\.auth\(\)|supabase\.auth|firebase\/auth|FirebaseAuth/,
  att: /requestTrackingAuthorization|expo-tracking-transparency|AppTrackingTransparency|requestTrackingPermissions/,
  tracking: /FBSDKCoreKit|react-native-fbsdk|AppsFlyerLib|react-native-appsflyer|AdjustSdk|react-native-adjust|TikTokBusinessSDK|Branch\.getInstance|GoogleMobileAds|react-native-google-mobile-ads/,
};
const SOURCE = /\.(swift|m|mm|ts|tsx|js|jsx|dart|kt|java|json|plist|strings|xcstrings)$/;
const SKIP = /(^|\/)(node_modules|Pods|build|dist|\.next|\.expo|ios\/Pods|android\/build|vendor|\.git)\//;

export async function gh<T>(path: string, raw = false): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, { cache: "no-store", headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } });
  const repo = /^\/repos\/([^/]+\/[^/]+)/.exec(path)?.[1];
  if (repo && res.status === 404) throw new Error(`Le QG n'a pas accès au dépôt ${repo} : il est privé et le compte GitHub du QG n'y est pas invité, ou il a été renommé. Ajoute-le comme collaborateur sur GitHub, ou change le dépôt dans Réglages.`);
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
async function scanCode(repo: string, checks: Record<string, Check>): Promise<Scan["code"]> {
  const tree = await gh<{ tree: { path: string; type: string; sha: string; size?: number }[] }>(`/repos/${repo}/git/trees/HEAD?recursive=1`);
  const paths = tree.tree.filter((f) => f.type === "blob" && !SKIP.test(`/${f.path}`));
  const found: Record<string, string> = {};
  for (const [key, c] of Object.entries(CODE)) {
    const hit = c.file && paths.find((f) => c.file!.test(`/${f.path}`));
    if (hit) found[key] = hit.path;
  }
  const files = paths.filter((f) => SOURCE.test(f.path) && (f.size ?? 0) < 300_000).slice(0, 500);
  const signals: Record<string, string> = {};
  const total = Object.keys(CODE).length + Object.keys(SIGNALS).length;
  for (let i = 0; i < files.length && Object.keys(found).length + Object.keys(signals).length < total; i += 20) {
    const texts = await Promise.all(files.slice(i, i + 20).map((f) => gh<string>(`/repos/${repo}/git/blobs/${f.sha}`, true).catch(() => "")));
    texts.forEach((text, j) => {
      for (const [key, re] of Object.entries(SIGNALS)) if (!signals[key] && re.test(text)) signals[key] = files[i + j].path;
      for (const [key, c] of Object.entries(CODE)) {
        if (found[key] || c.file) continue;
        const m = c.re.exec(text);
        if (m) found[key] = `${files[i + j].path}:${text.slice(0, m.index).split("\n").length}`;
      }
    });
  }
  for (const [key, c] of Object.entries(CODE)) checks[key] = found[key] ? { ok: true, detail: found[key] } : { ok: false, detail: `${c.label} introuvable dans ${repo}` };
  if (!signals.login && !found.code_delete) checks.code_delete = { ok: null, detail: "pas de création de compte trouvée : sans doute pas concerné" };
  checks.code_siwa = !signals.social ? { ok: true, detail: "pas de connexion Google ou Facebook : pas obligatoire" } : signals.siwa ? { ok: true, detail: signals.siwa } : { ok: false, detail: `connexion Google/Facebook dans ${signals.social}, mais pas de connexion Apple` };
  checks.code_att = signals.tracking && !signals.att ? { ok: false, detail: `SDK de suivi dans ${signals.tracking}, sans demande ATT` } : signals.att && !signals.tracking ? { ok: null, detail: `demande ATT dans ${signals.att} : vérifie qu'il y a bien du suivi publicitaire` } : { ok: true, detail: signals.att ? `ATT dans ${signals.att}` : "pas de SDK de suivi publicitaire" };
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
  if (current) {
    const detail = await ascGet<{ data: { attributes: { contactEmail: string | null; notes: string | null; demoAccountRequired: boolean | null; demoAccountName: string | null } } | null }>(`/appStoreVersions/${current.id}/appStoreReviewDetail`, account).catch(() => ({ data: null }));
    const a = detail.data?.attributes;
    checks.asc_review = !a ? { ok: false, detail: "aucune info pour la review" } : { ok: Boolean(a.contactEmail && a.notes && (!a.demoAccountRequired || a.demoAccountName)), detail: [a.contactEmail ? null : "contact manquant", a.notes ? null : "notes pour la review vides", a.demoAccountRequired && !a.demoAccountName ? "compte de démo manquant" : null].filter(Boolean).join(" · ") || "contact, notes et démo renseignés" };
  }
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
  const repo = repoOf(settings?.repo ?? app.repo_url);
  const codeKeys = [...Object.keys(CODE), "code_siwa", "code_att"];
  if (!repo) for (const k of codeKeys) checks[k] = { ok: null, detail: "dépôt GitHub non renseigné" };
  else if (!githubReady()) for (const k of codeKeys) checks[k] = { ok: null, detail: "GitHub non branché (GITHUB_TOKEN)" };
  else scan.code = await scanCode(repo, checks).catch((e) => { for (const k of codeKeys) checks[k] = { ok: null, detail: String(e instanceof Error ? e.message : e) }; return { repo, fichiers: 0, erreur: String(e) }; });

  // App Store Connect
  const ascKeys = ["asc_fiche", "asc_captures", "asc_urls", "asc_live", "asc_review"];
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

  // Les pages sur vikstudios.com
  const site = SITE_SLUG[slug] ?? slug;
  const pages = await Promise.all(["", "/terms", "/support"].map((p) => fetch(`https://vikstudios.com/${site}${p}`, { method: "HEAD", cache: "no-store", redirect: "follow" }).then((r) => r.ok).catch(() => false)));
  checks.site_pages = { ok: pages.every(Boolean), detail: pages.every(Boolean) ? `vikstudios.com/${site} · /terms · /support` : `manquant : ${["confidentialité", "CGU", "support"].filter((_, i) => !pages[i]).join(", ")} (vikstudios.com/${site})` };

  await db.from("dev_app_settings").upsert({ app_slug: slug, scan, scan_at: new Date().toISOString(), scan_error: null, updated_at: new Date().toISOString() }, { onConflict: "app_slug" });
  return scan;
}
