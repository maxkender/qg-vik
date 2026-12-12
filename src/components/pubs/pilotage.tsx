"use client";

import { useMemo } from "react";
import { Check, ChevronRight } from "lucide-react";
import { AppLogo } from "@/components/apps/shared";
import { Bars, Panel } from "@/components/dashboard/charts";
import { useMe } from "@/components/session-provider";
import { adsAccountsStore, adsAdsStore, adsDailyStore, adsSetupStore, appsStore, rcDailyStore } from "@/lib/data";
import { int, shortDate } from "@/lib/format";
import { useRows } from "@/lib/store";
import type { AdsSetup } from "@/lib/types";
import { cn } from "@/lib/utils";

const nbsp = " ";
export const money = (n: number | null, devise = "EUR", digits = 0) =>
  n == null ? "–" : n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + nbsp + (devise === "USD" ? "$" : "€");

/** Ce qu'il faut pour que Meta mesure une app. Les deux derniers se vérifient seuls, d'après les chiffres Meta. */
const SETUP: { cle: string; label: string; auto?: boolean }[] = [
  { cle: "sdk", label: "SDK Meta dans la version en ligne" },
  { cle: "revenuecat", label: "RevenueCat → Meta activé" },
  { cle: "confidentialite", label: "Fiche confidentialité : suivi déclaré" },
  { cle: "evenements", label: "Meta reçoit les installs", auto: true },
  { cle: "campagne", label: "Campagne lancée", auto: true },
];
const COLORS = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)"];

type Sum = { spend: number; installs: number; essais: number; achats: number; revenus: number };

