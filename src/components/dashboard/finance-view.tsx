"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { ViewHeader } from "@/components/app/shell";
import { useApi } from "@/components/apps/shared";
import { Bars, Lines, Panel } from "@/components/dashboard/charts";
import { DashTabs } from "@/components/dashboard/dash-tabs";
import type { FinanceReport, Verdict, WeekRow } from "@/lib/finance/report";
import { big } from "@/lib/format";
import { cn } from "@/lib/utils";

const NA = "données indisponibles";
const eur = (v: number | null, digits = 0) => (v === null ? null : `${v.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`);
// Une perte plus grosse que les proceeds ne se lit pas en pourcentage : on l'écrit.
const pct = (v: number | null) => (v === null ? null : v < -1 ? "à perte" : `${Math.round(v * 100)} %`);
const change = (now: number | null, before: number | null) => (now === null || before === null || before === 0 ? null : (now - before) / Math.abs(before));
const signed = (v: number | null) => (v === null ? "" : v >= 0 ? "text-good" : "text-bad");
const th = "px-2.5 py-2 text-left text-[11px] font-semibold tracking-[0.04em] whitespace-nowrap text-faint uppercase";
const thNum = cn(th, "text-right");
const td = "px-2.5 py-2 whitespace-nowrap";
const tdNum = cn(td, "num text-right");
const cell = (v: string | null) => v ?? <span className="text-faint">–</span>;
const VERDICT: Record<Verdict, string> = { "Ajouter des posteurs": "bg-good-soft text-good", Garder: "bg-info-soft text-info", "Couper ou corriger": "bg-bad-soft text-bad", "À ouvrir": "bg-warn-soft text-warn", "Sans posteur": "bg-muted text-muted-foreground" };

