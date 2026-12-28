"use client";

import type { DevAppCheck, DevAppSettings, DevCheckItem, DevListing, Competitor, DevBrand, DevIcon, DevProject, DevRejection, DevChange, DevRelease, DevWeb } from "@/lib/dev/types";
import type { AppFaq, AppTodo, FeedbackItem, FeedbackTopic, MailDigestItem, MailPref, ReplyDraft, SyncStateRow } from "@/lib/agent/types";
import type { VendorRule } from "@/lib/postes";
import { TableStore } from "@/lib/store";
import type {
  AccessRow, AdsAccount, AdsAd, AdsCrea, AdsDaily, AdsAsset, AdsConcurrent, AdsFormat, GenCrea, GenHook, AdsPlan, AdsSetup, AdsTest, AdsVeille, AdsJob, AppRow, Asset, CommentRow, DocLog, DocRow, CountryVerdict, ExpenseFlag, MetaSpend, OsDaily, QontoBalance, QontoTx, RcCountryWeekly, RcDaily, SyncRun, Decision, Expense, ExpenseCheck, ExpenseRule, Item, Legal,
  ItemLink, LinkRow, MessageRow, MetricsSnapshot, PageRow, ProcessRow, Profile, ReadRow, Routine, RoutineCheck, TagColor, AdsImageCat, SiteMessage, AdsRadar, AdsRadarRun } from "@/lib/types";

// Une instance par table, partagée par toute l'app.
export const itemsStore = new TableStore<Item>("items", "id");
export const decisionsStore = new TableStore<Decision>("decisions", "id");
export const linksStore = new TableStore<LinkRow>("links", "id");
export const accessStore = new TableStore<AccessRow>("access", "id");
export const legalStore = new TableStore<Legal>("legal", "id");
export const checksStore = new TableStore<ExpenseCheck>("expense_checks", "anomaly_id");
export const metricsStore = new TableStore<MetricsSnapshot>("metrics_snapshots", "id");
export const processesStore = new TableStore<ProcessRow>("processes", "id");
export const routinesStore = new TableStore<Routine>("routines", "id");
export const routineChecksStore = new TableStore<RoutineCheck>("routine_checks", "id");
export const pagesStore = new TableStore<PageRow>("pages", "id");
export const commentsStore = new TableStore<CommentRow>("comments", "id");
export const expensesStore = new TableStore<Expense>("expenses", "id");
export const expenseRulesStore = new TableStore<ExpenseRule>("expense_rules", "id");
export const profilesStore = new TableStore<Profile>("profiles", "id");
export const messagesStore = new TableStore<MessageRow>("messages", "id");
// Les candidatures et messages déposés sur vikstudios.com.
export const siteMessagesStore = new TableStore<SiteMessage>("site_messages", "id");
export const itemLinksStore = new TableStore<ItemLink>("item_links", "id");
export const tagColorsStore = new TableStore<TagColor>("tag_colors", "name");
export const assetsStore = new TableStore<Asset>("assets", "id");
export const readsStore = new TableStore<ReadRow>("reads", "id");

