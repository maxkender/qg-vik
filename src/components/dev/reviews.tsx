"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { Panel } from "@/components/dashboard/charts";
import type { StoreInfo } from "@/lib/competitors-types";
import { draftsStore, feedbackStore, topicsStore } from "@/lib/data";
import type { DevAppSettings } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const fr = (n: number, d = 1) => n.toFixed(d).replace(".", ",");
const tone = (n: number | null) => (n == null ? "" : n >= 4.3 ? "text-good" : n >= 3.8 ? "text-warn" : "text-bad");
const DAY = 864e5;

/** La note officielle sur l'App Store (API publique d'Apple), par pays. */
export function useStoreInfo(id: string | null | undefined) {
  const [info, setInfo] = useState<StoreInfo | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void fetch("/api/concurrents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "store", id }) })
      .then((r) => r.json()).then((r: StoreInfo & { error?: string }) => { if (live && !r.error) setInfo(r); }).catch(() => {});
    return () => { live = false; };
  }, [id]);
  return info;
}

export function Reviews({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const storeId = settings?.scan?.asc?.app_id ?? (app as AppRow & { asc_app_id?: string | null }).asc_app_id;
  const official = useStoreInfo(storeId);
  const feedback = useRows(feedbackStore);
  const topics = useRows(topicsStore).filter((t) => t.app_slug === app.slug).sort((a, b) => b.nombre - a.nombre);
  const drafts = useRows(draftsStore);

  const stats = useMemo(() => {
    const reviews = feedback.filter((f) => f.app_slug === app.slug && f.source !== "mail" && f.note).sort((a, b) => b.recu_le.localeCompare(a.recu_le));
    const last = reviews[0] ? new Date(reviews[0].recu_le).getTime() : 0;
    const avg = (xs: typeof reviews) => (xs.length ? xs.reduce((s, r) => s + (r.note ?? 0), 0) / xs.length : null);
    const recent = reviews.filter((r) => new Date(r.recu_le).getTime() > last - 30 * DAY);
    const before = reviews.filter((r) => { const t = new Date(r.recu_le).getTime(); return t <= last - 30 * DAY && t > last - 60 * DAY; });
    const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: reviews.filter((r) => r.note === n).length }));
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const end = last - i * 7 * DAY;
      const xs = reviews.filter((r) => { const t = new Date(r.recu_le).getTime(); return t <= end && t > end - 7 * DAY; });
      return { i, n: xs.length, avg: avg(xs) };
    }).reverse();
    return { reviews, recent, avgRecent: avg(recent), avgBefore: avg(before), dist, weeks, total: reviews.length };
  }, [feedback, app.slug]);
  const maxDist = Math.max(1, ...stats.dist.map((d) => d.c));
  const replied = (id: string) => drafts.find((d) => d.feedback_id === id)?.statut;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="glass rounded-2xl p-4">
            <p className="text-[12px] text-muted-foreground">Note App Store</p>
            <p className={cn("num mt-1 flex items-center gap-1 text-[28px] leading-none font-medium", tone(official?.note ?? null))}>{official?.note ? fr(official.note) : "–"}<Star className="size-5 fill-current" aria-hidden /></p>
            <p className="num mt-1 text-[11.5px] text-muted-foreground">{official ? `${official.avis.toLocaleString("fr-FR")} notes · ${official.pays.length} pays` : storeId ? "…" : "app pas encore sur l'App Store"}</p>
          </div>
          <div className="glass rounded-2xl p-4">
            <p className="text-[12px] text-muted-foreground">Avis des 30 derniers jours</p>
            <p className={cn("num mt-1 text-[28px] leading-none font-medium", tone(stats.avgRecent))}>{stats.avgRecent ? fr(stats.avgRecent) : "–"}</p>
            <p className="num mt-1 text-[11.5px] text-muted-foreground">{stats.recent.length} avis{stats.avgBefore && stats.avgRecent ? <> · <span className={stats.avgRecent >= stats.avgBefore ? "text-good" : "text-bad"}>{stats.avgRecent >= stats.avgBefore ? "+" : ""}{fr(stats.avgRecent - stats.avgBefore, 2)}</span> vs 30 j avant</> : ""}</p>
          </div>
          <div className="glass rounded-2xl p-4">
            <p className="text-[12px] text-muted-foreground">Répartition</p>
            <div className="mt-1.5 flex flex-col gap-0.5">
              {stats.dist.map((d) => (
                <div key={d.n} className="flex items-center gap-1.5 text-[11px]">
                  <span className="num w-3 text-muted-foreground">{d.n}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", d.n >= 4 ? "bg-good" : d.n === 3 ? "bg-warn" : "bg-bad")} style={{ width: `${(d.c / maxDist) * 100}%` }} /></div>
                  <span className="num w-6 text-right text-muted-foreground">{d.c}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <Panel title="Note moyenne par semaine">
          <div className="flex h-28 items-end gap-2">
            {stats.weeks.map((w) => (
              <div key={w.i} className="flex flex-1 flex-col items-center gap-1">
                <span className={cn("num text-[11px]", tone(w.avg))}>{w.avg ? fr(w.avg) : ""}</span>
                <div className={cn("w-full rounded-t-md", w.avg == null ? "bg-muted" : w.avg >= 4.3 ? "bg-good/70" : w.avg >= 3.8 ? "bg-warn/70" : "bg-bad/70")} style={{ height: `${w.avg ? (w.avg / 5) * 80 : 4}px` }} />
                <span className="num text-[10px] text-faint">{w.n}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Derniers avis" action={<Link href={`/apps/${app.slug}?onglet=support`} className="text-[12px] text-muted-foreground hover:text-foreground">Répondre dans Support</Link>}>
          {!stats.reviews.length && <p className="text-[13px] text-muted-foreground">Aucun avis lu par l&apos;agent pour l&apos;instant.</p>}
          <ul className="flex flex-col">
            {stats.reviews.slice(0, 12).map((r) => (
              <li key={r.id} className="flex gap-3 border-b border-line py-2.5 last:border-0">
                <span className={cn("num w-7 shrink-0 text-[13px] font-semibold", tone(r.note))}>{r.note}★</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{r.titre || r.resume || "Sans titre"}</p>
                  <p className="line-clamp-2 text-[12px] text-muted-foreground">{r.texte}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-[11px]">
                  <span className="num text-faint">{r.pays} · {r.recu_le.slice(5, 10).split("-").reverse().join("/")}</span>
                  {replied(r.id) === "envoye" ? <span className="text-good">répondu</span> : replied(r.id) === "brouillon" ? <span className="text-warn">réponse prête</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Panel title="Ce qui fait baisser la note">
          {!topics.length && <p className="text-[13px] text-muted-foreground">Pas encore de sujet.</p>}
          <ul className="flex flex-col gap-2">
            {topics.slice(0, 8).map((t) => (
              <li key={t.id} className="flex items-start gap-2">
                <span className="num mt-0.5 w-7 shrink-0 rounded bg-muted text-center text-[11.5px] font-semibold">{t.nombre}</span>
                <div className="min-w-0">
                  <p className="text-[13px]">{t.titre}</p>
                  {t.exemples?.[0] && <p className="line-clamp-1 text-[11.5px] text-muted-foreground">« {t.exemples[0].citation} »</p>}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        {official && official.pays.length > 0 && (
          <Panel title="Par pays">
            <ul className="flex flex-col">
              {official.pays.map((p) => (
                <li key={p.pays} className="num flex items-center justify-between border-b border-line py-1.5 text-[12.5px] last:border-0">
                  <span>{p.pays}</span>
                  <span className="text-muted-foreground">{p.avis.toLocaleString("fr-FR")} notes</span>
                  <span className={cn("w-10 text-right font-semibold", tone(p.note))}>{p.note ? fr(p.note) : "–"}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
