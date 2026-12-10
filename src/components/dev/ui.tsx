"use client";

import { Lock } from "lucide-react";
import { devSettingsStore } from "@/lib/data";
import type { DevAppSettings } from "@/lib/dev/types";
import { shortDate } from "@/lib/format";

export const field = "min-w-0 rounded-lg border border-line bg-glass px-3 text-[13.5px] outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong";
export const since = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 60 ? `il y a ${Math.max(1, m)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `le ${shortDate(iso.slice(0, 10))}`;
};
export async function post<T>(body: unknown): Promise<T & { error?: string }> {
  return fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "Réseau indisponible." }));
}
export const ensureSettings = (slug: string, s: DevAppSettings | undefined, patch: Partial<DevAppSettings>) =>
  s ? devSettingsStore.update(slug, patch) : devSettingsStore.insert({ app_slug: slug, repo: null, pitch: null, locales: [], auto_fiche: false, auto_rejets: false, scan: null, scan_at: null, scan_error: null, updated_at: new Date().toISOString(), ...patch });

/** Désactivé pour l'instant : l'automatique est construit mais coupé. */
export const Locked = ({ label }: { label: string }) => (
  <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] text-muted-foreground"><Lock className="size-3.5" aria-hidden /> {label} <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold">désactivé</span></span>
);
export const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong disabled:opacity-40";
export const btnMain = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[13px] font-semibold text-background disabled:opacity-40";
