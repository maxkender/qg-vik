"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { btnMain, post } from "@/components/dev/ui";
import { devReleasesStore } from "@/lib/data";
import type { DevRelease } from "@/lib/dev/types";
import { shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

type Rel = { canal: string; nom: string | null; codes: string[]; statut: string; part: number | null };
type State = { pkg: string; releases: Rel[] };
const CANAL: Record<string, string> = { internal: "Test interne", alpha: "Test fermé", beta: "Test ouvert", production: "Production" };
const STATUT: Record<string, string> = { completed: "en ligne", inProgress: "déploiement progressif", draft: "brouillon", halted: "arrêtée" };

/** Publier une version Android : le build déjà sur un canal de test passe en production (et en revue chez Google), sur un clic. */
export function SendToPlay({ appName, slug, version, release }: { appName: string; slug: string; version: string; release?: DevRelease }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void post<State>({ action: "play_etat", app: slug }).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (r.error) setError(r.error);
      else { setError(null); setState(r); }
    });
    return () => { alive = false; };
  }, [slug, tick]);
  const reload = () => { setLoading(true); setTick((t) => t + 1); };

  const prod = state?.releases.filter((r) => r.canal === "production") ?? [];
  const maxProd = Math.max(0, ...prod.filter((r) => r.statut !== "draft").flatMap((r) => r.codes.map(Number)));
  const prodCodes = new Set(prod.flatMap((r) => r.codes));
  const old = (code: string) => prodCodes.has(code) || Number(code) <= maxProd;
  const tests = (state?.releases ?? []).filter((r) => r.canal !== "production").flatMap((r) => r.codes.map((code) => ({ ...r, code })))
    .filter((r, i, all) => all.findIndex((x) => x.code === r.code) === i).sort((a, b) => Number(b.code) - Number(a.code));
  const auto = tests.find((r) => !old(r.code) && (r.nom ?? "").includes(version))?.code ?? tests.find((r) => !old(r.code))?.code ?? null;
  const code = picked ?? auto;
  const notes = release?.notes ?? {};
  const langs = Object.keys(notes).filter((l) => notes[l]?.trim());

  async function publish() {
    if (!code) return;
    if (!(await confirmer(`Publier ${appName} v${version} (code ${code}) en production sur Google Play ?\n\nGoogle la passe en revue puis la met en ligne pour tout le monde.`))) return;
    setBusy(true);
    const r = await post({ action: "play_publier", app: slug, version, code, notes });
    setBusy(false);
    void devReleasesStore.load();
    if (r.error) return void toast.error("Publication bloquée", { description: r.error });
    toast("Envoyée chez Google", { description: `v${version} en production, en revue chez Google.` });
    reload();
  }

  return (
    <Panel title="3. Publier sur Google Play" caption="Le build Android envoyé sur un canal de test (eas submit) passe en production, sur ton clic." action={<button type="button" onClick={reload} disabled={loading} aria-label="Recharger Google Play" className="grid size-8 place-items-center rounded-lg border border-line hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden /></button>}>
      {error && <p className="text-[12.5px] text-warn">{error}</p>}
      {state && (
        <>
          {prod.length > 0 && <p className="mb-2 text-[12.5px] text-muted-foreground">En production : {prod.map((r) => `${r.nom ?? r.codes.join(", ")} · ${STATUT[r.statut] ?? r.statut}${r.part ? ` ${Math.round(r.part * 100)} %` : ""}`).join(" · ")}</p>}
          {tests.length ? (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {tests.slice(0, 5).map((r) => {
                const live = old(r.code);
                return (
                  <li key={r.code}>
                    <label className={cn("flex items-center gap-2.5 px-3 py-2 text-[13px]", live ? "opacity-50" : "cursor-pointer")}>
                      <input type="radio" name="play-build" checked={code === r.code} disabled={live} onChange={() => setPicked(r.code)} />
                      <span className="num font-medium">{r.nom ?? "?"} <span className="text-muted-foreground">({r.code})</span></span>
                      <span className="ml-auto text-[11.5px] text-muted-foreground">{prodCodes.has(r.code) ? "déjà en production" : live ? "plus ancien que la production" : CANAL[r.canal] ?? r.canal}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[13px] text-muted-foreground">Aucun build Android sur un canal de test. Envoie-le avec <span className="num">eas build -p android</span> puis <span className="num">eas submit -p android</span>.</p>}
          <p className="mt-2 text-[12px] text-muted-foreground">{langs.length ? `Notes de version : celles d'Apple (${langs.length} langues).` : "Pas encore de notes de version : rédige-les dans « 2. Envoyer à Apple »."}</p>
          <button type="button" onClick={() => void publish()} disabled={!code || busy} className={cn(btnMain, "mt-3 w-full justify-center")}>
            <Rocket className="size-3.5" aria-hidden /> {busy ? "Publication…" : code ? `Publier v${version} sur Google Play` : "Pas de build Android à publier"}
          </button>
          {release?.play_statut === "erreur" && release.play_erreur && <p className="mt-2 text-[12px] text-bad">{release.play_erreur}</p>}
          {release?.play_statut === "envoye" && release.play_le && <p className="mt-2 text-[12px] text-good">Publiée le {shortDate(release.play_le.slice(0, 10))} par {release.play_par} (code {release.play_code}).</p>}
        </>
      )}
    </Panel>
  );
}
