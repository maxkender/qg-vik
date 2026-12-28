"use client";

import { useEffect, useMemo, useState } from "react";
import { EyeOff, ExternalLink, Play, Radar as RadarIcon, RefreshCw, Repeat, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { Logo, Visionneuse, garderSon, recreerMain, retirerPub, useFormats, type Agir } from "@/components/pubs/library";
import { useSigned } from "@/components/pubs/signed";
import { adsConcurrentsStore, adsRadarRunsStore, adsRadarStore, adsVeilleStore, competitorsStore } from "@/lib/data";
import { int } from "@/lib/format";
import { useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsInfo } from "@/lib/competitors-types";
import type { AdsRadar, AdsVeille } from "@/lib/types";
import { cn } from "@/lib/utils";

const H = 36e5;
const DAY = 24 * H;
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const plus = (n: number | null) => (n == null ? "–" : n > 0 ? `+${int(n)}` : "0");
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 6e4);
  if (m < 60) return `il y a ${Math.max(1, m)} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
};
const jours = (debut: string | null) => (debut ? Math.max(0, Math.round((Date.now() - new Date(debut).getTime()) / DAY)) : null);
/** Prochain passage : les heures 0, 4, 8… UTC à la 41e minute (vercel.json). */
const prochain = () => {
  const d = new Date();
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Math.floor(d.getUTCHours() / 4) * 4, 41));
  while (next.getTime() <= d.getTime()) next.setTime(next.getTime() + 4 * H);
  return next.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
};

type Releve = { cle: string; at: string; portee: number | null };

/** Courbe de couverture (relevés des 7 derniers jours). */
function Courbe({ points, className }: { points: Releve[]; className?: string }) {
  const pts = points.filter((p) => p.portee != null);
  if (pts.length < 2) return <div className={cn("h-8", className)} />;
  const t0 = new Date(pts[0].at).getTime();
  const t1 = new Date(pts[pts.length - 1].at).getTime();
  const lo = Math.min(...pts.map((p) => p.portee!));
  const hi = Math.max(...pts.map((p) => p.portee!));
  const x = (p: Releve) => (t1 > t0 ? ((new Date(p.at).getTime() - t0) / (t1 - t0)) * 100 : 0);
  const y = (p: Releve) => (hi > lo ? 30 - ((p.portee! - lo) / (hi - lo)) * 28 : 16);
  const d = pts.map((p) => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={cn("h-8 w-full text-good", className)} aria-hidden>
      <polyline points={`0,32 ${d} 100,32`} fill="currentColor" opacity={0.12} />
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** Les pages suivies pour l'app (même règle que la bibliothèque et que le serveur). */
function useSuivies(slug: string) {
  const concs = useRows(adsConcurrentsStore);
  const comps = useRows(competitorsStore);
  return useMemo(() => {
    const m = new Map<string, { page_id: string; nom: string; logo: string | null }>();
    for (const c of concs) if (c.app_slug === slug && /^\d+$/.test(c.page_id)) m.set(c.page_id, { page_id: c.page_id, nom: c.nom, logo: c.logo });
    for (const c of comps) {
      const page = (c as unknown as { ads?: AdsInfo | null }).ads?.page;
      if (c.app_slug === slug && page && !m.has(page.id)) m.set(page.id, { page_id: page.id, nom: c.name.split(/\s[-–:|]\s|:\s/)[0], logo: null });
    }
    return [...m.values()];
  }, [concs, comps, slug]);
}

export function Radar({ slug, onBiblio }: { slug: string; onBiblio: () => void }) {
  const me = useMe();
  const formats = useFormats();
  const all = useRows(adsRadarStore);
  const runs = useRows(adsRadarRunsStore).sort((a, b) => b.at.localeCompare(a.at));
  const veille = useRows(adsVeilleStore);
  const suivies = useSuivies(slug);
  const [page, setPage] = useState("");
  const [busy, setBusy] = useState(false);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [agir, setAgir] = useState<Agir>(null);
  const [nb, setNb] = useState(40);
  const [courbes, setCourbes] = useState<Record<string, Releve[]>>({});
  const [now] = useState(() => Date.now());

  const pages = new Set(suivies.map((s) => s.page_id));
  const mine = all.filter((r) => (r.app_slugs.includes(slug) || pages.has(r.page_id)) && (!page || r.page_id === page));
  const actives = mine.filter((r) => r.active);
  const decollent = mine
    .filter((r) => r.decolle_at && now - new Date(r.decolle_at).getTime() < 7 * DAY && (r.statut === "decolle" || r.statut === "vu"))
    .sort((a, b) => Number(b.statut === "decolle") - Number(a.statut === "decolle") || b.score - a.score);
  const autres = actives.filter((r) => !decollent.includes(r) && r.statut !== "ignore").sort((a, b) => (b.gain_24h ?? -1) - (a.gain_24h ?? -1) || (b.portee ?? 0) - (a.portee ?? 0));
  const last = runs[0];
  const veilleOf = (r: AdsRadar) => (r.veille_id ? veille.find((v) => v.id === r.veille_id) : undefined);
  const urls = useSigned(decollent.map((r) => veilleOf(r)?.fichier));

  // Les courbes des créas affichées : relevés des 7 derniers jours (relus après chaque passage du radar).
  const run = last?.id ?? "";
  const k = (cle: string) => `${run}:${cle}`;
  const cles = [...decollent, ...autres.slice(0, nb)].map((r) => r.cle);
  const key = cles.join("|");
  useEffect(() => {
    const manque = key ? key.split("|").filter((c) => !(`${run}:${c}` in courbes)) : [];
    if (!manque.length) return;
    let alive = true;
    void (async () => {
      const got: Record<string, Releve[]> = Object.fromEntries(manque.map((c) => [`${run}:${c}`, []]));
      for (let i = 0; i < manque.length; i += 80) {
        const { data } = await supabaseBrowser().from("ads_radar_releves").select("cle, at, portee").in("cle", manque.slice(i, i + 80)).gte("at", new Date(Date.now() - 7 * DAY).toISOString()).order("at");
        for (const r of (data ?? []) as Releve[]) got[`${run}:${r.cle}`]?.push(r);
      }
      if (alive) setCourbes((c) => ({ ...c, ...got }));
    })();
    return () => { alive = false; };
  }, [key, courbes, run]);

  async function relever() {
    setBusy(true);
    const t = toast.loading("Relevé des pubs concurrentes…");
    const r = (await fetch("/api/pubs/radar", { method: "POST" }).then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as { error?: string; creas?: number; decollages?: number; erreurs?: string[] };
    toast.dismiss(t);
    setBusy(false);
    void Promise.all([adsRadarStore.load(), adsRadarRunsStore.load(), adsVeilleStore.load()]);
    if (r.error) return void toast.error(r.error);
    if (r.erreurs?.length) toast.error(r.erreurs[0]);
    toast.success(`${r.creas ?? 0} créas relevées · ${r.decollages ?? 0} qui décollent`);
  }
  const statut = (r: AdsRadar, s: AdsRadar["statut"]) => void adsRadarStore.update(r.cle, { statut: s, ...(s === "vu" ? { vu_at: new Date().toISOString() } : {}) });
  function ouvrir(r: AdsRadar) {
    if (r.statut === "decolle") statut(r, "vu");
    if (!veilleOf(r)) return void window.open(`https://www.facebook.com/ads/library/?id=${r.ad_id}`, "_blank", "noreferrer");
    setOuvert(r.veille_id);
    setAgir("fidele");
  }
  const ad = ouvert ? veille.find((v) => v.id === ouvert) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {suivies.map((s) => (
          <button key={s.page_id} type="button" onClick={() => setPage(page === s.page_id ? "" : s.page_id)} className={cn(chip(page === s.page_id), "inline-flex items-center gap-1.5")}>
            <Logo page_id={s.page_id} logo={s.logo} size={14} />{s.nom}
            <span className="font-mono opacity-60">{all.filter((r) => r.page_id === s.page_id && r.active).length}</span>
          </button>
        ))}
        <button type="button" onClick={onBiblio} className={chip(false)}>+ Concurrent</button>
        <span className="ml-auto text-[12px] text-muted-foreground">
          {last ? <>Relevé {ago(last.at)} · prochain à <span className="font-mono">{prochain()}</span></> : "Jamais relevé"}
        </span>
        <button type="button" onClick={() => void relever()} disabled={busy || !suivies.length} className={btn}><RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden /> Relever</button>
      </div>
      {last?.erreur && <p className="rounded-xl border border-dashed border-line-strong px-4 py-2.5 text-[12.5px] text-bad">{last.erreur}</p>}
      {!suivies.length && <p className="text-[13px] text-muted-foreground">Aucun concurrent suivi pour cette app. Ajoute-en un dans la Bibliothèque.</p>}

      {suivies.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-1.5 text-[14px] font-semibold"><TrendingUp className="size-4 text-good" aria-hidden /> Ça décolle <span className="font-mono text-[12px] font-normal text-muted-foreground">{decollent.length}</span></h2>
          {!decollent.length && (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-[12.5px] text-muted-foreground">
              {all.length && last && runs.length > 6 ? "Rien ne décolle chez ces concurrents en ce moment." : "Les hausses se voient après 24 h de relevés."}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {decollent.map((r) => {
              const v = veilleOf(r);
              const src = v?.fichier ? urls[v.fichier] : undefined;
              const j = jours(r.debut);
              return (
                <article key={r.cle} className={cn("glass flex flex-col overflow-hidden rounded-xl border", r.statut === "decolle" ? "border-good/50" : "border-line")}>
                  <button type="button" onClick={() => ouvrir(r)} className="relative block" aria-label="Ouvrir la pub">
                    {src ? (
                      // eslint-disable-next-line @next/next/no-img-element -- visuel privé, URL signée
                      <img src={src} alt="" loading="lazy" className="aspect-[4/5] w-full bg-muted object-cover" />
                    ) : (
                      <div className="grid aspect-[4/5] w-full place-items-center bg-muted px-3 text-center text-[11.5px] text-faint">{v?.media === "video" ? <Play className="size-5" /> : r.veille_id ? null : "Visuel en cours de copie"}</div>
                    )}
                    {r.statut === "decolle" && <span className="absolute top-1.5 left-1.5 rounded-md bg-good-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-good">Nouveau</span>}
                    {v?.media === "video" && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-black/55 text-white"><Play className="size-2.5" aria-hidden /></span>}
                  </button>
                  <div className="flex flex-col gap-1 p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-good-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-good">{r.gain_24h != null ? `${plus(r.gain_24h)} / 24 h` : `${plus(r.gain_4h)} / 4 h`}</span>
                      {r.rythme != null && r.rythme >= 1.5 && <span className="font-mono text-[11px] text-muted-foreground">×{r.rythme.toLocaleString("fr-FR")}</span>}
                      {r.variantes > 1 && <span className="font-mono text-[11px] text-muted-foreground">{r.variantes} var.</span>}
                    </div>
                    <Courbe points={courbes[k(r.cle)] ?? []} />
                    <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold">
                      <Logo page_id={r.page_id} size={16} /><span className="truncate">{r.page_name}</span>
                      <span className="ml-auto shrink-0 font-mono text-[11px] font-normal text-muted-foreground">{int(r.portee)} vus{j != null ? ` · ${j} j` : ""}</span>
                    </div>
                    {(r.titre || r.texte) && <p className="line-clamp-2 text-[12px] text-muted-foreground">{r.titre || r.texte}</p>}
                    <div className="flex gap-1 pt-0.5">
                      <button type="button" onClick={() => ouvrir(r)} disabled={!v} className={cn(btnMain, "h-7 flex-1 px-1.5 text-[11.5px]")} title={v ? "Même squelette, nos textes et nos images" : "Le visuel arrive au prochain relevé"}><Repeat className="size-3" aria-hidden /> Recréer</button>
                      <a href={`https://www.facebook.com/ads/library/?id=${r.ad_id}`} target="_blank" rel="noreferrer" className={cn(btn, "h-7 px-1.5")} aria-label="Voir chez Meta"><ExternalLink className="size-3" /></a>
                      <button type="button" onClick={() => statut(r, "ignore")} className={cn(btn, "h-7 px-1.5")} aria-label="Ignorer"><EyeOff className="size-3" /></button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {autres.length > 0 && (
        <section className="glass mt-2 overflow-x-auto rounded-xl border border-line">
          <h2 className="flex items-center gap-1.5 px-3 pt-3 text-[14px] font-semibold"><RadarIcon className="size-4 text-muted-foreground" aria-hidden /> Toutes les créas actives <span className="font-mono text-[12px] font-normal text-muted-foreground">{autres.length}</span></h2>
          <table className="mt-1 w-full min-w-[820px] text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">Concurrent</th><th className="py-2 font-medium">Pub</th><th className="w-28 py-2 font-medium">7 jours</th><th className="py-2 text-right font-medium">Vus (UE)</th><th className="py-2 text-right font-medium">4 h</th><th className="py-2 text-right font-medium">24 h</th><th className="py-2 text-right font-medium">Rythme</th><th className="py-2 text-right font-medium">Jours</th><th className="px-3 py-2 text-right font-medium">Var.</th></tr>
            </thead>
            <tbody>
              {autres.slice(0, nb).map((r) => (
                <tr key={r.cle} className="border-t border-line hover:bg-accent/40">
                  <td className="px-3 py-1.5"><span className="flex items-center gap-1.5 whitespace-nowrap"><Logo page_id={r.page_id} size={14} />{r.page_name}</span></td>
                  <td className="max-w-[280px] py-1.5"><a href={`https://www.facebook.com/ads/library/?id=${r.ad_id}`} target="_blank" rel="noreferrer" className="block truncate text-muted-foreground hover:text-foreground">{r.titre || r.texte || r.ad_id}</a></td>
                  <td className="py-1.5 pr-2"><Courbe points={courbes[k(r.cle)] ?? []} className="h-6" /></td>
                  <td className="py-1.5 text-right font-mono">{int(r.portee)}</td>
                  <td className="py-1.5 text-right font-mono text-muted-foreground">{plus(r.gain_4h)}</td>
                  <td className="py-1.5 text-right font-mono">{plus(r.gain_24h)}</td>
                  <td className="py-1.5 text-right font-mono text-muted-foreground">{r.rythme != null ? `×${r.rythme.toLocaleString("fr-FR")}` : "–"}</td>
                  <td className="py-1.5 text-right font-mono text-muted-foreground">{jours(r.debut) ?? "–"}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-muted-foreground">{r.variantes}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {autres.length > nb && <button type="button" onClick={() => setNb((n) => n + 40)} className={cn(btn, "mx-auto my-2 flex")}>Voir plus · {autres.length - nb}</button>}
        </section>
      )}

      {ad && (
        <Visionneuse key={ad.id} ad={ad} slug={slug} formats={formats} url={ad.fichier ? urls[ad.fichier] : undefined} agir={agir} setAgir={setAgir}
          onClose={() => { setOuvert(null); setAgir(null); }}
          onSet={(patch: Partial<AdsVeille>) => {
            void adsVeilleStore.update(ad.id, { ...patch, updated_at: new Date().toISOString() });
            if (patch.statut === "recree") decollent.filter((r) => r.veille_id === ad.id).forEach((r) => statut(r, "recree"));
          }}
          onSound={() => void garderSon(ad, slug)}
          onManual={() => { void recreerMain(ad, { slug, formats, who: me.short }); decollent.filter((r) => r.veille_id === ad.id).forEach((r) => statut(r, "recree")); }}
          onRemove={() => { setOuvert(null); void retirerPub(ad); }}
        />
      )}
    </>
  );
}