function Kpi({ title, value, vs, tone, upIsGood = true, hint }: { title: string; value: string | null; vs?: number | null; tone?: string; upIsGood?: boolean; hint?: string }) {
  return (
    <div className="glass min-w-0 rounded-2xl p-4" title={hint}>
      <p className="truncate text-[12.5px] text-muted-foreground">{title}</p>
      {value === null ? <p className="mt-2.5 text-[12.5px] text-faint">{NA}</p> : <p className={cn("num mt-1.5 truncate text-[24px] leading-none font-medium tracking-[-0.02em]", tone)}>{value}</p>}
      {value !== null && vs !== undefined && vs !== null && (
        <p className={cn("num mt-2 inline-flex items-center gap-0.5 text-[11.5px]", vs >= 0 === upIsGood ? "text-good" : "text-bad")}>
          {vs >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
          {vs >= 0 ? "+" : "−"}{Math.abs(Math.round(vs * 100))}&nbsp;% <span className="ml-0.5 font-sans text-muted-foreground">vs sem. d&apos;avant</span>
        </p>
      )}
    </div>
  );
}

export function FinanceView() {
  const { data, error } = useApi<FinanceReport>("/api/finance");
  const [key, setKey] = useState("all");
  const [filter, setFilter] = useState<Verdict | null>(null);
  const [all, setAll] = useState(false);
  const s = data?.scopes.find((x) => x.key === key) ?? data?.scopes[0];
  const w = s?.last ?? null, p = s?.previous ?? null;
  const weeks: WeekRow[] = s?.weeks ?? [];
  const hasCost = weeks.some((x) => x.cost !== null);
  const countries = (s?.countries ?? []).filter((c) => !filter || c.verdict === filter);
  const shown = all ? countries : countries.slice(0, 15);
  const verdicts = [...new Set((s?.countries ?? []).map((c) => c.verdict))];
  const m = s?.marginal;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader title="Dashboard" eyebrow={w ? <>Dernière semaine pleine · {w.label}</> : undefined}>
        <DashTabs />
        {data && (
          <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label="App">
            {data.scopes.map((x) => <button key={x.key} type="button" aria-pressed={s?.key === x.key} onClick={() => { setKey(x.key); setFilter(null); }} className={cn("h-[28px] rounded-[7px] px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-100", s?.key === x.key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{x.key === "all" ? "Toutes" : x.name}</button>)}
          </div>
        )}
      </ViewHeader>
      {error && <p className="px-6 text-[14px] text-bad">{error}</p>}
      {!data && !error && <p className="animate-pulse px-6 text-[14px] text-faint">Calcul de la rentabilité…</p>}
      {data && s && (
        <div className="flex min-w-0 flex-col gap-3 px-4 pb-24 md:px-6 [&>*]:min-w-0">
          {!data.proceedsReady && <p className="rounded-xl border border-dashed border-line-strong px-4 py-2.5 text-[12.5px] text-muted-foreground">Proceeds : {NA}. Ils arrivent à la prochaine synchro RevenueCat.</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi title="Proceeds" value={eur(w?.proceeds ?? null)} vs={change(w?.proceeds ?? null, p?.proceeds ?? null)} hint="Ce que les stores reversent : après remboursements, taxes et commission." />
            <Kpi title="Coût posteurs" value={eur(w?.cost ?? null)} vs={change(w?.cost ?? null, p?.cost ?? null)} upIsGood={false} />
            <Kpi title="Marge" value={eur(w?.margin ?? null)} vs={change(w?.margin ?? null, p?.margin ?? null)} tone={signed(w?.margin ?? null)} />
            <Kpi title="Marge sur proceeds" value={pct(w?.margin != null && w.proceeds ? w.margin / w.proceeds : null)} tone={signed(w?.margin ?? null)} />
            <Kpi title="Comptes actifs" value={w?.accounts != null ? w.accounts.toLocaleString("fr-FR") : null} vs={change(w?.accounts ?? null, p?.accounts ?? null)} />
            <Kpi title="Proceeds par compte" value={eur(w?.perAccount ?? null, 2)} vs={change(w?.perAccount ?? null, p?.perAccount ?? null)} />
          </div>
          <p className="text-[12.5px] text-muted-foreground">
            {s.takeRate !== null && <>Les stores reversent <span className="num text-foreground">{pct(s.takeRate)}</span> du chiffre d&apos;affaires (<span className="num">{eur(w?.gross ?? null)}</span> facturés cette semaine). </>}
            La marge ne compte que les posteurs, convertis à <span className="num">{data.usdToEur.toLocaleString("fr-FR")}</span> € pour 1 $.
          </p>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
            <Panel title="Proceeds contre coût des posteurs" caption="Par semaine, 8 dernières semaines pleines">
              {weeks.some((x) => x.proceeds !== null) ? <Bars label="Proceeds et coût des posteurs par semaine" data={weeks} x="label" format={big} series={[{ key: "proceeds", label: "Proceeds", color: "var(--viz-1)" }, { key: "cost", label: "Coût posteurs", color: "var(--viz-other)" }]} /> : <p className="text-[13px] text-faint">{NA}</p>}
            </Panel>
            <Panel title="Marge" caption="Proceeds moins coût des posteurs, par semaine">
              {weeks.some((x) => x.margin !== null) ? <Bars label="Marge par semaine" data={weeks} x="label" format={big} series={[{ key: "margin", label: "Marge", color: "var(--good)" }]} /> : <p className="text-[13px] text-faint">{hasCost ? NA : `Coût des posteurs : ${NA} (OS).`}</p>}
            </Panel>
            <Panel title="Faut-il plus de posteurs ?" caption="Ce qu'un compte rapporte et ce qu'il coûte, par semaine. Tant que la première courbe reste au-dessus, un compte de plus se paie.">
              {weeks.some((x) => x.perAccount !== null) ? <Lines label="Proceeds et coût par compte" data={weeks.map((x) => ({ ...x, perAccount: x.perAccount === null ? null : Math.round(x.perAccount * 100) / 100, costPerAccount: x.costPerAccount === null ? null : Math.round(x.costPerAccount * 100) / 100 }))} x="label" format={(v) => `${v.toLocaleString("fr-FR")} €`} series={[{ key: "perAccount", label: "Proceeds par compte", color: "var(--viz-1)" }, { key: "costPerAccount", label: "Coût par compte", color: "var(--viz-other)" }]} /> : <p className="text-[13px] text-faint">Comptes actifs : {NA} (OS).</p>}
              {m && (
                <p className="mt-3 text-[13px]">
                  De {m.from} à {m.to} : <span className="num font-medium">{m.accounts > 0 ? "+" : ""}{m.accounts}</span> comptes et <span className="num font-medium">{m.proceeds > 0 ? "+" : ""}{eur(m.proceeds)}</span> de proceeds par semaine, soit{" "}
                  <span className={cn("num font-semibold", m.costPerAccount !== null && m.perAddedAccount > m.costPerAccount ? "text-good" : "text-bad")}>{eur(m.perAddedAccount, 2)} par compte ajouté</span>
                  {m.costPerAccount !== null && <> pour un coût de <span className="num">{eur(m.costPerAccount, 2)}</span> par compte.</>}
                </p>
              )}
            </Panel>
            <Panel title="Comptes actifs" caption="Par semaine">
              {weeks.some((x) => x.accounts !== null) ? <Bars label="Comptes actifs par semaine" data={weeks} x="label" format={(v) => v.toLocaleString("fr-FR")} series={[{ key: "accounts", label: "Comptes actifs", color: "var(--viz-2)" }]} /> : <p className="text-[13px] text-faint">{NA} (OS)</p>}
            </Panel>
          </div>

          {s.key === "all" && (
            <Panel title="Par app" caption={`Semaine ${w?.label ?? ""}`}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-[13px]">
                  <thead><tr className="border-b border-line"><th className={th}>App</th><th className={thNum}>Proceeds</th><th className={thNum}>vs sem. d&apos;avant</th><th className={thNum}>Coût posteurs</th><th className={thNum}>Marge</th><th className={thNum}>Marge %</th><th className={thNum}>Comptes</th><th className={thNum}>Proceeds par compte</th></tr></thead>
                  <tbody>
                    {data.scopes.filter((x) => x.key !== "all").sort((a, b) => (b.last?.margin ?? b.last?.proceeds ?? -1e9) - (a.last?.margin ?? a.last?.proceeds ?? -1e9)).map((x) => {
                      const l = x.last, v = change(l?.proceeds ?? null, x.previous?.proceeds ?? null);
                      return (
                        <tr key={x.key} className="cursor-pointer border-b border-line last:border-0 hover:bg-glass" onClick={() => setKey(x.key)}>
                          <td className={cn(td, "font-medium")}>{x.name}</td><td className={tdNum}>{cell(eur(l?.proceeds ?? null))}</td>
                          <td className={cn(tdNum, v === null ? "" : v >= 0 ? "text-good" : "text-bad")}>{v === null ? cell(null) : `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v * 100))} %`}</td>
                          <td className={tdNum}>{cell(eur(l?.cost ?? null))}</td><td className={cn(tdNum, "font-medium", signed(l?.margin ?? null))}>{cell(eur(l?.margin ?? null))}</td>
                          <td className={cn(tdNum, signed(l?.margin ?? null))}>{cell(pct(l?.margin != null && l.proceeds ? l.margin / l.proceeds : null))}</td>
                          <td className={tdNum}>{cell(l?.accounts != null ? l.accounts.toLocaleString("fr-FR") : null)}</td><td className={tdNum}>{cell(eur(l?.perAccount ?? null, 2))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          <Panel
            title="Par pays" caption="Moyenne par semaine sur les 4 dernières semaines pleines. Rendement = proceeds ÷ coût des posteurs."
            action={countries.length > 15 ? <button type="button" onClick={() => setAll((v) => !v)} className="shrink-0 text-[12.5px] text-muted-foreground underline underline-offset-4 hover:text-foreground">{all ? "Les 15 premiers" : `Tous (${countries.length})`}</button> : undefined}
          >
            <div className="mb-2 flex flex-wrap gap-1">
              <button type="button" aria-pressed={!filter} onClick={() => setFilter(null)} className={cn("h-7 rounded-md px-2.5 text-[12.5px] font-medium", !filter ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent")}>Tous</button>
              {verdicts.map((v) => <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(filter === v ? null : v)} className={cn("h-7 rounded-md px-2.5 text-[12.5px] font-medium", filter === v ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent")}>{v} <span className="num opacity-70">{(s.countries ?? []).filter((c) => c.verdict === v).length}</span></button>)}
            </div>
            {shown.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-[13px]">
                  <thead><tr className="border-b border-line"><th className={th}>Pays</th><th className={thNum}>Proceeds</th><th className={thNum}>Coût posteurs</th><th className={thNum}>Marge</th><th className={thNum}>Rendement</th><th className={thNum}>Comptes</th><th className={thNum}>Proceeds par compte</th><th className={cn(th, "text-right")}>Que faire</th></tr></thead>
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.code} className="border-b border-line last:border-0">
                        <td className={cn(td, "font-medium")}>{c.name}</td><td className={tdNum}>{eur(c.proceeds)}</td><td className={tdNum}>{cell(eur(c.cost))}</td>
                        <td className={cn(tdNum, "font-medium", signed(c.margin))}>{cell(eur(c.margin))}</td><td className={tdNum}>{cell(c.roi === null ? null : `× ${c.roi.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}`)}</td>
                        <td className={tdNum}>{cell(c.accounts === null ? null : c.accounts.toLocaleString("fr-FR"))}</td><td className={tdNum}>{cell(eur(c.perAccount, 2))}</td>
                        <td className={cn(td, "text-right")}><span className={cn("rounded-md px-2 py-0.5 text-[11.5px] font-semibold", VERDICT[c.verdict])}>{c.verdict}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-[13px] text-faint">{NA}</p>}
            <p className="mt-2 text-[12px] text-muted-foreground">« Ajouter des posteurs » : rendement de 3 ou plus. « Garder » : entre 1 et 3. « Couper ou corriger » : moins de 1. « À ouvrir » : au moins 100 € de proceeds par semaine sans aucun posteur.</p>
          </Panel>
        </div>
      )}
    </div>
  );
}
