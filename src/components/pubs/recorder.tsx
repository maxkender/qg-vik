"use client";

import { useState } from "react";
import { Video } from "lucide-react";
import { toast } from "sonner";
import { btn } from "@/components/dev/ui";
import { adsJobsStore } from "@/lib/data";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";

const LANGUES = ["fr", "en", "es", "de", "it", "pt-BR", "nl", "pl", "sv", "da", "no", "fi", "cs", "ro", "tr", "ja", "ko"];
const chip = (on: boolean) => cn("h-6 rounded-md border px-1.5 font-mono text-[11px] transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const ETAT = { lance: "Mac en route…", en_cours: "Enregistrement en cours…", fini: "Terminé", erreur: "Échec" } as const;

/** Lance l'enregistrement de l'app (un cours lu dans chaque langue) sur un Mac de GitHub. */
export function Recorder({ slug }: { slug: string }) {
  const jobs = useRows(adsJobsStore).filter((j) => j.app_slug === slug).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [langs, setLangs] = useState<string[]>(["fr", "en", "es", "de"]);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  if (slug !== "artura") return null;
  const last = jobs[0];
  const running = last && (last.statut === "lance" || last.statut === "en_cours") && now - new Date(last.created_at).getTime() < 3 * 3600e3;

  async function go() {
    setBusy(true);
    const r = await fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enregistrer", langues: langs }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }));
    setBusy(false);
    if (r.error) toast.error(r.error); else toast.success(`Mac lancé · ${r.langues.length} langues · ~20 min`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card/60 px-3 py-2">
      <button type="button" onClick={go} disabled={busy || running || !langs.length} className={btn}><Video className="size-3.5" aria-hidden /> Enregistrer l&apos;app</button>
      <div className="flex flex-wrap gap-1">
        {LANGUES.map((l) => <button key={l} type="button" className={chip(langs.includes(l))} onClick={() => setLangs(langs.includes(l) ? langs.filter((x) => x !== l) : [...langs, l])}>{l}</button>)}
      </div>
      {last && (
        <span className={cn("ml-auto text-[12px]", last.statut === "erreur" ? "text-red-600" : "text-muted-foreground")} title={last.erreur ?? undefined}>
          {ETAT[last.statut]}{last.statut === "fini" ? ` · ${last.resultat?.clips ?? 0} vidéos` : ""}{last.erreur ? ` · ${last.erreur.slice(0, 80)}` : ""}
        </span>
      )}
    </div>
  );
}
