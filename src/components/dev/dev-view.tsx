"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, GitBranch, Plus, RefreshCw, Star } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { AppLogo } from "@/components/apps/shared";
import { AlwaysButton } from "@/components/dev/always";
import { PlayStatus } from "@/components/dev/play";
import { appsStore, devChangesStore, devChecksStore, devReleasesStore, devItemsStore, devRejectionsStore, devSettingsStore, feedbackStore, rcDailyStore } from "@/lib/data";
import { cmpVersion } from "@/lib/dev/versions";
import { eur } from "@/lib/format";
import type { DevCheckItem } from "@/lib/dev/types";
import type { DevAppCheck, DevAppSettings } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";

/** L'état d'un point de la checklist pour une app : la case cochée à la main l'emporte, sinon la vérification automatique. */
export function pointState(item: DevCheckItem, check: DevAppCheck | undefined, settings: DevAppSettings | undefined): "ok" | "ko" | "na" | "todo" {
  if (check?.statut === "na") return "na";
  if (check?.statut === "fait") return "ok";
  const auto = item.auto_key ? settings?.scan?.checks?.[item.auto_key] : undefined;
  if (auto?.ok === true) return "ok";
  if (auto?.ok === false) return "ko";
  return "todo";
}

const STATE_LABEL: Record<string, string> = {
  READY_FOR_SALE: "En ligne", READY_FOR_DISTRIBUTION: "En ligne", WAITING_FOR_REVIEW: "En attente de revue", IN_REVIEW: "En revue", REJECTED: "Rejetée",
  METADATA_REJECTED: "Fiche rejetée", PREPARE_FOR_SUBMISSION: "En préparation", DEVELOPER_REJECTED: "Retirée de la revue", PENDING_DEVELOPER_RELEASE: "Validée, à publier", PROCESSING_FOR_DISTRIBUTION: "En traitement",
};
export const stateLabel = (s: string | null | undefined) => (s ? (STATE_LABEL[s] ?? s.toLowerCase().replace(/_/g, " ")) : null);
export const stateTone = (s: string | null | undefined) => (!s ? "" : /REJECTED/.test(s) && s !== "DEVELOPER_REJECTED" ? "bg-bad-soft text-bad" : /READY_FOR|PENDING_DEVELOPER/.test(s) ? "bg-good-soft text-good" : /REVIEW/.test(s) ? "bg-warn-soft text-warn" : "bg-muted text-muted-foreground");

const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Revenus, MRR et note des 90 derniers jours, par app. */
function useStats() {
  const rc = useRows(rcDailyStore);
  const feedback = useRows(feedbackStore);
  return useMemo(() => {
    // Ancré sur le dernier jour complet : le dernier jour synchronisé est encore en cours.
    const lastDay = rc.reduce((m, r) => (r.date > m ? r.date : m), "2000-01-01");
    const now = new Date(`${lastDay}T12:00:00Z`).getTime();
    const d7 = iso(now - 8 * DAY), d14 = iso(now - 15 * DAY), d30 = iso(now - 31 * DAY), d90 = iso(now - 90 * DAY);
    const by = new Map<string, { rev7: number; prev7: number; mrr: number | null; actives: number | null; last: string; spark: Map<string, number>; notes: number[] }>();
    const get = (app: string) => by.get(app) ?? by.set(app, { rev7: 0, prev7: 0, mrr: null, actives: null, last: "", spark: new Map(), notes: [] }).get(app)!;
    for (const r of rc) {
      const s = get(r.app);
      const v = r.revenue ?? 0;
      if (r.date >= iso(now)) { if (r.date >= s.last) { s.last = r.date; s.mrr = r.mrr; s.actives = r.actives; } continue; }
      if (r.date > d7) s.rev7 += v;
      else if (r.date > d14) s.prev7 += v;
      if (r.date > d30) s.spark.set(r.date, (s.spark.get(r.date) ?? 0) + v);
      if (r.date >= s.last) { s.last = r.date; s.mrr = r.mrr; s.actives = r.actives; }
    }
    for (const f of feedback) if (f.app_slug && f.source === "app_store" && f.note && f.recu_le.slice(0, 10) > d90) get(f.app_slug).notes.push(f.note);
    return by;
  }, [rc, feedback]);
}

