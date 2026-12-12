"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bookmark, ExternalLink, ImageOff, Repeat, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { adsVeilleStore } from "@/lib/data";
import { int } from "@/lib/format";
import { useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsVeille } from "@/lib/types";
import { cn } from "@/lib/utils";

type LibAd = {
  id: string; page_id: string; page_name: string; debut: string; fin: string | null; active: boolean; jours: number;
  texte: string; titre: string | null; lien: string | null; plateformes: string[]; langues: string[]; portee: number | null; variantes: number;
};
type Media = { image: string | null; video: string | null };

const PAYS: Record<string, string> = { EU: "Europe", FR: "France", DE: "Allemagne", ES: "Espagne", IT: "Italie", NL: "Pays-Bas", BE: "Belgique", PT: "Portugal", PL: "Pologne", SE: "Suède" };
const TRI = { jours: "Plus longue diffusion", recent: "Plus récentes", variantes: "Plus de variantes", portee: "Plus grande portée" } as const;
type Tri = keyof typeof TRI;
const STATUTS: Record<AdsVeille["statut"], [string, string]> = { a_recreer: ["À recréer", "bg-now-soft text-now"], inspiration: ["Inspiration", "bg-info-soft text-info"], recree: ["Recréée", "bg-good-soft text-good"] };
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const post = (body: object) => fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));

export function Library({ slug }: { slug: string }) {
  const saved = useRows(adsVeilleStore);
  const [vue, setVue] = useState<"recherche" | "veille">("recherche");
  return (
    <>
      <div className="flex gap-1">
        <button type="button" className={chip(vue === "recherche")} onClick={() => setVue("recherche")}>Recherche</button>
        <button type="button" className={chip(vue === "veille")} onClick={() => setVue("veille")}>Gardées <span className="font-mono">{saved.length}</span></button>
      </div>
      {vue === "recherche" ? <Recherche slug={slug} saved={saved} /> : <Veille saved={saved} />}
    </>
  );
}

