"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ImageOff, Languages, Plus, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { Assets } from "@/components/pubs/assets";
import { Createurs } from "@/components/pubs/createurs";
import { Campaigns } from "@/components/pubs/campaigns";
import { Coach } from "@/components/pubs/coach";
import { Formats } from "@/components/pubs/formats";
import { CreasGardees, Generator } from "@/components/pubs/generator";
import { Photos } from "@/components/pubs/photos";
import { Radar } from "@/components/pubs/radar";
import { Library } from "@/components/pubs/library";
import { Pilotage } from "@/components/pubs/pilotage";
import { AppLogo } from "@/components/apps/shared";
import { Bars, Panel } from "@/components/dashboard/charts";
import { btn, field, since } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { adsAccountsStore, adsAdsStore, adsCreasStore, adsDailyStore, adsTestsStore, appsStore, rcDailyStore, syncRunsStore } from "@/lib/data";
import { eur, int, shortDate } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsCrea, AdsDaily, AdsPlan, AdsTest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const BUCKET = "creas";
const LANGUES: Record<string, string> = { en: "Anglais", fr: "Français", es: "Espagnol", de: "Allemand", it: "Italien", pt: "Portugais", nl: "Néerlandais", pl: "Polonais", tr: "Turc", ja: "Japonais", ko: "Coréen" };
const chip = (on: boolean) => cn("h-7 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const PERIODS = [7, 14, 30, 90] as const;
const TABS = [["pilotage", "Pilotage"], ["campagnes", "Campagnes"], ["resultats", "Résultats"], ["creas", "Créas"], ["bibliotheque", "Bibliothèque"], ["radar", "Radar"], ["generateur", "Générateur"], ["formats", "Formats"], ["photos", "Photos"], ["assets", "Assets"], ["createurs", "Créateurs"], ["tests", "Tests"]] as const;
type Tab = (typeof TABS)[number][0];

type Sum = { spend: number; impressions: number; clicks: number; installs: number; essais: number; achats: number; revenus: number };
const zero = (): Sum => ({ spend: 0, impressions: 0, clicks: 0, installs: 0, essais: 0, achats: 0, revenus: 0 });
const add = (s: Sum, r: AdsDaily) => {
  s.spend += Number(r.spend); s.impressions += r.impressions; s.clicks += r.clicks; s.installs += r.installs; s.essais += r.essais; s.achats += r.achats; s.revenus += Number(r.revenus);
  return s;
};
const per = (a: number, b: number) => (b > 0 ? a / b : null);
const roasTxt = (v: number | null) => (v === null ? "–" : `×${v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** Le verdict d'une pub, d'après son ROAS et la cible de l'app. Sous 20 € dépensés, c'est trop tôt pour juger. */
function verdict(s: Sum, cible: number): [string, string] {
  if (s.spend < 20) return ["Trop tôt", "bg-muted text-muted-foreground"];
  const r = s.revenus / s.spend;
  if (r >= cible * 1.3) return ["Doubler", "bg-good-soft text-good"];
  if (r >= cible) return ["Garder", "bg-info-soft text-info"];
  if (r >= cible * 0.6) return ["À surveiller", "bg-warn-soft text-warn"];
  return ["Couper", "bg-bad-soft text-bad"];
}
const STATUT: Record<string, string> = { ACTIVE: "Active", PAUSED: "En pause", CAMPAIGN_PAUSED: "Campagne en pause", ADSET_PAUSED: "Ensemble en pause", DISAPPROVED: "Refusée", PENDING_REVIEW: "En vérification", WITH_ISSUES: "Problème", ARCHIVED: "Archivée", DELETED: "Supprimée" };

export function PubsView() {
  const router = useRouter();
  const params = useSearchParams();
  const apps = useRows(appsStore);
  const nameOf = (slug: string) => apps.find((x) => x.slug === slug)?.name ?? slug;
  const accounts = useRows(adsAccountsStore).filter((a) => a.actif).sort((a, b) => nameOf(a.app_slug).localeCompare(nameOf(b.app_slug)));
  const slug = params.get("app") ?? accounts[0]?.app_slug ?? "";
  const tab = (params.get("onglet") as Tab) ?? "pilotage";
  const go = (patch: Record<string, string>) => {
    const q = new URLSearchParams(params.toString());
    Object.entries(patch).forEach(([k, v]) => q.set(k, v));
    router.replace(`/pubs?${q}`, { scroll: false });
  };
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [syncing, setSyncing] = useState(false);
  const [coach, setCoach] = useState<{ seed: { text: string; key: string } | null; plan: AdsPlan | null } | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const runs = useRows(syncRunsStore).filter((r) => r.source === "meta").sort((a, b) => b.started_at.localeCompare(a.started_at));
  const last = runs[0];
  useEffect(() => {
    let alive = true;
    void fetch("/api/sync").then((r) => r.json()).then((s: { meta?: boolean }) => alive && setReady(Boolean(s.meta))).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  async function sync() {
    setSyncing(true);
    const res = (await fetch("/api/sync?source=meta", { method: "POST" }).then((r) => r.json()).catch(() => ({ ok: false, error: "réseau" }))) as { ok: boolean; rows?: number; error?: string | null };
    setSyncing(false);
    if (!res.ok) return void toast.error(`Meta : ${res.error ?? "échec"}`);
    void Promise.all([adsDailyStore.load(), adsAdsStore.load(), syncRunsStore.load()]);
    toast("Chiffres Meta à jour");
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader title="Pubs">
        <div className="flex gap-1 rounded-lg border border-line p-0.5">
          {accounts.map((a) => {
            const app = apps.find((x) => x.slug === a.app_slug);
            return (
              <button key={a.app_slug} type="button" aria-pressed={slug === a.app_slug} onClick={() => go({ app: a.app_slug })} className={cn("inline-flex h-[28px] items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] font-medium transition-colors duration-100", slug === a.app_slug ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                {app && <AppLogo app={app} size={16} />}{app?.name ?? a.app_slug}
              </button>
            );
          })}
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value) as (typeof PERIODS)[number])} aria-label="Période" className={cn(field, "h-9")}>
          {PERIODS.map((d) => <option key={d} value={d}>{d} derniers jours</option>)}
        </select>
        <span className="hidden text-[12px] text-muted-foreground sm:inline">{last ? `Synchro ${since(last.finished_at ?? last.started_at)}` : ""}</span>
        <button type="button" onClick={() => setCoach({ seed: null, plan: null })} className={btn}><Sparkles className="size-3.5 text-now" aria-hidden /> Coach</button>
        <button type="button" onClick={() => void sync()} disabled={syncing || ready === false} className={btn}><RefreshCw className={cn("size-3.5", syncing && "animate-spin")} aria-hidden /> Actualiser</button>
      </ViewHeader>
      <nav className="mb-3 flex gap-1 overflow-x-auto px-4 md:px-6" aria-label="Onglets">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => go({ onglet: k })} className={cn("h-8 rounded-lg px-3 text-[13px] font-medium transition-colors duration-100", tab === k ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>{label}</button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-col gap-3 px-4 pb-24 md:px-6">
        {ready === false && (tab === "resultats" || tab === "pilotage") && <Connect />}
        {last && !last.ok && last.error && <p className="rounded-xl border border-dashed border-line-strong px-4 py-2.5 text-[12.5px] text-bad">Dernière synchro Meta : {last.error}</p>}
        {accounts.find((a) => a.app_slug === slug)?.acces_erreur && <p className="text-[12.5px] text-muted-foreground">{accounts.find((a) => a.app_slug === slug)?.acces_erreur}</p>}
        {tab === "pilotage" && <Pilotage days={days} onOpen={(s) => go({ app: s, onglet: "resultats" })} />}
        {slug && tab === "campagnes" && <Campaigns slug={slug} onCoach={(text, plan) => setCoach({ seed: { text, key: newId() }, plan })} />}
        {tab === "formats" && <Formats />}
        {slug && tab === "generateur" && <Generator slug={slug} />}
        {tab === "photos" && <Photos />}
        {slug && tab === "resultats" && <Results slug={slug} days={days} />}
        {slug && tab === "creas" && <Creas slug={slug} days={days} />}
        {slug && tab === "tests" && <Tests slug={slug} />}
        {tab === "bibliotheque" && <Library slug={slug} />}
        {slug && tab === "radar" && <Radar slug={slug} onBiblio={() => go({ onglet: "bibliotheque" })} />}
        {slug && tab === "assets" && <Assets slug={slug} />}
        {slug && tab === "createurs" && <Createurs slug={slug} />}
      </div>
      <Coach open={coach !== null} onClose={() => setCoach(null)} app={slug} plan={coach?.plan ?? undefined} seed={coach?.seed ?? null} />
    </div>
  );
}

function Connect() {
  return (
    <Panel title="Brancher Meta">
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px]">
        <li>business.facebook.com → Paramètres → <b>Utilisateurs système</b> → Ajouter « QG » (rôle Employé).</li>
        <li>Sur cet utilisateur : <b>Assigner des éléments</b> → Comptes publicitaires → Bovary et Artura → « Voir les performances ».</li>
        <li><b>Générer un jeton</b> → ton app → coche <code className="num">ads_read</code> uniquement → expiration « Jamais ».</li>
        <li>Vercel → qg-vik → Settings → Environment Variables → <code className="num">META_ACCESS_TOKEN</code> = le jeton → redéploie.</li>
      </ol>
    </Panel>
  );
}

// ------------------------------------------------------------------ résultats
function useWindow(slug: string, days: number) {
  const rows = useRows(adsDailyStore);
  return useMemo(() => {
    const end = new Date();
    const start = new Date(end.getTime() - (days - 1) * 864e5).toISOString().slice(0, 10);
    const prev = new Date(end.getTime() - (2 * days - 1) * 864e5).toISOString().slice(0, 10);
    const mine = rows.filter((r) => r.app_slug === slug);
    return { start, now: mine.filter((r) => r.date >= start), before: mine.filter((r) => r.date >= prev && r.date < start) };
  }, [rows, slug, days]);
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: string }) {
  return (
    <div className="glass flex min-w-0 flex-col gap-1 rounded-2xl p-4">
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
      <p className={cn("font-heading text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums", tone)}>{value}</p>
      {sub && <div className="text-[11.5px] text-faint">{sub}</div>}
    </div>
  );
}

function Results({ slug, days }: { slug: string; days: number }) {
  const account = useRows(adsAccountsStore).find((a) => a.app_slug === slug);
  const ads = useRows(adsAdsStore).filter((a) => a.app_slug === slug);
  const rc = useRows(rcDailyStore).filter((r) => r.app === slug);
  const { start, now, before } = useWindow(slug, days);
  const cible = Number(account?.roas_cible ?? 1.3);
  const tot = now.reduce(add, zero());
  const prev = before.reduce(add, zero());
  const roas = per(tot.revenus, tot.spend);
  const rcRevenue = rc.filter((r) => r.date >= start).reduce((a, r) => a + Number(r.revenue ?? 0), 0);
  const chart = useMemo(() => {
    const map = new Map<string, { jour: string; Dépensé: number; Revenus: number }>();
    for (let i = 0; i < days; i++) {
      const d = new Date(new Date(`${start}T12:00:00Z`).getTime() + i * 864e5).toISOString().slice(0, 10);
      map.set(d, { jour: shortDate(d), Dépensé: 0, Revenus: 0 });
    }
    for (const r of now) {
      const m = map.get(r.date);
      if (m) { m.Dépensé += Number(r.spend); m.Revenus += Number(r.revenus); }
    }
    return [...map.values()];
  }, [now, days, start]);
  const rows = useMemo(() => {
    const by = new Map<string, Sum>();
    for (const r of now) by.set(r.ad_id, add(by.get(r.ad_id) ?? zero(), r));
    return [...by.entries()].map(([id, s]) => ({ id, s, ad: ads.find((a) => a.id === id) })).sort((a, b) => b.s.spend - a.s.spend);
  }, [now, ads]);
  const campagnes = useMemo(() => {
    const by = new Map<string, { nom: string; s: Sum; pubs: number; actives: number }>();
    for (const { s, ad } of rows) {
      const k = ad?.campagne_id ?? "?";
      const c = by.get(k) ?? { nom: ad?.campagne ?? "Sans campagne", s: zero(), pubs: 0, actives: 0 };
      c.s = add(c.s, s as unknown as AdsDaily);
      c.pubs += 1;
      if (ad?.statut === "ACTIVE") c.actives += 1;
      by.set(k, c);
    }
    return [...by.values()].sort((a, b) => b.s.spend - a.s.spend);
  }, [rows]);
  const delta = (a: number, b: number) => (b > 0 ? `${a >= b ? "+" : "−"}${Math.abs(Math.round(((a - b) / b) * 100))} % vs ${days} j avant` : undefined);

  if (!now.length && !ads.length) {
    return <p className="px-1 text-[13px] text-muted-foreground">Aucune pub sur ce compte.</p>;
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Dépensé" value={eur(tot.spend)} sub={delta(tot.spend, prev.spend)} />
        <Kpi label="Revenus des pubs" value={eur(tot.revenus)} sub={`RevenueCat, toutes sources : ${eur(rcRevenue)}`} />
        <Kpi label="ROAS" value={roasTxt(roas)} tone={roas === null ? undefined : roas >= cible ? "text-good" : "text-bad"} sub={<>cible <RoasTarget slug={slug} value={cible} /></>} />
        <Kpi label="Coût par install" value={tot.installs ? eur(tot.spend / tot.installs, 2) : "–"} sub={`${int(tot.installs)} installs`} />
        <Kpi label="Coût par achat" value={tot.achats ? eur(tot.spend / tot.achats, 2) : "–"} sub={`${int(tot.achats)} achats · ${int(tot.essais)} essais`} />
      </div>
      <Panel title="Dépensé et revenus par jour">
        <Bars data={chart} x="jour" series={[{ key: "Dépensé", label: "Dépensé", color: "var(--viz-other)" }, { key: "Revenus", label: "Revenus", color: "var(--viz-3)" }]} format={(v) => eur(v)} label="Dépensé et revenus des pubs par jour" />
      </Panel>
      {campagnes.length > 0 && (
        <Panel title={<>Campagnes <span className="num ml-1 font-normal text-muted-foreground">{campagnes.length}</span></>}>
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[720px] text-[12.5px]">
              <thead className="text-left text-[11.5px] text-muted-foreground">
                <tr className="border-b border-line">
                  <th className="py-2 pl-1 font-medium">Campagne</th><th className="text-right font-medium">Pubs</th><th className="text-right font-medium">Dépensé</th><th className="text-right font-medium">Installs</th><th className="text-right font-medium">Essais</th><th className="text-right font-medium">Revenus</th><th className="text-right font-medium">ROAS</th><th className="pr-1 text-right font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {campagnes.map((c, i) => {
                  const [v, tone] = verdict(c.s, cible);
                  const r = per(c.s.revenus, c.s.spend);
                  return (
                    <tr key={i} className="hover:bg-accent/40">
                      <td className="max-w-[280px] truncate py-2 pl-1 font-medium">{c.nom}</td>
                      <td className="num text-right">{c.actives}/{c.pubs}</td>
                      <td className="num text-right">{eur(c.s.spend)}</td>
                      <td className="num text-right">{int(c.s.installs)}</td>
                      <td className="num text-right">{int(c.s.essais)}</td>
                      <td className="num text-right">{eur(c.s.revenus)}</td>
                      <td className={cn("num text-right", r !== null && (r >= cible ? "text-good" : "text-bad"))}>{roasTxt(r)}</td>
                      <td className="pr-1 text-right"><span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium", tone)}>{v}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <Panel title={<>Pubs <span className="num ml-1 font-normal text-muted-foreground">{rows.length}</span></>}>
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[860px] text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted-foreground">
              <tr className="border-b border-line">
                <th className="py-2 pl-1 font-medium">Pub</th><th className="font-medium">Statut</th>
                <th className="text-right font-medium">Dépensé</th><th className="text-right font-medium">Installs</th><th className="text-right font-medium">Coût / install</th>
                <th className="text-right font-medium">Achats</th><th className="text-right font-medium">Coût / achat</th><th className="text-right font-medium">Revenus</th><th className="text-right font-medium">ROAS</th><th className="pr-1 text-right font-medium">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(({ id, s, ad }) => {
                const [v, tone] = verdict(s, cible);
                return (
                  <tr key={id} className="hover:bg-accent/40">
                    <td className="py-2 pl-1">
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {ad?.miniature ? <img src={ad.miniature} alt="" className="size-9 shrink-0 rounded-md object-cover" /> : <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-faint"><ImageOff className="size-3.5" aria-hidden /></span>}
                        <div className="min-w-0"><p className="max-w-[260px] truncate font-medium">{ad?.nom ?? id}</p><p className="max-w-[260px] truncate text-[11.5px] text-muted-foreground">{ad?.campagne}</p></div>
                      </div>
                    </td>
                    <td className="text-muted-foreground">{STATUT[ad?.statut ?? ""] ?? ad?.statut ?? "–"}</td>
                    <td className="num text-right">{eur(s.spend)}</td>
                    <td className="num text-right">{int(s.installs)}</td>
                    <td className="num text-right">{s.installs ? eur(s.spend / s.installs, 2) : "–"}</td>
                    <td className="num text-right">{int(s.achats)}</td>
                    <td className="num text-right">{s.achats ? eur(s.spend / s.achats, 2) : "–"}</td>
                    <td className="num text-right">{eur(s.revenus)}</td>
                    <td className="num text-right font-semibold">{roasTxt(per(s.revenus, s.spend))}</td>
                    <td className="pr-1 text-right"><span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", tone)}>{v}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function RoasTarget({ slug, value }: { slug: string; value: number }) {
  return (
    <input key={value} type="number" step="0.1" min="0.5" defaultValue={value} aria-label="ROAS cible" onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== value) void adsAccountsStore.update(slug, { roas_cible: v, updated_at: new Date().toISOString() }); }}
      className="num w-12 rounded border border-transparent bg-transparent px-0.5 hover:border-line focus:border-line-strong focus:outline-none" />
  );
}

// ---------------------------------------------------------------------- créas
const CREA_STATUT: Record<AdsCrea["statut"], [string, string]> = { idee: ["Idée", "bg-muted"], prete: ["Prête", "bg-info-soft text-info"], en_ligne: ["En ligne", "bg-good-soft text-good"], coupee: ["Coupée", "bg-bad-soft text-bad"] };

function Creas({ slug, days }: { slug: string; days: number }) {
  const me = useMe();
  const creas = useRows(adsCreasStore).filter((c) => c.app_slug === slug).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const ads = useRows(adsAdsStore).filter((a) => a.app_slug === slug);
  const { now } = useWindow(slug, days);
  const cible = Number(useRows(adsAccountsStore).find((a) => a.app_slug === slug)?.roas_cible ?? 1.3);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [working, setWorking] = useState<string | null>(null);
  const [langFilter, setLangFilter] = useState<string>("");
  const [styleFilter, setStyleFilter] = useState<string>("");
  const styles = [...new Set(creas.map((c) => c.style).filter((x): x is string => Boolean(x)))].sort();
  const langs = [...new Set(creas.map((c) => c.langue).filter((x): x is string => Boolean(x)))].sort();
  const shown = creas.filter((c) => (!langFilter || (langFilter === "orig" ? !c.langue : c.langue === langFilter)) && (!styleFilter || c.style === styleFilter));
  async function translate(c: AdsCrea) {
    if (!chosen.length) return;
    setWorking(c.id);
    setPicking(null);
    const res = (await fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "traduire", id: c.id, langues: chosen, ratio: ratios[c.id] ?? 0.8 }) }).then((r) => r.json()).catch(() => ({ error: "réseau" }))) as { faites?: string[]; erreurs?: string[]; error?: string };
    setWorking(null);
    if (res.error) return void toast.error(res.error);
    void adsCreasStore.load();
    toast(`${res.faites?.length ?? 0} traduction${(res.faites?.length ?? 0) > 1 ? "s" : ""}`, res.erreurs?.length ? { description: res.erreurs.join(" · ").slice(0, 300) } : undefined);
  }

  useEffect(() => {
    const missing = creas.filter((c) => c.fichier && !urls[c.id]);
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().storage.from(BUCKET).createSignedUrls(missing.map((c) => c.fichier!), 3600).then(({ data }) => {
      if (!alive || !data) return;
      setUrls((u) => ({ ...u, ...Object.fromEntries(missing.map((c, i) => [c.id, data[i]?.signedUrl ?? ""])) }));
    });
    return () => {
      alive = false;
    };
  }, [creas, urls]);

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      if (!/^(image|video)\//.test(file.type)) { toast.error(`${file.name} : image ou vidéo uniquement`); continue; }
      setBusy((n) => n + 1);
      const id = newId();
      const path = `${slug}/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const { error } = await supabaseBrowser().storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) toast.error(`${file.name} : ${error.message}`);
      else {
        const now = new Date().toISOString();
        await adsCreasStore.insert({ id, app_slug: slug, titre: file.name.replace(/\.[^.]+$/, ""), fichier: path, type: file.type.startsWith("video/") ? "video" : "image", accroche: null, angle: null, format: null, statut: "prete", ad_id: null, notes: null, sort_order: 0, created_by: me.short, created_at: now, updated_at: now });
      }
      setBusy((n) => n - 1);
    }
  }
  async function remove(c: AdsCrea) {
    if (!(await confirmer(`Supprimer « ${c.titre} » ?`))) return;
    if (c.fichier) await supabaseBrowser().storage.from(BUCKET).remove([c.fichier]);
    await adsCreasStore.remove(c.id);
  }
  const set = (c: AdsCrea, patch: Partial<AdsCrea>) => void adsCreasStore.update(c.id, { ...patch, updated_at: new Date().toISOString() });
  function addIdea(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    const titre = el.value.trim();
    if (!titre) return;
    const now = new Date().toISOString();
    void adsCreasStore.insert({ id: newId(), app_slug: slug, titre, fichier: null, type: "image", accroche: null, angle: null, format: null, statut: "idee", ad_id: null, notes: null, sort_order: 0, created_by: me.short, created_at: now, updated_at: now });
    el.value = "";
  }

  return (
    <>
      <CreasGardees slug={slug} />
      <h2 className="mt-2 text-[15px] font-semibold tracking-tight">Idées et fichiers</h2>
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={addIdea} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-glass px-3 focus-within:border-line-strong">
          <Plus className="size-4 shrink-0 text-faint" aria-hidden />
          <input name="t" placeholder="Nouvelle idée de créa" aria-label="Nouvelle idée de créa" className="h-10 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
        </form>
        <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        <button type="button" onClick={() => input.current?.click()} disabled={busy > 0} className={btn}><Upload className="size-3.5" aria-hidden /> {busy ? "Envoi…" : "Ajouter des fichiers"}</button>
      </div>
      {(langs.length > 0 || styles.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {[["", "Toutes"], ["orig", "Originales"], ...langs.map((l) => [l, l.toUpperCase()])].map(([k, l]) => <button key={k || "all"} type="button" aria-pressed={langFilter === k} onClick={() => setLangFilter(k)} className={chip(langFilter === k)}>{l}</button>)}
          {styles.length > 0 && <span className="mx-1 h-4 w-px bg-line" />}
          {styles.map((st) => <button key={st} type="button" aria-pressed={styleFilter === st} onClick={() => setStyleFilter(styleFilter === st ? "" : st)} className={chip(styleFilter === st)}>{st}</button>)}
        </div>
      )}
      <datalist id="crea-styles">{styles.map((st) => <option key={st} value={st} />)}</datalist>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shown.map((c) => {
          const s = c.ad_id ? now.filter((r) => r.ad_id === c.ad_id).reduce(add, zero()) : null;
          const [v, tone] = s ? verdict(s, cible) : ["", ""];
          return (
            <article key={c.id} className="glass group/crea flex min-w-0 flex-col overflow-hidden rounded-2xl">
              <div className="relative aspect-[4/5] bg-muted">
                {c.fichier && urls[c.id] ? (c.type === "video"
                  ? <video src={urls[c.id]} className="size-full object-cover" muted loop playsInline controls preload="metadata" />
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={urls[c.id]} alt={c.titre} onLoad={(e) => { const i = e.currentTarget; if (i.naturalHeight) setRatios((r) => ({ ...r, [c.id]: i.naturalWidth / i.naturalHeight })); }} className="size-full object-contain" />)
                  : <div className="grid size-full place-items-center p-4 text-center text-[13px] text-muted-foreground">{c.fichier ? "…" : c.titre}</div>}
                <span className="absolute top-2 left-2 flex gap-1">
                  <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", CREA_STATUT[c.statut][1])}>{CREA_STATUT[c.statut][0]}</span>
                  {c.langue && <span className="num rounded-md bg-background/85 px-1.5 py-0.5 text-[11px] font-semibold">{c.langue.toUpperCase()}</span>}
                </span>
                {working === c.id && <div className="absolute inset-0 grid place-items-center bg-background/60 text-[12.5px] font-medium"><span className="inline-flex items-center gap-1.5"><RefreshCw className="size-3.5 animate-spin" aria-hidden /> Traduction…</span></div>}
                <button type="button" aria-label={`Supprimer « ${c.titre} »`} onClick={() => void remove(c)} className="absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-background/80 text-muted-foreground opacity-0 transition-opacity duration-100 group-hover/crea:opacity-100 hover:text-bad focus-visible:opacity-100"><Trash2 className="size-3.5" aria-hidden /></button>
              </div>
              <div className="flex flex-col gap-1.5 p-3">
                <input key={c.updated_at + "t"} defaultValue={c.titre} aria-label="Titre" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.titre && set(c, { titre: e.target.value.trim() })} className="bg-transparent text-[13.5px] font-medium outline-none" />
                <input key={c.updated_at + "a"} defaultValue={c.accroche ?? ""} placeholder="Accroche" aria-label="Accroche" onBlur={(e) => e.target.value !== (c.accroche ?? "") && set(c, { accroche: e.target.value || null })} className="bg-transparent text-[12.5px] text-muted-foreground outline-none placeholder:text-faint" />
                <input key={c.updated_at + "s"} list="crea-styles" defaultValue={c.style ?? ""} placeholder="Style" aria-label="Style" onBlur={(e) => e.target.value.trim() !== (c.style ?? "") && set(c, { style: e.target.value.trim() || null })} className="bg-transparent text-[12.5px] text-muted-foreground outline-none placeholder:text-faint" />
                <div className="flex gap-1.5">
                  <select value={c.statut} aria-label="Statut" onChange={(e) => set(c, { statut: e.target.value as AdsCrea["statut"] })} className="h-7 rounded-md border border-line bg-transparent px-1.5 text-[12px] outline-none">
                    {Object.entries(CREA_STATUT).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <select value={c.ad_id ?? ""} aria-label="Pub Meta liée" onChange={(e) => set(c, { ad_id: e.target.value || null, statut: e.target.value ? "en_ligne" : c.statut })} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-transparent px-1.5 text-[12px] outline-none">
                    <option value="">Pub Meta liée…</option>
                    {ads.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
                  </select>
                </div>
                {c.type === "image" && c.fichier && (picking === c.id ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-line p-2">
                    <div className="flex flex-wrap gap-1">
                      {Object.keys(LANGUES).filter((l) => l !== c.langue).map((l) => {
                        const on = chosen.includes(l);
                        return <button key={l} type="button" aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((x) => x !== l) : [...chosen, l])} className={chip(on)}>{l.toUpperCase()}</button>;
                      })}
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void translate(c)} disabled={!chosen.length} className="h-7 rounded-md bg-foreground px-2.5 text-[12px] font-semibold text-background disabled:opacity-40">Traduire{chosen.length ? ` en ${chosen.length}` : ""}</button>
                      <button type="button" onClick={() => setPicking(null)} className="h-7 rounded-md px-2 text-[12px] text-muted-foreground hover:text-foreground">Annuler</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => { setPicking(c.id); setChosen([]); }} disabled={Boolean(working)} className="inline-flex h-7 items-center gap-1.5 self-start rounded-md border border-line px-2 text-[12px] font-medium hover:border-line-strong disabled:opacity-40"><Languages className="size-3.5" aria-hidden /> Traduire</button>
                ))}
                {s && <p className="num flex items-center gap-2 text-[11.5px] text-muted-foreground">{eur(s.spend)} · {roasTxt(per(s.revenus, s.spend))}<span className={cn("ml-auto rounded px-1.5 py-px text-[10.5px] font-semibold", tone)}>{v}</span></p>}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------- tests
