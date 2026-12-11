"use client";

import { useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/components/dev/ui";
import { appsStore } from "@/lib/data";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";

type Res = { email: string | null; apps: { slug: string; pkg: string; ok: boolean; status: number }[] };

/** Connexion Google Play Console (compte de service) : qui est vu, et quoi faire sinon. */
export function PlayStatus() {
  const apps = useRows(appsStore);
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void post<Res>({ action: "play" }).then((r) => {
      if (!alive) return;
      setBusy(false);
      if (r.error) setErr(r.error);
      else { setErr(null); setRes(r); }
    });
    return () => { alive = false; };
  }, [tick]);
  const reload = () => { setBusy(true); setTick((t) => t + 1); };
  if (busy && !res) return null;
  const ok = res?.apps.filter((a) => a.ok) ?? [];
  const missing = res?.apps.filter((a) => !a.ok) ?? [];
  if (res && !missing.length) return null;
  const name = (slug: string) => apps.find((a) => a.slug === slug)?.name ?? slug;
  return (
    <div className="mx-4 mb-3 rounded-xl border border-dashed border-line-strong px-4 py-3 text-[12.5px] md:mx-6">
      <div className="flex items-center gap-2">
        <p className="flex-1 font-semibold">Google Play Console <span className="num font-normal text-muted-foreground">{res ? `· ${ok.length}/${res.apps.length} apps visibles` : ""}</span></p>
        <button type="button" onClick={reload} aria-label="Retester" className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent"><RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden /></button>
      </div>
      {err && <p className="mt-1 text-bad">{err}</p>}
      {res && (
        <>
          <p className="mt-1 text-muted-foreground">
            Dans Play Console → Utilisateurs et autorisations → Inviter : {res.email ? <button type="button" onClick={() => void navigator.clipboard.writeText(res.email!).then(() => toast("Adresse copiée"))} className="num inline-flex items-center gap-1 font-medium text-foreground hover:underline">{res.email} <Copy className="size-3" aria-hidden /></button> : "l'adresse du compte de service"}, avec « Voir les informations sur l&apos;application » et « Répondre aux avis », sur toutes les apps.
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {missing.map((a) => (
              <li key={a.slug} className="flex flex-wrap items-center gap-2">
                <span className="w-20 font-medium">{name(a.slug)}</span>
                <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", a.status === 404 ? "bg-muted" : "bg-warn-soft text-warn")}>{a.status === 404 ? "introuvable" : "pas d'accès"}</span>
                <input
                  defaultValue={a.pkg}
                  aria-label={`Nom du paquet Android de ${name(a.slug)}`}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== a.pkg) void appsStore.update(a.slug, { play_package: v }).then(reload); }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="num h-7 min-w-0 flex-1 rounded-md border border-line bg-transparent px-2 text-[12px] outline-none focus:border-line-strong"
                />
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11.5px] text-faint">« introuvable » : corrige le nom du paquet Android (com.xxx) ou l&apos;app n&apos;est pas sur Play.</p>
        </>
      )}
    </div>
  );
}