function Recherche({ slug, saved }: { slug: string; saved: AdsVeille[] }) {
  const [q, setQ] = useState("");
  const [pays, setPays] = useState("EU");
  const [actives, setActives] = useState(true);
  const [tri, setTri] = useState<Tri>("jours");
  const [page, setPage] = useState<string>("");
  const [ads, setAds] = useState<LibAd[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState<Record<string, Media>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [scope, setScope] = useState<{ page_id: string; name: string } | null>(null);
  const savedIds = new Set(saved.map((s) => s.id));

  async function run(extra: { page_id?: string; name?: string } = {}) {
    if (!extra.page_id && !q.trim()) return;
    setBusy(true);
    setPage("");
    setScope(extra.page_id ? { page_id: extra.page_id, name: extra.name ?? "" } : null);
    const res = (await post({ action: "biblio", terms: q, page_id: extra.page_id, pays, actives })) as { ads?: LibAd[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setAds(res.ads ?? []);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void run();
  }

  const pages = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number }>();
    (ads ?? []).forEach((a) => { const p = m.get(a.page_id) ?? { id: a.page_id, name: a.page_name, n: 0 }; p.n++; m.set(a.page_id, p); });
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 14);
  }, [ads]);
  const shown = useMemo(() => {
    const list = (ads ?? []).filter((a) => !page || a.page_id === page);
    const k: Record<Tri, (a: LibAd) => number> = { jours: (a) => a.jours, recent: (a) => new Date(a.debut).getTime(), variantes: (a) => a.variantes, portee: (a) => a.portee ?? 0 };
    return [...list].sort((a, b) => k[tri](b) - k[tri](a));
  }, [ads, page, tri]);

  // Les visuels sont chargés par paquets, pour les cartes affichées.
  const visible = shown.slice(0, 60);
  const asked = useRef(new Set<string>());
  const want = visible.filter((a) => !(a.id in media)).map((a) => a.id).join(",");
  useEffect(() => {
    const ids = want.split(",").filter((id) => id && !asked.current.has(id)).slice(0, 24);
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    void post({ action: "visuels", ids }).then((res: { visuels?: Record<string, Media> }) => {
      setMedia((m) => ({ ...m, ...(res.visuels ?? Object.fromEntries(ids.map((id) => [id, { image: null, video: null }]))) }));
    });
  }, [want]);

  async function keep(a: LibAd, statut: AdsVeille["statut"]) {
    setSaving(a.id);
    const res = (await post({ action: "garder", ad: a, statut, app: slug || null })) as { error?: string };
    setSaving(null);
    if (res.error) return void toast.error(res.error);
    void adsVeilleStore.load();
    toast(STATUTS[statut][0]);
  }

  return (
    <>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Annonceur ou mots-clés" aria-label="Recherche" className={cn(field, "h-9 w-full pl-8")} />
        </label>
        <select value={pays} onChange={(e) => setPays(e.target.value)} aria-label="Pays" className={cn(field, "h-9")}>
          {Object.entries(PAYS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" className={chip(actives)} onClick={() => setActives((v) => !v)}>Actives</button>
        <button type="submit" disabled={busy || !q.trim()} className={btnMain}>{busy ? "Recherche…" : "Chercher"}</button>
      </form>

      {ads && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={tri} onChange={(e) => setTri(e.target.value as Tri)} aria-label="Tri" className={cn(field, "h-8 text-[12.5px]")}>
            {Object.entries(TRI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="font-mono text-[12px] text-muted-foreground">{shown.length}</span>
          {scope ? (
            <button type="button" className={chip(true)} onClick={() => { setScope(null); void run(); }}>{scope.name} ×</button>
          ) : (
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {pages.length > 1 && <button type="button" className={chip(!page)} onClick={() => setPage("")}>Tous</button>}
              {pages.length > 1 && pages.map((p) => <button key={p.id} type="button" className={chip(page === p.id)} onClick={() => setPage(page === p.id ? "" : p.id)}>{p.name} <span className="font-mono opacity-70">{p.n}</span></button>)}
            </div>
          )}
        </div>
      )}
      {ads && !shown.length && <p className="text-[13px] text-muted-foreground">Aucune pub.</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((a) => {
          const m = media[a.id] ?? { image: null, video: null, loading: true };
          const done = savedIds.has(a.id);
          return (
            <article key={a.id} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
              <Visual m={m} />
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <div className="flex items-center gap-1.5">
                  <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold", a.active ? "bg-good-soft text-good" : "bg-muted text-muted-foreground")}>{a.jours} j</span>
                  {a.variantes > 1 && <span className="font-mono text-[11px] text-muted-foreground">×{a.variantes}</span>}
                  {a.portee ? <span className="font-mono text-[11px] text-muted-foreground">{int(a.portee)} vus</span> : null}
                  <a href={`https://www.facebook.com/ads/library/?id=${a.id}`} target="_blank" rel="noreferrer" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Voir chez Meta"><ExternalLink className="size-3.5" /></a>
                </div>
                <button type="button" onClick={() => void run({ page_id: a.page_id, name: a.page_name })} className="truncate text-left text-[13px] font-semibold hover:underline">{a.page_name}</button>
                {a.titre && <p className="line-clamp-1 text-[12.5px] font-medium">{a.titre}</p>}
                <p className="line-clamp-4 text-[12.5px] whitespace-pre-line text-muted-foreground">{a.texte}</p>
                <div className="mt-auto flex gap-1.5 pt-1.5">
                  {done ? (
                    <span className="text-[12px] text-muted-foreground">Gardée</span>
                  ) : (
                    <>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "a_recreer")} className={cn(btn, "h-7 px-2 text-[12px]")}><Repeat className="size-3" aria-hidden /> À recréer</button>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "inspiration")} className={cn(btn, "h-7 px-2 text-[12px]")}><Bookmark className="size-3" aria-hidden /> Inspiration</button>
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

function Visual({ m, src }: { m?: Media & { loading?: boolean }; src?: string }) {
  const image = src ?? m?.image;
  if (m?.video) return <video src={m.video} poster={image ?? undefined} controls preload="none" className="aspect-[4/5] w-full bg-muted object-contain" />;
  // eslint-disable-next-line @next/next/no-img-element -- visuels Meta externes
  if (image) return <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/5] w-full bg-muted object-contain" />;
  return <div className={cn("grid aspect-[4/5] w-full place-items-center bg-muted text-muted-foreground", m?.loading && "animate-pulse")}>{!m?.loading && <ImageOff className="size-5" aria-hidden />}</div>;
}

function Veille({ saved }: { saved: AdsVeille[] }) {
  const [filtre, setFiltre] = useState<AdsVeille["statut"] | "">("a_recreer");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const list = saved.filter((s) => !filtre || s.statut === filtre).sort((a, b) => b.created_at.localeCompare(a.created_at));
  useEffect(() => {
    const missing = saved.filter((s) => s.fichier && !(s.id in urls));
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().storage.from("creas").createSignedUrls(missing.map((s) => s.fichier!), 3600).then(({ data }) => {
      if (alive) setUrls((u) => ({ ...u, ...Object.fromEntries(missing.map((s, i) => [s.id, data?.[i]?.signedUrl ?? ""])) }));
    });
    return () => { alive = false; };
  }, [saved, urls]);
  const set = (s: AdsVeille, patch: Partial<AdsVeille>) => void adsVeilleStore.update(s.id, { ...patch, updated_at: new Date().toISOString() });
  async function remove(s: AdsVeille) {
    if (s.fichier) await supabaseBrowser().storage.from("creas").remove([s.fichier]);
    void adsVeilleStore.remove(s.id);
  }
  return (
    <>
      <div className="flex gap-1">
        {(Object.keys(STATUTS) as AdsVeille["statut"][]).map((k) => <button key={k} type="button" className={chip(filtre === k)} onClick={() => setFiltre(k)}>{STATUTS[k][0]} <span className="font-mono opacity-70">{saved.filter((s) => s.statut === k).length}</span></button>)}
        <button type="button" className={chip(!filtre)} onClick={() => setFiltre("")}>Toutes</button>
      </div>
      {!list.length && <p className="text-[13px] text-muted-foreground">Rien ici.</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.map((s) => (
          <article key={s.id} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
            <Visual m={{ image: null, video: s.fichier ? null : s.video_url }} src={urls[s.id] || undefined} />
            <div className="flex flex-1 flex-col gap-1.5 p-3">
              <div className="flex items-center gap-1.5">
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", STATUTS[s.statut][1])}>{STATUTS[s.statut][0]}</span>
                {s.jours != null && <span className="font-mono text-[11px] text-muted-foreground">{s.jours} j</span>}
                <a href={`https://www.facebook.com/ads/library/?id=${s.id}`} target="_blank" rel="noreferrer" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Voir chez Meta"><ExternalLink className="size-3.5" /></a>
                <button type="button" onClick={() => void remove(s)} className="text-muted-foreground hover:text-bad" aria-label="Retirer"><Trash2 className="size-3.5" /></button>
              </div>
              <p className="truncate text-[13px] font-semibold">{s.page_name}</p>
              <p className="line-clamp-3 text-[12.5px] whitespace-pre-line text-muted-foreground">{s.texte}</p>
              <textarea defaultValue={s.notes ?? ""} onBlur={(e) => e.target.value !== (s.notes ?? "") && set(s, { notes: e.target.value || null })} rows={2} aria-label="Notes" placeholder="Notes" className={cn(field, "h-auto resize-none py-1.5 text-[12.5px]")} />
              <select value={s.statut} aria-label="Statut" onChange={(e) => set(s, { statut: e.target.value as AdsVeille["statut"] })} className="mt-auto h-7 rounded-md border border-line bg-transparent px-1.5 text-[12px] outline-none">
                {(Object.keys(STATUTS) as AdsVeille["statut"][]).map((k) => <option key={k} value={k}>{STATUTS[k][0]}</option>)}
              </select>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
