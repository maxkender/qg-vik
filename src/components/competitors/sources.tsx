"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Play, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { AdsInfo, Screen } from "@/lib/competitors-types";
import { competitorsStore } from "@/lib/data";
import type { Competitor } from "@/lib/dev/types";
import { cn } from "@/lib/utils";

type Status = { appllama: { ready: boolean; ok?: boolean; restants?: number | null; mois?: number | null; erreur?: string }; adlib: { ready: boolean; valide?: boolean | null; expire_jours?: number | null } };

async function post<T>(body: unknown): Promise<T & { error?: string }> {
  return fetch("/api/concurrents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "Réseau indisponible." }));
}

let cached: Promise<Status | null> | null = null;
function loadStatus() {
  cached ??= fetch("/api/concurrents").then((r) => (r.ok ? (r.json() as Promise<Status>) : null)).catch(() => null);
  return cached;
}
export function useSources() {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    let alive = true;
    void loadStatus().then((v) => alive && setS(v));
    return () => { alive = false; };
  }, []);
  return s;
}

const dot = (ok: boolean | null | undefined) => <span className={cn("size-1.5 shrink-0 rounded-full", ok ? "bg-good" : ok === false ? "bg-bad" : "bg-faint")} aria-hidden />;

/** Une ligne discrète : Appllama et Facebook Ad Library, branchés ou non. */
export function SourcesBar() {
  const s = useSources();
  const [help, setHelp] = useState(false);
  if (!s) return null;
  const a = s.appllama, f = s.adlib;
  const fbOk = f.ready && f.valide !== false;
  return (
    <div className="flex flex-col gap-2 text-[12px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          {dot(a.ready ? a.ok !== false : null)} Appllama
          {a.ready ? (a.ok === false ? <a href="/api/appllama/connect" className="font-medium text-bad underline-offset-2 hover:underline">reconnecter</a> : a.restants != null && <span className="num">· {a.restants} crédits</span>)
            : <a href="/api/appllama/connect" className="font-medium text-foreground underline-offset-2 hover:underline">Connecter</a>}
        </span>
        <span className="inline-flex items-center gap-1.5">
          {dot(f.ready ? fbOk : null)} Pubs Facebook
          {f.ready ? (fbOk ? f.expire_jours != null && <span className={cn("num", f.expire_jours < 7 && "text-bad")}>· jeton {f.expire_jours} j</span> : <button type="button" onClick={() => setHelp(!help)} className="font-medium text-bad underline-offset-2 hover:underline">jeton expiré</button>)
            : <button type="button" onClick={() => setHelp(!help)} className="font-medium text-foreground underline-offset-2 hover:underline">Brancher</button>}
        </span>
      </div>
      {help && (
        <ol className="list-decimal rounded-xl border border-line p-3 pl-7 text-[12.5px] leading-relaxed text-foreground">
          <li>Sur <a className="underline" href="https://www.facebook.com/ID" target="_blank" rel="noreferrer">facebook.com/ID</a>, confirme ton identité (une fois).</li>
          <li>Sur <a className="underline" href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com/apps</a>, crée une app « Business » (ou prends une existante).</li>
          <li>Dans <a className="underline" href="https://developers.facebook.com/tools/explorer" target="_blank" rel="noreferrer">Graph API Explorer</a>, choisis l’app, « Generate Access Token ».</li>
          <li>Colle-le dans <a className="underline" href="https://developers.facebook.com/tools/debug/accesstoken" target="_blank" rel="noreferrer">Access Token Debugger</a> → « Extend Access Token » (60 jours).</li>
          <li>Mets ce jeton dans Vercel sous le nom <span className="num font-medium">META_ADLIB_TOKEN</span>, puis redéploie.</li>
        </ol>
      )}
    </div>
  );
}

const ago = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "aujourd’hui" : d === 1 ? "hier" : `il y a ${d} j`;
};

function Bullets({ title, items }: { title: string; items: string[] | undefined }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className="mb-1 text-[12px] font-semibold">{title}</p>
      <ul className="flex flex-col gap-1">{items.map((x) => <li key={x} className="text-[12.5px]">· {x}</li>)}</ul>
    </div>
  );
}