export function Pilotage({ days, onOpen }: { days: number; onOpen: (slug: string) => void }) {
  const me = useMe();
  const apps = useRows(appsStore);
  const accounts = useRows(adsAccountsStore).filter((a) => a.actif);
  const daily = useRows(adsDailyStore);
  const ads = useRows(adsAdsStore);
  const rc = useRows(rcDailyStore);
  const setup = useRows(adsSetupStore);
  const start = useMemo(() => new Date(new Date().getTime() - (days - 1) * 864e5).toISOString().slice(0, 10), [days]);

  const rows = useMemo(() => {
    const name = (slug: string) => apps.find((a) => a.slug === slug)?.name ?? slug;
    return accounts
      .map((acc) => {
        const s: Sum = { spend: 0, installs: 0, essais: 0, achats: 0, revenus: 0 };
        for (const r of daily) {
          if (r.app_slug !== acc.app_slug || r.date < start) continue;
          s.spend += Number(r.spend); s.installs += r.installs; s.essais += r.essais; s.achats += r.achats; s.revenus += Number(r.revenus);
        }
        const rcRev = rc.filter((r) => r.app === acc.app_slug && r.date >= start).reduce((a, r) => a + Number(r.revenue ?? 0), 0);
        const campagnes = new Set(ads.filter((a) => a.app_slug === acc.app_slug && a.statut === "ACTIVE" && a.campagne_id).map((a) => a.campagne_id)).size;
        const ever = daily.filter((r) => r.app_slug === acc.app_slug);
        const auto: Record<string, boolean> = { evenements: ever.some((r) => r.installs > 0 || r.essais > 0), campagne: ever.some((r) => Number(r.spend) > 0) };
        const ok = (cle: string) => auto[cle] ?? setup.find((x) => x.app_slug === acc.app_slug && x.cle === cle)?.ok ?? false;
        return { acc, app: apps.find((a) => a.slug === acc.app_slug), nom: name(acc.app_slug), s, rcRev, campagnes, ok, score: SETUP.filter((x) => ok(x.cle)).length };
      })
      .sort((a, b) => a.nom.localeCompare(b.nom));
  }, [accounts, apps, daily, ads, rc, setup, start]);

  const eurRows = rows.filter((r) => r.acc.devise !== "USD");
  const tot = eurRows.reduce((a, r) => ({ spend: a.spend + r.s.spend, revenus: a.revenus + r.s.revenus, essais: a.essais + r.s.essais, rc: a.rc + r.rcRev }), { spend: 0, revenus: 0, essais: 0, rc: 0 });
  const roas = tot.spend > 0 ? tot.revenus / tot.spend : null;

  const chart = useMemo(() => {
    const out: Record<string, string | number>[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(new Date(`${start}T12:00:00Z`).getTime() + i * 864e5).toISOString().slice(0, 10);
      const row: Record<string, string | number> = { jour: shortDate(d) };
      for (const r of rows) row[r.acc.app_slug] = daily.filter((x) => x.app_slug === r.acc.app_slug && x.date === d).reduce((a, x) => a + Number(x.spend), 0);
      out.push(row);
    }
    return out;
  }, [rows, daily, days, start]);

  function toggle(slug: string, cle: string, cur: AdsSetup | undefined) {
    void adsSetupStore.upsert({ app_slug: slug, cle, ok: !(cur?.ok ?? false), note: cur?.note ?? null, updated_by: me.short, updated_at: new Date().toISOString() });
  }
  function note(slug: string, cle: string, cur: AdsSetup | undefined, value: string) {
    if ((cur?.note ?? "") === value) return;
    void adsSetupStore.upsert({ app_slug: slug, cle, ok: cur?.ok ?? false, note: value || null, updated_by: me.short, updated_at: new Date().toISOString() });
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Dépensé" value={money(tot.spend)} />
        <Stat label="Revenus des pubs" value={money(tot.revenus)} />
        <Stat label="ROAS" value={roas === null ? "–" : `×${roas.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`} />
        <Stat label="Revenus RevenueCat" value={money(tot.rc)} sub="toutes sources" />
      </div>

      <Panel title="Par app">
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[900px] text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted-foreground">
              <tr className="border-b border-line">
                <th className="py-2 pl-1 font-medium">App</th>
                <th className="text-right font-medium">Dépensé</th><th className="text-right font-medium">Revenus pubs</th><th className="text-right font-medium">ROAS</th>
                <th className="text-right font-medium">Installs</th><th className="text-right font-medium">Coût / install</th><th className="text-right font-medium">Essais</th><th className="text-right font-medium">Coût / essai</th>
                <th className="text-right font-medium">RevenueCat</th><th className="text-right font-medium">Campagnes</th><th className="text-right font-medium">Mesure</th><th className="w-6" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const roasApp = r.s.spend > 0 ? r.s.revenus / r.s.spend : null;
                const d = r.acc.devise;
                return (
                  <tr key={r.acc.app_slug} onClick={() => onOpen(r.acc.app_slug)} className="cursor-pointer hover:bg-accent/40">
                    <td className="py-2 pl-1"><span className="flex items-center gap-2">{r.app && <AppLogo app={r.app} size={22} />}<span className="font-medium">{r.nom}</span></span></td>
                    <td className="num text-right">{money(r.s.spend, d)}</td>
                    <td className="num text-right">{money(r.s.revenus, d)}</td>
                    <td className={cn("num text-right font-semibold", roasApp !== null && (roasApp >= Number(r.acc.roas_cible) ? "text-good" : "text-bad"))}>{roasApp === null ? "–" : `×${roasApp.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`}</td>
                    <td className="num text-right">{int(r.s.installs)}</td>
                    <td className="num text-right">{r.s.installs ? money(r.s.spend / r.s.installs, d, 2) : "–"}</td>
                    <td className="num text-right">{int(r.s.essais)}</td>
                    <td className="num text-right">{r.s.essais ? money(r.s.spend / r.s.essais, d, 2) : "–"}</td>
                    <td className="num text-right">{money(r.rcRev)}</td>
                    <td className="num text-right">{r.campagnes}</td>
                    <td className="text-right"><span className={cn("num rounded-md px-1.5 py-0.5 text-[11px] font-semibold", r.score === SETUP.length ? "bg-good-soft text-good" : "bg-now-soft text-now")}>{r.score}/{SETUP.length}</span></td>
                    <td className="pr-1 text-right text-faint"><ChevronRight className="ml-auto size-3.5" aria-hidden /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Dépensé par jour">
        <Bars data={chart} x="jour" stacked series={rows.map((r, i) => ({ key: r.acc.app_slug, label: r.nom, color: COLORS[i % COLORS.length] }))} format={(v) => money(v)} label="Dépensé par app et par jour" />
      </Panel>

      <Panel title="Mesure">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {rows.map((r) => (
            <div key={r.acc.app_slug} className="flex flex-col gap-1 rounded-xl border border-line p-3">
              <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold">{r.app && <AppLogo app={r.app} size={18} />}{r.nom}<span className="num ml-auto text-[11.5px] font-normal text-muted-foreground">{r.score}/{SETUP.length}</span></p>
              {SETUP.map((x) => {
                const cur = setup.find((s) => s.app_slug === r.acc.app_slug && s.cle === x.cle);
                const ok = r.ok(x.cle);
                return (
                  <div key={x.cle} className="flex flex-col">
                    <button type="button" disabled={x.auto} onClick={() => toggle(r.acc.app_slug, x.cle, cur)} className="flex items-center gap-2 rounded-md py-1 text-left text-[12.5px] disabled:cursor-default">
                      <span className={cn("grid size-4 shrink-0 place-items-center rounded border", ok ? "border-good bg-good text-background" : "border-line-strong")}>{ok && <Check className="size-3" aria-hidden />}</span>
                      <span className={cn(ok && "text-muted-foreground")}>{x.label}</span>
                    </button>
                    {!x.auto && !ok && (
                      <input key={cur?.note ?? ""} defaultValue={cur?.note ?? ""} onBlur={(e) => note(r.acc.app_slug, x.cle, cur, e.target.value.trim())} aria-label={`Note : ${x.label}`} placeholder="Note" className="ml-6 h-6 rounded border border-transparent bg-transparent px-1 text-[11.5px] text-muted-foreground outline-none hover:border-line focus:border-line" />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass flex min-w-0 flex-col gap-1 rounded-2xl p-4">
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
      <p className="font-heading text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      {sub && <p className="text-[11.5px] text-faint">{sub}</p>}
    </div>
  );
}
