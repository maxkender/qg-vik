import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HISTORY_START, daysAgo, getJson, isoDay, upsertChunks } from "@/lib/sync/admin";

/**
 * Meta Ads, LECTURE SEULE (GET, droit ads_read). Rien n'est jamais créé, modifié ni payé chez Meta.
 * Variable Vercel : META_ACCESS_TOKEN (jeton d'un utilisateur système du Business « Vik studios »).
 * Les comptes viennent de la table ads_accounts (une ligne par app), plus META_AD_ACCOUNT_ID s'il est défini.
 * - meta_spend_daily : la dépense par campagne et par jour (onglet Dépenses) ;
 * - ads_ads et ads_daily : chaque pub et ses chiffres par jour (écran Pubs).
 */
const GRAPH = "https://graph.facebook.com/v21.0";
const tok = () => (process.env.META_ACCESS_TOKEN ?? "").trim();
export const metaReady = () => Boolean(tok());

type Action = { action_type: string; value: string };
type Insight = {
  date_start: string; ad_id: string; ad_name: string; adset_id: string; adset_name: string; campaign_id: string; campaign_name: string;
  spend: string; impressions?: string; clicks?: string; account_currency?: string; actions?: Action[]; action_values?: Action[];
};
type Ad = { id: string; name: string; effective_status?: string; adset?: { id: string; name: string }; campaign?: { id: string; name: string }; creative?: { id: string; thumbnail_url?: string; image_url?: string; title?: string; body?: string } };

// Meta donne la même action sous plusieurs noms (app, « omni », pixel) : on prend le plus grand, jamais la somme.
const INSTALL = ["mobile_app_install", "omni_app_install", "app_install"];
const PURCHASE = ["app_custom_event.fb_mobile_purchase", "omni_purchase", "purchase", "onsite_web_app_purchase"];
const pick = (list: Action[] | undefined, types: string[] | ((t: string) => boolean)) =>
  Math.max(0, ...(list ?? []).filter((a) => (typeof types === "function" ? types(a.action_type) : types.includes(a.action_type))).map((a) => Number(a.value) || 0));
const trial = (t: string) => /start_trial/.test(t);

async function pages<T>(url: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = url;
  for (let i = 0; next && i < 100; i++) {
    const data: { data: T[]; paging?: { next?: string } } = await getJson(next, { Authorization: `Bearer ${tok()}` }, "Meta Ads");
    out.push(...(data.data ?? []));
    next = data.paging?.next ?? null;
  }
  return out;
}

export async function syncMeta(db: SupabaseClient): Promise<number> {
  if (!metaReady()) throw new Error("META_ACCESS_TOKEN manquante");
  const [{ data: apps }, { data: accounts }, { count }] = await Promise.all([
    db.from("apps").select("key:slug, name"),
    db.from("ads_accounts").select("app_slug, account_id, actif"),
    db.from("ads_daily").select("date", { count: "exact", head: true }),
  ]);
  const since = count ? daysAgo(10) : HISTORY_START;
  const until = isoDay(new Date());
  const appOf = (name: string) => (apps ?? []).find((a) => name.toLowerCase().includes(a.key) || name.toLowerCase().includes(a.name.toLowerCase()))?.key ?? null;
  const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);

  // Les comptes : ceux des apps (actifs) et ceux de la variable, sans doublon.
  const list = new Map<string, string | null>();
  for (const a of accounts ?? []) if (a.actif) list.set(act(a.account_id), a.app_slug);
  for (const raw of (process.env.META_AD_ACCOUNT_ID ?? "").split(",").map((s) => s.trim()).filter(Boolean)) if (!list.has(act(raw))) list.set(act(raw), null);

  const spend: Record<string, unknown>[] = [];
  const daily: Record<string, unknown>[] = [];
  const ads: Record<string, unknown>[] = [];
  const now = new Date().toISOString();
  // Un compte sans accès ne bloque pas les autres : on note l'erreur et on continue.
  const failed: string[] = [];
  const raw = (account: string) => account.replace(/^act_/, "");
  for (const [account, app] of list) {
   try {
    const insights = await pages<Insight>(`${GRAPH}/${account}/insights?${new URLSearchParams({
      level: "ad", time_increment: "1", limit: "250",
      fields: "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,clicks,account_currency,actions,action_values",
      time_range: JSON.stringify({ since, until }),
    })}`);
    const byCampaign = new Map<string, Record<string, unknown> & { spend: number; impressions: number; clicks: number }>();
    for (const r of insights) {
      const slug = app ?? appOf(r.campaign_name ?? "");
      const k = `${r.date_start}|${r.campaign_id}`;
      const c = byCampaign.get(k) ?? { date: r.date_start, campaign_id: r.campaign_id, account_id: account, campaign_name: r.campaign_name, app: slug, spend: 0, currency: r.account_currency ?? null, impressions: 0, clicks: 0, updated_at: now };
      c.spend += Number(r.spend ?? 0);
      c.impressions += Number(r.impressions ?? 0);
      c.clicks += Number(r.clicks ?? 0);
      byCampaign.set(k, c);
      if (!slug) continue;
      daily.push({
        date: r.date_start, ad_id: r.ad_id, app_slug: slug, spend: Number(r.spend ?? 0), impressions: Number(r.impressions ?? 0), clicks: Number(r.clicks ?? 0),
        installs: pick(r.actions, INSTALL), essais: pick(r.actions, trial), achats: pick(r.actions, PURCHASE), revenus: pick(r.action_values, PURCHASE), updated_at: now,
      });
    }
    spend.push(...byCampaign.values());
    if (!app) continue;
    // Les pubs elles-mêmes : nom, statut, campagne, miniature de la créa.
    const list = await pages<Ad>(`${GRAPH}/${account}/ads?${new URLSearchParams({ limit: "50", fields: "id,name,effective_status,adset{id,name},campaign{id,name},creative{id,thumbnail_url,image_url,title,body}" })}`);
    for (const a of list) {
      ads.push({
        id: a.id, app_slug: app, account_id: account, nom: a.name, campagne_id: a.campaign?.id ?? null, campagne: a.campaign?.name ?? null, adset_id: a.adset?.id ?? null, adset: a.adset?.name ?? null,
        statut: a.effective_status ?? null, creative_id: a.creative?.id ?? null, miniature: a.creative?.image_url ?? a.creative?.thumbnail_url ?? null, titre: a.creative?.title ?? null, texte: a.creative?.body ?? null, updated_at: now,
      });
    }
    await db.from("ads_accounts").update({ acces_erreur: null }).eq("account_id", raw(account));
   } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const name = (apps ?? []).find((x) => x.key === app)?.name ?? account;
    // Un accès pas encore donné chez Meta n'est pas une panne : on le note sur le compte, sans faire échouer la synchro.
    if (/ads_management|ads_read|#200|permission/i.test(msg)) await db.from("ads_accounts").update({ acces_erreur: "Accès Meta à donner : dans le Business Manager propriétaire du compte pub, attribuer ce compte à l'utilisateur système du QG avec « Voir les performances »." }).eq("account_id", raw(account));
    else failed.push(/temporarily|"code":2,/i.test(msg) ? `${name} : Meta est momentanément indisponible, la prochaine synchro réessaiera` : `${name} : ${msg.slice(0, 140)}`);
   }
  }
  await upsertChunks(db, "meta_spend_daily", spend, "date,campaign_id");
  await upsertChunks(db, "ads_ads", ads, "id");
  await upsertChunks(db, "ads_daily", daily, "date,ad_id");
  if (failed.length) throw new Error(failed.join(" · "));
  return spend.length + daily.length + ads.length;
}
