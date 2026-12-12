"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Bookmark, ExternalLink, Plus, Repeat, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { adsConcurrentsStore, adsCreasStore, adsVeilleStore, competitorsStore } from "@/lib/data";
import { int } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsInfo } from "@/lib/competitors-types";
import type { AdsVeille } from "@/lib/types";
import { cn } from "@/lib/utils";

type LibAd = {
  id: string; page_id: string; page_name: string; debut: string; fin: string | null; active: boolean; jours: number;
  texte: string; titre: string | null; lien: string | null; plateformes: string[]; langues: string[]; portee: number | null; variantes: number; ids: string[];
  logo?: string | null; likes?: number | null; categorie?: string | null;
};
type Vis = { image: string | null; video: string | null };

const PAYS: Record<string, string> = { ALL: "Tous les pays", EU: "Europe", US: "États-Unis", GB: "Royaume-Uni", FR: "France", DE: "Allemagne", ES: "Espagne", IT: "Italie", NL: "Pays-Bas", BE: "Belgique", PT: "Portugal", PL: "Pologne", SE: "Suède" };
const TRI = { jours: "Plus longue diffusion", recent: "Plus récentes", variantes: "Plus de variantes", portee: "Plus d'impressions" } as const;
type Tri = keyof typeof TRI;
const STATUTS: Record<AdsVeille["statut"], [string, string]> = { a_recreer: ["À recréer", "bg-now-soft text-now"], inspiration: ["Inspiration", "bg-info-soft text-info"], recree: ["Recréée", "bg-good-soft text-good"] };
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const logoOf = (page_id: string, logo?: string | null) => logo || `https://graph.facebook.com/${page_id}/picture?type=square&width=80&height=80`;
const LANGUES: Record<string, string> = { fr: "Français", en: "Anglais", es: "Espagnol", de: "Allemand", it: "Italien", pt: "Portugais", nl: "Néerlandais", pl: "Polonais", sv: "Suédois" };
const MOTS: Record<string, string[]> = {
  fr: ["le", "la", "les", "des", "est", "pour", "vous", "et", "une", "avec", "pas", "ton", "tes"],
  en: ["the", "and", "you", "your", "with", "for", "is", "to", "this", "of", "get"],
  es: ["el", "los", "las", "para", "con", "que", "una", "tu", "del", "más", "es"],
  de: ["der", "die", "und", "das", "mit", "für", "ist", "nicht", "dein", "du", "ein"],
  it: ["il", "che", "per", "con", "una", "gli", "della", "sono", "non", "tuo", "di"],
  pt: ["não", "você", "para", "com", "uma", "os", "seu", "sua", "mais", "do", "em"],
  nl: ["het", "een", "en", "van", "voor", "je", "niet", "jouw", "met", "is", "de"],
};
/** La langue d'une pub : celle donnée par Meta, sinon devinée d'après les mots courants du texte. */
function langOf(a: LibAd): string {
  if (a.langues[0]) return a.langues[0].toLowerCase().slice(0, 2);
  const words = `${a.titre ?? ""} ${a.texte}`.toLowerCase().split(/[^a-zà-ÿ]+/);
  let best = "", top = 1;
  for (const [l, list] of Object.entries(MOTS)) {
    const n = words.filter((w) => list.includes(w)).length;
    if (n > top) { best = l; top = n; }
  }
  return best;
}
function Logo({ page_id, logo, size = 20 }: { page_id: string; logo?: string | null; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- logo de page Facebook externe
  return <img src={logoOf(page_id, logo)} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" className="shrink-0 rounded-full bg-muted object-cover" style={{ width: size, height: size }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />;
}
const post = (body: object) => fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));

export function Library({ slug }: { slug: string }) {
  const saved = useRows(adsVeilleStore).filter((s) => !s.app_slug || s.app_slug === slug);
  const [vue, setVue] = useState<"recherche" | "veille">("recherche");
  return (
    <>
      <div className="flex gap-1">
        <button type="button" className={chip(vue === "recherche")} onClick={() => setVue("recherche")}>Recherche</button>
        <button type="button" className={chip(vue === "veille")} onClick={() => setVue("veille")}>Gardées <span className="font-mono">{saved.length}</span></button>
      </div>
      {vue === "recherche" ? <Recherche slug={slug} saved={saved} /> : <Veille slug={slug} saved={saved} />}
    </>
  );
}