function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return <div className="h-8" />;
  const max = Math.max(...points, 1);
  const d = points.map((v, i) => `${(i / (points.length - 1)) * 100},${30 - (v / max) * 28}`).join(" ");
  return <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-8 w-full text-foreground/70" aria-hidden><polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" /></svg>;
}

function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11.5px] text-muted-foreground">{label}</p>
      <p className="num truncate text-[17px] leading-tight font-medium">{value}</p>
      {sub && <p className={cn("num text-[11px]", tone ?? "text-muted-foreground")}>{sub}</p>}
    </div>
  );
}

export function DevView() {
  const all = useRows(appsStore).filter((a) => a.active).sort((a, b) => a.sort_order - b.sort_order);
  const items = useRows(devItemsStore);
  const checks = useRows(devChecksStore);
  const settings = useRows(devSettingsStore);
  const rejections = useRows(devRejectionsStore);
  const releases = useRows(devReleasesStore);
  const changes = useRows(devChangesStore);
  const stats = useStats();
  const [showArchived, setShowArchived] = useState(false);
  const [scanning, setScanning] = useState<string | null>(null);
  const archived = (slug: string) => settings.find((x) => x.app_slug === slug)?.archived === true;
  const apps = all.filter((a) => !archived(a.slug));
  const old = all.filter((a) => archived(a.slug));

  async function scanAll() {
    let fails = 0;
    for (const app of apps) {
      setScanning(app.name);
      const res = await fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "scan", app: app.slug }) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));
      if (res.error) fails++;
    }
    setScanning(null);
    void devSettingsStore.load();
    void appsStore.load();
    toast(fails ? `Analyse terminée, ${fails} en erreur` : "Toutes les apps sont analysées");
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader title="Développement">
        <AlwaysButton />
        <button type="button" onClick={() => void scanAll()} disabled={Boolean(scanning) || !apps.length} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong disabled:opacity-60">
          <RefreshCw className={cn("size-3.5", scanning && "animate-spin")} aria-hidden /> {scanning ? `Analyse de ${scanning}…` : "Tout analyser"}
        </button>
        <Link href="/developpement/nouvelle" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[13.5px] font-semibold text-background">
          <Plus className="size-4" aria-hidden /> Nouvelle app
        </Link>
      </ViewHeader>
      <PlayStatus />
      <div className="grid grid-cols-1 gap-3 px-4 sm:grid-cols-2 md:px-6 xl:grid-cols-3">
        {apps.map((app) => {
          const s = settings.find((x) => x.app_slug === app.slug);
          const states = items.map((i) => pointState(i, checks.find((c) => c.app_slug === app.slug && c.item_id === i.id), s));
          const counted = states.filter((x) => x !== "na");
          const done = counted.filter((x) => x === "ok").length;
          const ko = states.filter((x) => x === "ko").length;
          const open = rejections.filter((r) => r.app_slug === app.slug && r.statut === "a_traiter" && r.categorie !== "bizarre").length;
          const asc = s?.scan?.asc;
          const next = releases.filter((r) => r.app_slug === app.slug && r.statut !== "envoye").map((r) => r.version).sort(cmpVersion).at(-1);
          const nextList = next ? changes.filter((c) => c.app_slug === app.slug && c.version === next && c.statut !== "refuse") : [];
          const nextDone = nextList.filter((c) => c.statut === "fait").length;
          const pct = counted.length ? Math.round((done / counted.length) * 100) : 0;
          const st = stats.get(app.slug);
          const delta = st && st.prev7 > 0 ? Math.round(((st.rev7 - st.prev7) / st.prev7) * 100) : null;
          const note = st?.notes.length ? st.notes.reduce((a, b) => a + b, 0) / st.notes.length : null;
          const spark = st ? [...st.spark.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v) : [];
          return (
            <Link key={app.slug} href={`/developpement/${app.slug}`} className="glass group flex flex-col gap-3 rounded-2xl p-4 transition-shadow duration-100 hover:shadow-md">
              <div className="flex items-center gap-3">
                <AppLogo app={app} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{app.name}</p>
                  <p className="num text-[11.5px] text-muted-foreground">{asc?.version ? `v${asc.version}` : s?.scan_at ? "pas sur l'App Store" : "pas encore analysée"}{s?.repo && <span className="ml-1.5 inline-flex items-center gap-0.5"><GitBranch className="size-3" aria-hidden />{s.repo.split("/")[1]}</span>}</p>
                </div>
                {asc?.etat && <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", stateTone(asc.etat))}>{stateLabel(asc.etat)}</span>}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Revenus 7 j" value={st ? eur(st.rev7) : "–"} sub={delta === null ? " " : `${delta >= 0 ? "+" : ""}${delta} %`} tone={delta === null ? undefined : delta >= 0 ? "text-good" : "text-bad"} />
                <Stat label="MRR" value={st?.mrr != null ? eur(st.mrr) : "–"} sub={st?.actives != null ? `${st.actives.toLocaleString("fr-FR")} abonnés` : " "} />
                <Stat label="Note App Store" value={note ? <span className="inline-flex items-center gap-0.5">{note.toFixed(1).replace(".", ",")}<Star className="size-3.5 fill-current text-now" aria-hidden /></span> : "–"} sub={st?.notes.length ? `${st.notes.length} avis · 90 j` : " "} tone={note && note < 4 ? "text-bad" : undefined} />
              </div>
              <Spark points={spark} />
              {next && (
                <div>
                  <div className="flex items-baseline justify-between text-[12px] text-muted-foreground">
                    <span>Prochaine version <span className="num font-medium text-now">v{next}</span></span>
                    <span className="num">{nextList.length ? `${nextDone}/${nextList.length}` : "vide"}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-now transition-[width] duration-150" style={{ width: `${nextList.length ? Math.round((nextDone / nextList.length) * 100) : 0}%` }} /></div>
                </div>
              )}
              <div>
                <div className="flex items-baseline justify-between text-[12px] text-muted-foreground">
                  <span>Validation Apple</span>
                  <span className="num">{done}/{counted.length}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground transition-[width] duration-150" style={{ width: `${pct}%` }} /></div>
              </div>
              {(ko > 0 || open > 0) && (
                <div className="flex flex-wrap gap-1.5 text-[11.5px] font-semibold">
                  {ko > 0 && <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-warn">{ko} à corriger</span>}
                  {open > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-bad-soft px-1.5 py-0.5 text-bad"><AlertTriangle className="size-3" aria-hidden /> {open} rejet{open > 1 ? "s" : ""} Apple</span>}
                </div>
              )}
            </Link>
          );
        })}
      </div>
      {old.length > 0 && (
        <div className="px-4 pt-6 pb-24 md:px-6">
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className={cn("size-3.5 transition-transform duration-100", showArchived && "rotate-90")} aria-hidden /> Archivées <span className="num">{old.length}</span>
          </button>
          {showArchived && (
            <div className="mt-2 flex flex-wrap gap-2">
              {old.map((app) => (
                <Link key={app.slug} href={`/developpement/${app.slug}`} className="glass inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] opacity-70 hover:opacity-100">
                  <AppLogo app={app} size={22} /> {app.name}
                  {stats.get(app.slug) && <span className="num text-[11.5px] text-muted-foreground">{eur(stats.get(app.slug)!.rev7)} / 7 j</span>}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
