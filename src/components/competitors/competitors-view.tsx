"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Plus, RefreshCw, Search, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { AppLogo } from "@/components/apps/shared";
import { AdsPanel, ScreensPanel, SourcesBar } from "@/components/competitors/sources";
import { appsStore, competitorsStore, devSettingsStore } from "@/lib/data";
import type { Competitor } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const field = "min-w-0 rounded-lg border border-line bg-glass px-3 text-[13.5px] outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong";
const compact = (n: number | null | undefined) => (n == null ? "–" : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(Math.round(n)));
const usd = (n: number | null | undefined) => (n == null ? "–" : `${compact(n)} $`);
const intensity = { fort: "bg-foreground text-background", moyen: "bg-muted text-foreground", faible: "border border-line text-muted-foreground" } as const;

type Proposal = { store_id: string; nom: string; editeur: string; icone: string | null; note: number | null; avis: number; categorie: string | null };

async function call<T>(body: unknown): Promise<T & { error?: string }> {
  return fetch("/api/concurrents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "Réseau indisponible." }));
}

/** Concurrents de toutes les apps (page), ou d'une seule (onglet d'une app). */
export function CompetitorsView({ appSlug }: { appSlug?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const apps = useRows(appsStore).filter((a) => a.active).sort((a, b) => a.sort_order - b.sort_order);
  const archived = new Set(useRows(devSettingsStore).filter((s) => s.archived).map((s) => s.app_slug));
  const ours = apps.filter((a) => !archived.has(a.slug));
  const filter = appSlug ?? params.get("app") ?? "";
  const rows = useRows(competitorsStore).filter((c) => !filter || c.app_slug === filter)
    .sort((a, b) => (b.marketing?.revenus?.mensuel_usd ?? -1) - (a.marketing?.revenus?.mensuel_usd ?? -1) || (b.store?.avis ?? 0) - (a.store?.avis ?? 0));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((r) => r.id === openId);
  const target = filter || ours[0]?.slug || "general";

  const [props, setProps] = useState<Proposal[] | null>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    // Un lien ou un identifiant App Store : directement. Un nom : on propose les apps qui le portent.
    if (/id\d{6,}|^\d{6,}$/.test(q)) return void choose(q);
    setBusy("proposer");
    const r = await call<{ apps?: Proposal[] }>({ action: "proposer", query: q });
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    setProps(r.apps ?? []);
  }
  async function choose(storeQuery: string) {
    setProps(null);
    setBusy("ajout");
    const r = await call<{ id?: string; page?: { id: string; name: string } | null }>({ action: "ajouter", query: storeQuery, app: target });
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    setQuery("");
    void competitorsStore.load();
    if (r.id) setOpenId(r.id);
    if (!r.page) return void toast("Analyse prête", { description: "Pas de page Facebook trouvée pour ses pubs." });
    // Ses pubs vont directement dans la bibliothèque de pubs de l'app.
    const t = toast.loading(`Import des pubs de ${r.page.name}…`);
    const res = (await fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "importer", page_id: r.page.id, page_name: r.page.name, app: target === "general" ? null : target }) }).then((x) => x.json()).catch(() => ({ error: "réseau" }))) as { ajoutees?: number; error?: string };
    toast.dismiss(t);
    if (res.error) return void toast.error(`Pubs : ${res.error}`);
    toast(`${res.ajoutees ?? 0} pubs ajoutées à la bibliothèque`, { action: { label: "Voir", onClick: () => router.push(`/pubs?app=${target}&onglet=bibliotheque`) } });
  }
  async function discover() {
    if (!filter) return;
    setBusy("trouver");
    const r = await call<{ ajoutes?: number; termes?: string[] }>({ action: "trouver", app: filter });
    setBusy(null);
    void competitorsStore.load();
    if (r.error) return void toast.error(r.error);
    toast(r.ajoutes ? `${r.ajoutes} concurrent${r.ajoutes > 1 ? "s" : ""} trouvé${r.ajoutes > 1 ? "s" : ""} et analysé${r.ajoutes > 1 ? "s" : ""}` : "Aucun nouveau concurrent connu", { description: r.termes?.length ? `Recherches : ${r.termes.join(", ")}` : undefined });
  }
  async function reanalyse(c: Competitor) {
    setBusy(c.id);
    const r = await call({ action: "analyser", id: c.id });
    setBusy(null);
    void competitorsStore.load();
    if (r.error) toast.error(r.error);
  }

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <form onSubmit={(e) => void add(e)} className="flex min-w-0 flex-1 gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom d'une app ou lien App Store" aria-label="Concurrent à ajouter" className={cn(field, "h-9 w-full pl-8")} />
        </div>
        <button type="submit" disabled={Boolean(busy) || !query.trim()} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[13px] font-semibold text-background disabled:opacity-50">
          {busy === "ajout" || busy === "proposer" ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />} {busy === "ajout" ? "Analyse…" : busy === "proposer" ? "Recherche…" : "Chercher"}
        </button>
      </form>
      {filter && (
        <button type="button" onClick={() => void discover()} disabled={Boolean(busy)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong disabled:opacity-50">
          <RefreshCw className={cn("size-3.5", busy === "trouver" && "animate-spin")} aria-hidden /> {busy === "trouver" ? "Recherche des concurrents…" : "Trouver les concurrents"}
        </button>
      )}
      {props && (
        <div className="flex w-full flex-col gap-1.5 rounded-xl border border-line bg-card p-2">
          <div className="flex items-center px-1">
            <span className="flex-1 text-[12px] font-medium text-muted-foreground">{props.length ? "Laquelle ?" : "Aucune app à ce nom."}</span>
            <button type="button" onClick={() => setProps(null)} className="text-muted-foreground hover:text-foreground" aria-label="Fermer"><X className="size-3.5" /></button>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {props.map((p) => (
              <button key={p.store_id} type="button" onClick={() => void choose(p.store_id)} className="flex items-center gap-2.5 rounded-lg border border-line p-2 text-left hover:border-line-strong">
                {/* eslint-disable-next-line @next/next/no-img-element -- icône App Store externe */}
                {p.icone ? <img src={p.icone} alt="" className="size-10 shrink-0 rounded-[10px]" /> : <span className="size-10 shrink-0 rounded-[10px] bg-muted" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{p.nom}</span>
                  <span className="block truncate text-[11.5px] text-muted-foreground">{[p.editeur, p.categorie].filter(Boolean).join(" · ")}</span>
                  <span className="block font-mono text-[11px] text-muted-foreground">{p.note ? `${p.note.toFixed(1).replace(".", ",")}★ · ` : ""}{compact(p.avis)} notes</span>
                </span>
                <span className="rounded-md bg-foreground px-2 py-1 text-[12px] font-semibold text-background">Choisir</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const grid = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((c) => <Card key={c.id} c={c} busy={busy === c.id || c.statut === "analyse"} onOpen={() => setOpenId(c.id)} />)}
      {!rows.length && <p className="col-span-full py-10 text-center text-[13px] text-muted-foreground">Aucun concurrent. Ajoute-en un, ou lance « Trouver les concurrents ».</p>}
    </div>
  );

  return (
    <div className={cn(!appSlug && "min-h-0 flex-1 overflow-y-auto")}>
      {!appSlug && (
        <ViewHeader title="Concurrents">
          <div className="inline-flex flex-wrap rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label="App">
            {[{ slug: "", name: "Toutes" }, ...ours].map((a) => (
              <button key={a.slug} type="button" aria-pressed={filter === a.slug} onClick={() => router.replace(a.slug ? `/concurrents?app=${a.slug}` : "/concurrents", { scroll: false })} className={cn("h-[28px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors duration-100", filter === a.slug ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{a.name}</button>
            ))}
          </div>
        </ViewHeader>
      )}
      <div className={cn("flex flex-col gap-3", !appSlug && "px-4 pb-24 md:px-6")}>
        {toolbar}
        <SourcesBar />
        {grid}
      </div>
      {open && <Detail c={open} appName={apps.find((a) => a.slug === open.app_slug)?.name} busy={busy === open.id || open.statut === "analyse"} onClose={() => setOpenId(null)} onReanalyse={() => void reanalyse(open)} onDelete={() => { void confirmer(`Retirer ${open.name} ?`).then((ok) => { if (ok) { void competitorsStore.remove(open.id); setOpenId(null); } }) }} />}
    </div>
  );
}

function Icon({ c, size }: { c: Competitor; size: number }) {
  return c.icon_url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={c.icon_url} alt="" style={{ width: size, height: size, borderRadius: size * 0.2237 }} className="shrink-0 border border-line object-cover" />
    : <AppLogo app={{ name: c.name, logo_url: null }} size={size} />;
}

function Card({ c, busy, onOpen }: { c: Competitor; busy: boolean; onOpen: () => void }) {
  const m = c.marketing;
  return (
    <button type="button" onClick={onOpen} className="glass flex flex-col gap-3 rounded-2xl p-4 text-left transition-shadow duration-100 hover:shadow-md">
      <div className="flex items-center gap-3">
        <Icon c={c} size={42} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{c.name}</p>
          <p className="truncate text-[11.5px] text-muted-foreground">{c.store?.editeur ?? "…"}{c.store?.categorie ? ` · ${c.store.categorie}` : ""}</p>
        </div>
        {busy && <RefreshCw className="size-4 shrink-0 animate-spin text-now" aria-label="Analyse en cours" />}
        {c.statut === "erreur" && <span className="shrink-0 rounded-md bg-bad-soft px-1.5 py-0.5 text-[11px] font-semibold text-bad">erreur</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Revenus / mois" value={usd(m?.revenus?.mensuel_usd)} sub={m?.revenus?.confiance ? `confiance ${m.revenus.confiance}` : m ? "non trouvé" : " "} />
        <Kpi label="Téléch. / mois" value={compact(m?.revenus?.telechargements_mois)} sub=" " />
        <Kpi label="Note" value={c.store?.note ? <span className="inline-flex items-center gap-0.5">{c.store.note.toFixed(1).replace(".", ",")}<Star className="size-3.5 fill-current text-now" aria-hidden /></span> : "–"} sub={c.store ? `${compact(c.store.avis)} notes` : " "} />
      </div>
      {m && (
        <div className="flex flex-wrap gap-1">
          {m.monetisation?.essai && <span className="rounded-md bg-now/10 px-1.5 py-0.5 text-[11px] font-medium text-now">{m.monetisation.essai}</span>}
          {m.canaux.slice(0, 4).map((k) => <span key={k.canal} className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium", intensity[k.intensite ?? "faible"])}>{k.canal}</span>)}
        </div>
      )}
    </button>
  );
}
function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="num truncate text-[16px] leading-tight font-medium">{value}</p>
      <p className="truncate text-[10.5px] text-faint">{sub}</p>
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[] | undefined; tone?: string }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className="mb-1 text-[12px] font-semibold">{title}</p>
      <ul className="flex flex-col gap-1">{items.map((x) => <li key={x} className={cn("text-[12.5px]", tone)}>· {x}</li>)}</ul>
    </div>
  );
}

function Detail({ c, appName, busy, onClose, onReanalyse, onDelete }: { c: Competitor; appName?: string; busy: boolean; onClose: () => void; onReanalyse: () => void; onDelete: () => void }) {
  const m = c.marketing;
  const s = c.store;
  const al = c.appllama;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onPointerDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-label={c.name}>
      <div className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-line bg-background p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <Icon c={c} size={56} />
          <div className="min-w-0 flex-1">
            <p className="text-[20px] leading-tight font-semibold">{c.name}</p>
            <p className="text-[12.5px] text-muted-foreground">{s?.editeur}{appName ? ` · concurrent de ${appName}` : ""}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {c.store_url && <a href={c.store_url} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] hover:border-line-strong">App Store <ExternalLink className="size-3" aria-hidden /></a>}
              <button type="button" onClick={onReanalyse} disabled={busy} className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3", busy && "animate-spin")} aria-hidden /> {busy ? "Analyse…" : "Relancer"}</button>
              <button type="button" onClick={onDelete} aria-label="Retirer" className="inline-flex h-7 items-center rounded-md border border-line px-2 text-muted-foreground hover:text-bad"><Trash2 className="size-3.5" aria-hidden /></button>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent"><X className="size-4" aria-hidden /></button>
        </div>
        {c.erreur && <p className="mt-3 rounded-lg bg-bad-soft p-2.5 text-[12.5px] text-bad">{c.erreur}</p>}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {al?.revenus_usd != null
            ? <Kpi label="Revenus / mois" value={usd(al.revenus_usd)} sub="Appllama" />
            : <Kpi label="Revenus / mois" value={usd(m?.revenus?.mensuel_usd)} sub={m?.revenus?.confiance ? `confiance ${m.revenus.confiance}` : " "} />}
          {al?.telechargements
            ? <Kpi label="Téléchargements" value={al.telechargements} sub={al.rang ?? "Appllama"} />
            : <Kpi label="Téléch. / mois" value={compact(m?.revenus?.telechargements_mois)} sub=" " />}
          <Kpi label="Note" value={s?.note ? s.note.toFixed(2).replace(".", ",") : "–"} sub={s ? `${compact(s.avis)} notes` : " "} />
          <Kpi label="Avis récents" value={s?.avis_recents ? s.avis_recents.note.toFixed(1).replace(".", ",") : "–"} sub={s?.avis_recents ? `${s.avis_recents.nombre} derniers` : " "} />
        </div>
        {al && al.offres.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{al.offres.map((o) => <span key={o.titre + o.prix} className="num rounded-md bg-muted px-2 py-0.5 text-[12px]">{o.titre}{o.duree ? ` · ${o.duree}` : ""} · {o.prix}</span>)}</div>}
        {!al?.revenus_usd && m?.revenus?.source && <p className="mt-1 text-[11.5px] text-muted-foreground">Source revenus : {m.revenus.source}</p>}

        <div className="mt-5 flex flex-col gap-3">
          <ScreensPanel c={c} />
          <AdsPanel c={c} />
        </div>
        {m && (
          <div className="mt-5 flex flex-col gap-5">
            <div>
              <p className="text-[13.5px]">{m.resume}</p>
              {m.positionnement && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{m.positionnement}</p>}
            </div>
            {m.monetisation && (
              <div className="rounded-xl border border-line p-3">
                <p className="text-[12px] font-semibold">Monétisation</p>
                <p className="mt-1 text-[12.5px]">{[m.monetisation.modele, m.monetisation.essai].filter(Boolean).join(" · ")}</p>
                {m.monetisation.offres.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{m.monetisation.offres.map((o) => <span key={o.nom + o.prix} className="num rounded-md bg-muted px-2 py-0.5 text-[12px]">{o.nom} · {o.prix}</span>)}</div>}
                {m.monetisation.paywall && <p className="mt-2 text-[12px] text-muted-foreground">{m.monetisation.paywall}</p>}
              </div>
            )}
            {m.canaux.length > 0 && (
              <div>
                <p className="mb-1.5 text-[12px] font-semibold">Acquisition</p>
                <ul className="flex flex-col gap-1.5">{m.canaux.map((k) => <li key={k.canal} className="flex gap-2 text-[12.5px]"><span className={cn("h-fit shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", intensity[k.intensite ?? "faible"])}>{k.canal}</span>{k.detail}</li>)}</ul>
              </div>
            )}
            {m.comptes.length > 0 && (
              <div>
                <p className="mb-1.5 text-[12px] font-semibold">Comptes</p>
                <div className="flex flex-wrap gap-1.5">{m.comptes.map((a) => <span key={a.reseau + a.compte} className="rounded-md border border-line px-2 py-1 text-[12px]">{a.reseau} · <span className="font-medium">{a.compte}</span>{a.abonnes != null && <span className="num text-muted-foreground"> · {compact(a.abonnes)}</span>}</span>)}</div>
              </div>
            )}
            <List title="Hooks qui marchent" items={m.hooks} />
            <List title="Formats" items={m.formats} />
            {m.pubs && <div><p className="mb-1 text-[12px] font-semibold">Pubs</p><p className="text-[12.5px]">{m.pubs}</p></div>}
            <List title="À copier" items={m.a_copier} tone="text-foreground font-medium" />
            {m.avis && (
              <div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-3">
                <List title="Ses utilisateurs adorent" items={m.avis.aime} tone="text-good" />
                <List title="Ils détestent" items={m.avis.deteste} tone="text-bad" />
                <List title="Ils réclament" items={m.avis.demandes} />
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <List title="Forces" items={m.forces} />
              <List title="Faiblesses" items={m.faiblesses} />
            </div>
          </div>
        )}
        {s && s.captures.length > 0 && (
          <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.captures.map((u) => <img key={u} src={u} alt="" className="h-64 shrink-0 rounded-xl border border-line" />)}
          </div>
        )}
        {s && s.pays.length > 0 && (
          <div className="mt-5">
            <p className="mb-1 text-[12px] font-semibold">Notes par pays</p>
            <div className="num grid grid-cols-3 gap-x-4 text-[12px] sm:grid-cols-4">{s.pays.map((p) => <span key={p.pays} className="flex justify-between border-b border-line py-1"><span>{p.pays}</span><span className="text-muted-foreground">{compact(p.avis)}</span></span>)}</div>
          </div>
        )}
        {c.sources.length > 0 && (
          <div className="mt-5">
            <p className="mb-1 text-[12px] font-semibold">Sources</p>
            <ul className="flex flex-col gap-0.5">{c.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer" className="text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{x.title || x.url}</a></li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
