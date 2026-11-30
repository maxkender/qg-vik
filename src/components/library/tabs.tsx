"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export const LIBRARY_TABS = [{ key: "liens", label: "Liens & guides" }, { key: "fichiers", label: "Fichiers" }, { key: "acces", label: "Légal & accès" }] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number]["key"];
export const useLibraryTab = (): LibraryTab => { const asked = useSearchParams().get("onglet"); return LIBRARY_TABS.find((t) => t.key === asked)?.key ?? "liens"; };

/** Les trois onglets de la page Ressources : liens et guides, fichiers à télécharger, légal et accès. */
export function LibraryTabs() {
  const router = useRouter();
  const tab = useLibraryTab();
  return (
    <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="tablist">
      {LIBRARY_TABS.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => router.replace(`/ressources?onglet=${t.key}`)} className={cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-100", tab === t.key ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