const DECISION: Record<NonNullable<AdsTest["decision"]>, [string, string]> = { doubler: ["Doubler", "bg-good-soft text-good"], garder: ["Garder", "bg-info-soft text-info"], couper: ["Couper", "bg-bad-soft text-bad"] };

function Tests({ slug }: { slug: string }) {
  const me = useMe();
  const tests = useRows(adsTestsStore).filter((t) => t.app_slug === slug).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  function addTest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    const hypothese = el.value.trim();
    if (!hypothese) return;
    void adsTestsStore.insert({ id: newId(), app_slug: slug, date: new Date().toISOString().slice(0, 10), hypothese, resultat: null, decision: null, created_by: me.short, created_at: new Date().toISOString() });
    el.value = "";
  }
  return (
    <Panel title="Journal des tests">
      <form onSubmit={addTest} className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-glass px-3 focus-within:border-line-strong">
        <Plus className="size-4 shrink-0 text-faint" aria-hidden />
        <input name="t" placeholder="Nouveau test" aria-label="Nouveau test" className="h-10 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
      </form>
            <ul className="divide-y divide-line">
        {tests.map((t) => (
          <li key={t.id} className="group/t flex items-start gap-3 py-2.5">
            <span className="num mt-0.5 w-12 shrink-0 text-[11.5px] text-muted-foreground">{shortDate(t.date)}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px]">{t.hypothese}</p>
              <input key={t.resultat ?? ""} defaultValue={t.resultat ?? ""} placeholder="Résultat…" aria-label="Résultat" onBlur={(e) => e.target.value !== (t.resultat ?? "") && void adsTestsStore.update(t.id, { resultat: e.target.value || null })} className="mt-0.5 w-full bg-transparent text-[12.5px] text-muted-foreground outline-none placeholder:text-faint" />
            </div>
            <select value={t.decision ?? ""} aria-label="Décision" onChange={(e) => void adsTestsStore.update(t.id, { decision: (e.target.value || null) as AdsTest["decision"] })} className={cn("h-7 shrink-0 rounded-md border border-line bg-transparent px-1.5 text-[12px] font-semibold outline-none", t.decision && DECISION[t.decision][1])}>
              <option value="">En cours</option>
              {Object.entries(DECISION).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button type="button" aria-label="Supprimer le test" onClick={() => void adsTestsStore.remove(t.id)} className="grid size-7 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-opacity duration-100 group-hover/t:opacity-100 hover:text-bad focus-visible:opacity-100"><Trash2 className="size-3.5" aria-hidden /></button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