function Recherche({ slug, saved }: { slug: string; saved: AdsVeille[] }) {
  const [q, setQ] = useState("");
  const [pays, setPays] = useState("ALL");
  const [actives, setActives] = useState(true);
  const [tri, setTri] = useState<Tri>("jours");
  const [page, setPage] = useState<string>("");
  const [ads, setAds] = useState<LibAd[] | null>(null);
  const [vis, setVis] = useState<Record<string, Vis> | null>(null);
  const [visBusy, setVisBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [scope, setScope] = useState<{ page_id: string; name: string } | null>(null);
  const [format, setFormat] = useState<"" | "image" | "video">("");
  const [longues, setLongues] = useState(false);
  const [langue, setLangue] = useState("");
  const savedIds = new Set(saved.map((s) => s.id));

  async function run(extra: { page_id?: string; name?: string } = {}) {
    if (!extra.page_id && !q.trim()) return;
    setFormat("");
    setLangue("");
    setBusy(true);
    setPage("");
    setScope(extra.page_id ? { page_id: extra.page_id, name: extra.name ?? "" } : null);
    const res = (await post({ action: "biblio", terms: q, page_id: extra.page_id, pays, actives })) as { ads?: LibAd[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setAds(res.ads ?? []);
    // Les visuels arrivent après, par Apify (plus lent).
    setVis(null);
    setVisBusy(true);
    const v = (await post({ action: "visuels", terms: q, page_id: extra.page_id, pays, actives })) as { pret?: boolean; visuels?: Record<string, Vis>; ads?: LibAd[]; error?: string };
    setVisBusy(false);
    if (v.error) return void toast.error(v.error);
    if (!v.pret) return;
    setVis(v.visuels ?? {});
    // Apify voit aussi les pubs hors d'Europe : on ajoute celles que Meta n'a pas données.
    setAds((cur) => {
      const list = [...(cur ?? [])];
      const known = new Set(list.flatMap((a) => a.ids));
      const byKey = new Map(list.map((a) => [`${a.page_id}|${norm(a.texte).slice(0, 160)}`, a]));
      for (const a of v.ads ?? []) {
        if (known.has(a.id)) continue;
        if (actives && !a.active) continue;
        const g = byKey.get(`${a.page_id}|${norm(a.texte).slice(0, 160)}`);
        if (g) { g.ids.push(a.id); continue; }
        list.push(a);
        byKey.set(`${a.page_id}|${norm(a.texte).slice(0, 160)}`, a);
      }
      return list;
    });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void run();
  }

  const pages = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number; logo?: string | null }>();
    (ads ?? []).forEach((a) => { const p = m.get(a.page_id) ?? { id: a.page_id, name: a.page_name, n: 0, logo: a.logo }; p.n++; p.logo ||= a.logo; m.set(a.page_id, p); });
    const hit = (name: string) => norm(name).includes(norm(q)) ? 1 : 0;
    return [...m.values()].sort((a, b) => hit(b.name) - hit(a.name) || b.n - a.n).slice(0, 14);
  }, [ads, q]);
  const langues = useMemo(() => {
    const m = new Map<string, number>();
    (ads ?? []).forEach((a) => { const l = langOf(a); if (l) m.set(l, (m.get(l) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [ads]);
  const shown = useMemo(() => {
    const fmt = (a: LibAd) => { const m = vis ? a.ids.map((id) => vis[id]).find(Boolean) : null; return m?.video ? "video" : m?.image ? "image" : ""; };
    const list = (ads ?? []).filter((a) => (!page || a.page_id === page) && (!format || fmt(a) === format) && (!longues || a.jours >= 30) && (!langue || langOf(a) === langue));
    const k: Record<Tri, (a: LibAd) => number> = { jours: (a) => a.jours, recent: (a) => new Date(a.debut).getTime(), variantes: (a) => a.variantes, portee: (a) => a.portee ?? 0 };
    // Les pubs de l'annonceur cherché passent devant.
    const hit = (a: LibAd) => (q.trim() && norm(a.page_name).includes(norm(q)) ? 1 : 0);
    const seen = (a: LibAd) => (vis && a.ids.some((id) => vis[id]) ? 1 : 0);
    return [...list].sort((a, b) => hit(b) - hit(a) || seen(b) - seen(a) || k[tri](b) - k[tri](a));
  }, [ads, page, tri, q, vis, format, longues, langue]);

  const visible = shown.slice(0, 120);

  const visOf = (a: LibAd) => (vis ? a.ids.map((id) => vis[id]).find(Boolean) ?? null : null);

  async function keep(a: LibAd, statut: AdsVeille["statut"]) {
    setSaving(a.id);
    const m = visOf(a);
    const res = (await post({ action: "garder", ad: a, statut, app: slug || null, image: m?.image, video: m?.video })) as { error?: string };
    setSaving(null);
    if (res.error) return void toast.error(res.error);
    void adsVeilleStore.load();
    toast(STATUTS[statut][0]);
  }

  return (
    <>
      <Concurrents slug={slug} active={scope?.page_id ?? null} onPick={(c) => void run({ page_id: c.page_id, name: c.nom })} />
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
          {vis && (["", "image", "video"] as const).map((f) => <button key={f || "tous"} type="button" className={chip(format === f)} onClick={() => setFormat(f)}>{f === "" ? "Tous formats" : f === "image" ? "Images" : "Vidéos"}</button>)}
          {langues.length > 0 && (
            <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-8 text-[12.5px]")}>
              <option value="">Toutes langues</option>
              {langues.map(([l, n]) => <option key={l} value={l}>{LANGUES[l] ?? l.toUpperCase()} · {n}</option>)}
            </select>
          )}
          <button type="button" className={chip(longues)} onClick={() => setLongues((v) => !v)}>30 j et +</button>
          <span className="font-mono text-[12px] text-muted-foreground">{shown.length}</span>
          {scope ? (
            <button type="button" className={cn(chip(true), "inline-flex items-center gap-1.5")} onClick={() => { setScope(null); void run(); }}><Logo page_id={scope.page_id} size={16} />{scope.name} ×</button>
          ) : (
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {pages.length > 1 && <button type="button" className={chip(!page)} onClick={() => setPage("")}>Tous</button>}
              {pages.length > 1 && pages.map((p) => <button key={p.id} type="button" className={cn(chip(page === p.id), "inline-flex items-center gap-1.5")} onClick={() => setPage(page === p.id ? "" : p.id)}><Logo page_id={p.id} logo={p.logo} size={16} />{p.name} <span className="font-mono opacity-70">{p.n}</span></button>)}
            </div>
          )}
        </div>
      )}
      {ads && !shown.length && <p className="text-[13px] text-muted-foreground">{visBusy ? "Recherche dans tous les pays…" : "Aucune pub."}</p>}

      <div className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {visible.map((a) => {
          const done = savedIds.has(a.id);
          const m = visOf(a);
          const l = langOf(a);
          return (
            <article key={a.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-card">
              {(m || visBusy) && <Media m={m} loading={visBusy} />}
              <div className="flex flex-1 flex-col gap-1 p-2.5">
                <div className="flex items-center gap-1.5">
                  <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold", a.active ? "bg-good-soft text-good" : "bg-muted text-muted-foreground")}>{a.jours} j</span>
                  {a.variantes > 1 && <span className="font-mono text-[11px] text-muted-foreground">×{a.variantes}</span>}
                  {a.portee ? <span className="font-mono text-[11px] text-muted-foreground">{int(a.portee)} vus</span> : null}
                  {l && <span className="font-mono text-[10.5px] text-faint uppercase">{l}</span>}
                  <a href={`https://www.facebook.com/ads/library/?id=${a.id}`} target="_blank" rel="noreferrer" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Voir chez Meta"><ExternalLink className="size-3.5" /></a>
                </div>
                <button type="button" onClick={() => void run({ page_id: a.page_id, name: a.page_name })} className="flex min-w-0 items-center gap-1.5 text-left text-[12.5px] font-semibold hover:underline"><Logo page_id={a.page_id} logo={a.logo} size={16} /><span className="truncate">{a.page_name}</span></button>
                {a.titre && <p className="line-clamp-1 text-[12px] font-medium">{a.titre}</p>}
                <p className="line-clamp-2 text-[12px] whitespace-pre-line text-muted-foreground">{a.texte}</p>
                <div className="mt-auto flex gap-1.5 pt-1.5">
                  {done ? (
                    <span className="text-[12px] text-muted-foreground">Gardée</span>
                  ) : (
                    <>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "a_recreer")} className={cn(btn, "h-7 flex-1 px-1.5 text-[11.5px]")}><Repeat className="size-3" aria-hidden /> À recréer</button>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "inspiration")} className={cn(btn, "h-7 flex-1 px-1.5 text-[11.5px]")} aria-label="Inspiration"><Bookmark className="size-3" aria-hidden /> Idée</button>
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

type Cand = { page_id: string; nom: string; pubs: number; actives: number; logo: string; likes: number | null; categorie: string | null; exemple: string | null };

/** Les concurrents suivis pour l'app : un clic affiche toutes leurs pubs. */
function Concurrents({ slug, active, onPick }: { slug: string; active: string | null; onPick: (c: { page_id: string; nom: string }) => void }) {
  const me = useMe();
  const mine = useRows(adsConcurrentsStore).filter((c) => c.app_slug === slug);
  // Les concurrents de l'écran Concurrents dont la page Facebook est connue s'ajoutent d'eux-mêmes.
  const fromComp = useRows(competitorsStore)
    .filter((c) => c.app_slug === slug)
    .map((c) => (c as unknown as { ads?: AdsInfo | null; name: string }))
    .filter((c) => c.ads?.page)
    .map((c) => ({ id: `c-${c.ads!.page!.id}`, page_id: c.ads!.page!.id, nom: c.name.split(/\s[-–:|]\s|:\s/)[0], logo: null as string | null, manuel: false }));
  const list = [...mine.map((c) => ({ id: c.id, page_id: c.page_id, nom: c.nom, logo: c.logo, manuel: true })), ...fromComp].filter((c, i, all) => all.findIndex((x) => x.page_id === c.page_id) === i);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function find(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const res = (await post({ action: "pages", terms: name })) as { pages?: Cand[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setCands(res.pages ?? []);
  }
  function add(c: Cand) {
    void adsConcurrentsStore.insert({ id: newId(), app_slug: slug, nom: c.nom, page_id: c.page_id, logo: c.logo, likes: c.likes, created_by: me.short, created_at: new Date().toISOString() });
    setAdding(false); setName(""); setCands(null);
    onPick(c);
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {list.map((c) => (
          <span key={c.id} className={cn(chip(active === c.page_id), "group inline-flex h-8 items-center gap-1.5 pr-1 pl-1")}>
            <button type="button" onClick={() => onPick(c)} className="inline-flex items-center gap-1.5"><Logo page_id={c.page_id} logo={c.logo} size={20} />{c.nom}</button>
            {c.manuel && <button type="button" aria-label={`Retirer ${c.nom}`} onClick={() => void adsConcurrentsStore.remove(c.id)} className="opacity-0 transition-opacity duration-100 group-hover:opacity-60 hover:opacity-100"><X className="size-3" /></button>}
          </span>
        ))}
        <button type="button" onClick={() => setAdding((v) => !v)} className={cn(chip(adding), "inline-flex items-center gap-1")}><Plus className="size-3" aria-hidden /> Concurrent</button>
      </div>
      {adding && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
          <form onSubmit={find} className="flex gap-2">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du concurrent" aria-label="Nom du concurrent" className={cn(field, "h-9 flex-1")} />
            <button type="submit" disabled={busy || !name.trim()} className={btnMain}>{busy ? "…" : "Trouver"}</button>
          </form>
          {busy && <p className="text-[12.5px] text-muted-foreground">Recherche des pages… (environ 1 min)</p>}
          {cands && !cands.length && <p className="text-[12.5px] text-muted-foreground">Aucune page à ce nom avec des pubs.</p>}
          {cands && cands.length > 0 && (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {cands.map((c) => (
                <div key={c.page_id} className="flex items-center gap-2.5 rounded-lg border border-line p-2">
                  <Logo page_id={c.page_id} logo={c.logo} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{c.nom}</p>
                    <p className="truncate text-[11.5px] text-muted-foreground">{[c.categorie, c.likes ? `${int(c.likes)} fans` : null, `${c.pubs} pubs`].filter(Boolean).join(" · ")}</p>
                    {c.exemple && <p className="truncate text-[11.5px] text-faint">{c.exemple}</p>}
                  </div>
                  <a href={`https://www.facebook.com/${c.page_id}`} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground" aria-label="Voir la page"><ExternalLink className="size-3.5" /></a>
                  <button type="button" onClick={() => add(c)} className={cn(btnMain, "h-7 px-2.5 text-[12px]")}>Choisir</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Media({ m, loading }: { m: Vis | null; loading: boolean }) {
  if (m?.video) return <video src={m.video} poster={m.image ?? undefined} controls preload="none" className="aspect-[4/5] w-full bg-muted object-contain" />;
  // eslint-disable-next-line @next/next/no-img-element -- visuel Meta externe
  if (m?.image) return <img src={m.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/5] w-full bg-muted object-contain" />;
  return <div className={cn("aspect-[4/5] w-full bg-muted", loading && "animate-pulse")} />;
}

function Visual({ src, onFile }: { src?: string; onFile: (f: File) => void }) {
  return (
    <label className="group relative grid aspect-[4/5] w-full cursor-pointer place-items-center bg-muted text-muted-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element -- capture privée, URL signée */}
      {src ? <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-contain" /> : <span className="inline-flex items-center gap-1.5 text-[12px]"><Upload className="size-3.5" aria-hidden /> Ajouter la capture</span>}
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </label>
  );
}

function Veille({ slug, saved }: { slug: string; saved: AdsVeille[] }) {
  const me = useMe();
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
  async function attach(s: AdsVeille, file: File) {
    const path = `veille/${s.id}-${newId()}.${file.type.includes("png") ? "png" : "jpg"}`;
    const { error } = await supabaseBrowser().storage.from("creas").upload(path, file, { contentType: file.type, upsert: true });
    if (error) return void toast.error(error.message);
    if (s.fichier) void supabaseBrowser().storage.from("creas").remove([s.fichier]);
    setUrls((u) => { const n = { ...u }; delete n[s.id]; return n; });
    set(s, { fichier: path });
  }
  /** Crée la créa à faire dans l'onglet Créas, avec la pub d'origine en modèle. */
  async function recreate(s: AdsVeille) {
    const id = newId();
    let fichier: string | null = null;
    if (s.fichier) {
      const to = `${slug}/${id}-modele.${s.fichier.split(".").pop() ?? "jpg"}`;
      const { error } = await supabaseBrowser().storage.from("creas").copy(s.fichier, to);
      if (!error) fichier = to;
    }
    const now = new Date().toISOString();
    await adsCreasStore.insert({ id, app_slug: slug, titre: `D'après ${s.page_name ?? "une pub"}`, fichier, type: "image", accroche: s.titre, angle: null, format: null, statut: "idee", ad_id: null, notes: [s.notes, `Modèle : https://www.facebook.com/ads/library/?id=${s.id}`].filter(Boolean).join("\n"), sort_order: 0, created_by: me.short, created_at: now, updated_at: now });
    set(s, { statut: "recree" });
    toast("Créa ajoutée dans Créas");
  }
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
            <Visual src={urls[s.id] || undefined} onFile={(f) => void attach(s, f)} />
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
              <div className="mt-auto flex gap-1.5">
                <select value={s.statut} aria-label="Statut" onChange={(e) => set(s, { statut: e.target.value as AdsVeille["statut"] })} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-transparent px-1.5 text-[12px] outline-none">
                  {(Object.keys(STATUTS) as AdsVeille["statut"][]).map((k) => <option key={k} value={k}>{STATUTS[k][0]}</option>)}
                </select>
                {s.statut !== "recree" && <button type="button" onClick={() => void recreate(s)} className={cn(btn, "h-7 px-2 text-[12px]")}><Sparkles className="size-3" aria-hidden /> Créer la créa</button>}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