/** Pubs Facebook et Instagram du concurrent (Meta Ad Library, pays de l’UE). */
export function AdsPanel({ c }: { c: Competitor }) {
  const s = useSources();
  const [busy, setBusy] = useState(false);
  const ads: AdsInfo | null | undefined = c.ads;
  const ready = s?.adlib.ready;
  async function refresh() {
    setBusy(true);
    const r = await post({ action: "pubs", id: c.id });
    setBusy(false);
    void competitorsStore.load();
    if (r.error) toast.error(r.error);
  }
  if (!s) return null;
  if (!ads && !ready) return (
    <section className="flex items-center gap-2 rounded-xl border border-dashed border-line p-3">
      <p className="flex-1 text-[13px] font-semibold">Pubs Facebook <span className="font-normal text-muted-foreground">· pas encore branché</span></p>
      <span className="text-[12px] text-muted-foreground">« Brancher » en haut de la page</span>
    </section>
  );
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[13px] font-semibold">Pubs Facebook{ads?.page && <span className="font-normal text-muted-foreground"> · {ads.page.name}</span>}</p>
        {c.ads_at && <span className="text-[11px] text-faint">{ago(c.ads_at)}</span>}
        {ready && <button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3", busy && "animate-spin")} aria-hidden /> {busy ? "Lecture…" : ads ? "Actualiser" : "Voir ses pubs"}</button>}
      </div>
      {ads && !ads.page && <p className="mt-2 text-[12.5px] text-muted-foreground">Aucune page Facebook qui diffuse des pubs en Europe sous ce nom.</p>}
      {ads?.page && (
        <div className="mt-3 flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Actives" value={ads.actives} />
            <Stat label="Nouvelles 30 j" value={ads.nouvelles_30j} />
            <Stat label="Plus ancienne" value={ads.plus_ancienne_jours != null ? `${ads.plus_ancienne_jours} j` : "–"} />
          </div>
          {ads.plateformes.length > 0 && <p className="text-[12px] text-muted-foreground">{ads.plateformes.map((p) => `${p.nom} ${p.n}`).join(" · ")}{ads.langues.length > 0 && ` — ${ads.langues.slice(0, 5).map((l) => l.nom).join(", ")}`}</p>}
          {ads.analyse && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Bullets title="Angles" items={ads.analyse.angles} />
              <Bullets title="Hooks" items={ads.analyse.hooks} />
              <Bullets title="Offres" items={ads.analyse.offres} />
              <Bullets title="À tester chez nous" items={ads.analyse.a_tester} />
            </div>
          )}
          {ads.top.length > 0 && (
            <div>
              <p className="mb-1.5 text-[12px] font-semibold">Celles qui tournent depuis le plus longtemps</p>
              <ul className="flex flex-col divide-y divide-line">
                {ads.top.map((a) => (
                  <li key={a.id} className="flex gap-3 py-2">
                    <span className="num w-12 shrink-0 text-[12px] text-muted-foreground">{a.jours} j</span>
                    <div className="min-w-0 flex-1">
                      {a.titre && <p className="text-[12.5px] font-medium">{a.titre}</p>}
                      <p className="line-clamp-3 text-[12.5px]">{a.texte || "(sans texte)"}</p>
                    </div>
                    <a href={a.url} target="_blank" rel="noreferrer" aria-label="Voir la pub" className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><ExternalLink className="size-3.5" aria-hidden /></a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="num text-[16px] leading-tight font-medium">{value}</p>
    </div>
  );
}

const SECTIONS = [{ key: "onboarding", label: "Onboarding" }, { key: "paywall", label: "Paywall" }, { key: "welcome-screen", label: "Accueil" }] as const;

/** Les vrais écrans du concurrent (Appllama), chargés à la demande : 1 crédit par page. */
export function ScreensPanel({ c }: { c: Competitor }) {
  const s = useSources();
  const [section, setSection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [screens, setScreens] = useState<Screen[]>([]);
  if (!s) return null;
  if (!s.appllama.ready) return (
    <section className="flex items-center gap-2 rounded-xl border border-dashed border-line p-3">
      <p className="flex-1 text-[13px] font-semibold">Écrans Appllama <span className="font-normal text-muted-foreground">· onboarding et paywall du concurrent</span></p>
      <a href="/api/appllama/connect" className="inline-flex h-7 items-center rounded-md bg-foreground px-2.5 text-[12px] font-semibold text-background">Connecter Appllama</a>
    </section>
  );
  if (!c.store_id) return null;
  async function load(key: string) {
    setSection(key);
    setBusy(true);
    setScreens([]);
    const r = await post<{ screens?: Screen[] }>({ action: "ecrans", id: c.id, section: key });
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    setScreens(r.screens ?? []);
  }
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-[13px] font-semibold">Écrans</p>
        {SECTIONS.map((x) => (
          <button key={x.key} type="button" onClick={() => void load(x.key)} disabled={busy} aria-pressed={section === x.key} className={cn("h-7 rounded-md px-2.5 text-[12px] font-medium disabled:opacity-50", section === x.key ? "bg-foreground text-background" : "border border-line hover:border-line-strong")}>{x.label}</button>
        ))}
      </div>
      {busy && <p className="mt-3 text-[12.5px] text-muted-foreground">Chargement…</p>}
      {section && !busy && !screens.length && <p className="mt-3 text-[12.5px] text-muted-foreground">Rien dans Appllama pour cette partie.</p>}
      {screens.length > 0 && (
        <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
          {screens.map((x) => (
            <figure key={x.id} className="w-40 shrink-0">
              {x.video
                ? <video src={x.url} muted loop playsInline controls className="aspect-[9/19.5] w-full rounded-xl border border-line object-cover" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={x.url} alt={x.nom ?? ""} loading="lazy" className="aspect-[9/19.5] w-full rounded-xl border border-line object-cover object-top" />}
              <figcaption className="mt-1 flex items-center gap-1 text-[11.5px] leading-tight">{x.video && <Play className="size-3 shrink-0" aria-hidden />}<span className="line-clamp-2">{x.nom}</span></figcaption>
              {x.elements.length > 0 && <p className="line-clamp-2 text-[10.5px] text-faint">{x.elements.slice(0, 4).join(" · ")}</p>}
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
