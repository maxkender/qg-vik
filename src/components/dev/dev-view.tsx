"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Plus } from "lucide-react";
import { ViewHeader } from "@/components/app/shell";
import { AppForm } from "@/components/apps/app-form";
import { AppLogo } from "@/components/apps/shared";
import { appsStore, devChecksStore, devItemsStore, devRejectionsStore, devSettingsStore } from "@/lib/data";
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

export function DevView() {
  const apps = useRows(appsStore).filter((a) => a.active).sort((a, b) => a.sort_order - b.sort_order);
  const items = useRows(devItemsStore);
  const checks = useRows(devChecksStore);
  const settings = useRows(devSettingsStore);
  const rejections = useRows(devRejectionsStore);
  const [creating, setCreating] = useState(false);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader title="Développement">
        <button type="button" onClick={() => setCreating(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[13.5px] font-semibold text-background">
          <Plus className="size-4" aria-hidden /> Nouvelle app
        </button>
      </ViewHeader>
      <div className="grid grid-cols-1 gap-3 px-4 pb-24 sm:grid-cols-2 md:px-6 xl:grid-cols-3">
        {apps.map((app) => {
          const s = settings.find((x) => x.app_slug === app.slug);
          const states = items.map((i) => pointState(i, checks.find((c) => c.app_slug === app.slug && c.item_id === i.id), s));
          const counted = states.filter((x) => x !== "na");
          const done = counted.filter((x) => x === "ok").length;
          const ko = states.filter((x) => x === "ko").length;
          const open = rejections.filter((r) => r.app_slug === app.slug && r.statut === "a_traiter").length;
          const asc = s?.scan?.asc;
          const pct = counted.length ? Math.round((done / counted.length) * 100) : 0;
          return (
            <Link key={app.slug} href={`/developpement/${app.slug}`} className="glass group flex flex-col gap-3 rounded-2xl p-4 transition-shadow duration-100 hover:shadow-md">
              <div className="flex items-center gap-3">
                <AppLogo app={app} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{app.name}</p>
                  <p className="num text-[11.5px] text-muted-foreground">{asc?.version ? `v${asc.version}` : "version inconnue"}</p>
                </div>
                {asc?.etat && <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", stateTone(asc.etat))}>{stateLabel(asc.etat)}</span>}
              </div>
              <div>
                <div className="flex items-baseline justify-between text-[12px] text-muted-foreground">
                  <span>Checklist</span>
                  <span className="num">{done}/{counted.length}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground transition-[width] duration-150" style={{ width: `${pct}%` }} /></div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11.5px] font-semibold">
                {ko > 0 && <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-warn">{ko} à corriger</span>}
                {open > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-bad-soft px-1.5 py-0.5 text-bad"><AlertTriangle className="size-3" aria-hidden /> {open} rejet{open > 1 ? "s" : ""} Apple</span>}
                {!s?.scan_at && <span className="rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">pas encore analysée</span>}
              </div>
            </Link>
          );
        })}
      </div>
      {creating && <AppForm onClose={() => setCreating(false)} base="/developpement" />}
    </div>
  );
}