// Données des vraies sources (écrites par le serveur, lues ici).
export const appsStore = new TableStore<AppRow>("apps", "slug");
export const syncRunsStore = new TableStore<SyncRun>("sync_runs", "id");
export const rcDailyStore = new TableStore<RcDaily>("rc_daily", "date", (r) => `${r.date}|${r.app}`);
export const rcCountryStore = new TableStore<RcCountryWeekly>("rc_country_weekly", "week", (r) => `${r.week}|${r.app}|${r.country}`);
export const verdictsStore = new TableStore<CountryVerdict>("country_verdicts", "code");
export const qontoTxStore = new TableStore<QontoTx>("qonto_transactions", "id");
export const qontoBalanceStore = new TableStore<QontoBalance>("qonto_balance_daily", "date");
export const vendorRulesStore = new TableStore<VendorRule & Record<string, unknown>>("vendor_rules", "id");
export const flagsStore = new TableStore<ExpenseFlag>("expense_flags", "id");
export const adsAccountsStore = new TableStore<AdsAccount>("ads_accounts", "app_slug");
export const adsAdsStore = new TableStore<AdsAd>("ads_ads", "id");
export const adsDailyStore = new TableStore<AdsDaily>("ads_daily", "date", (r) => `${r.date}|${r.ad_id}`);
export const adsCreasStore = new TableStore<AdsCrea>("ads_creas", "id");
export const adsTestsStore = new TableStore<AdsTest>("ads_tests", "id");
export const adsFormatsStore = new TableStore<AdsFormat>("ads_formats", "id");
export const adsPlansStore = new TableStore<AdsPlan>("ads_plans", "id");
export const genHooksStore = new TableStore<GenHook>("gen_hooks", "id");
export const genCreasStore = new TableStore<GenCrea>("gen_creas", "id");
export const adsImageCatsStore = new TableStore<AdsImageCat>("ads_image_cats", "id");
export const adsConcurrentsStore = new TableStore<AdsConcurrent>("ads_concurrents", "id");
export const adsSetupStore = new TableStore<AdsSetup>("ads_setup", "app_slug", (r) => `${r.app_slug}|${r.cle}`, "app_slug,cle");
export const adsJobsStore = new TableStore<AdsJob>("ads_jobs", "id");
export const adsAssetsStore = new TableStore<AdsAsset>("ads_assets", "id");
export const adsVeilleStore = new TableStore<AdsVeille>("ads_veille", "id");
export const adsRadarStore = new TableStore<AdsRadar>("ads_radar", "cle");
export const adsRadarRunsStore = new TableStore<AdsRadarRun>("ads_radar_runs", "id");
export const metaStore = new TableStore<MetaSpend>("meta_spend_daily", "date", (r) => `${r.date}|${r.campaign_id}`);
export const osStore = new TableStore<OsDaily>("os_daily", "date", (r) => `${r.date}|${r.app}`);

export const documentsStore = new TableStore<DocRow>("documents", "id");
export const documentLogStore = new TableStore<DocLog>("document_log", "id");

// L'agent « Support & avis » et le récap de la boîte de Max.
export const feedbackStore = new TableStore<FeedbackItem>("feedback_items", "id");
export const topicsStore = new TableStore<FeedbackTopic>("feedback_topics", "id");
export const appTodosStore = new TableStore<AppTodo>("app_todos", "id");
export const draftsStore = new TableStore<ReplyDraft>("reply_drafts", "id");
export const mailDigestStore = new TableStore<MailDigestItem>("mail_digest_items", "id");
export const mailPrefsStore = new TableStore<MailPref>("mail_prefs", "id");
export const faqStore = new TableStore<AppFaq>("app_faq", "id");
export const syncStateStore = new TableStore<SyncStateRow>("sync_state", "source");

// Productivité : les créneaux de 30 minutes de chacun, et leurs catégories.
export type TimeSlot = { who: "max" | "adrien"; date: string; slot: string; plan: string | null; done: string | null; category: string | null; updated_at?: string };
export type TimeCategory = { name: string; color: string; sort_order: number };
export const timeSlotsStore = new TableStore<TimeSlot>("time_slots", "who,date,slot" as never, (r) => `${r.who}|${r.date}|${r.slot}`);
export const timeCategoriesStore = new TableStore<TimeCategory>("time_categories", "name");

// Développement des apps
export const devItemsStore = new TableStore<DevCheckItem>("dev_check_items", "id");
export const devChecksStore = new TableStore<DevAppCheck>("dev_app_checks", "id");
export const devSettingsStore = new TableStore<DevAppSettings>("dev_app_settings", "app_slug");
export const devListingsStore = new TableStore<DevListing>("dev_listings", "id");
export const devRejectionsStore = new TableStore<DevRejection>("dev_rejections", "id");
export const devBrandStore = new TableStore<DevBrand>("dev_brand", "app_slug");
export const devIconsStore = new TableStore<DevIcon>("dev_icons", "id");
export const devProjectsStore = new TableStore<DevProject>("dev_projects", "app_slug");
export const competitorsStore = new TableStore<Competitor>("competitors", "id");
export const devChangesStore = new TableStore<DevChange>("dev_changes", "id");
export const devReleasesStore = new TableStore<DevRelease>("dev_releases", "id");
export const devWebStore = new TableStore<DevWeb>("dev_web", "app_slug");
