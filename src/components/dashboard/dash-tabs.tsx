"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [{ key: "rentabilite", label: "Rentabilité" }, { key: "tresorerie", label: "Trésorerie" }] as const;
export const useDashTab = () => (useSearchParams().get("vue") === "tresorerie" ? "tresorerie" : "rentabilite");

/** Les deux vues du Dashboard : la rentabilité (RevenueCat et OS) et la trésorerie (Qonto). */
export function DashTabs() {
  const router = useRouter();
  const tab = useDashTab();
  return (
    <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="tablist">
      {TABS.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => router.replace(t.key === "rentabilite" ? "/dashboard" : "/dashboard?vue=tresorerie")} className={cn("h-[28px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors duration-100", tab === t.key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
