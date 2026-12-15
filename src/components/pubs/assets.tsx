"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, Download, GripVertical, Pause, Play, Plus, Search, Star, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { btn, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { DemosFilmees } from "@/components/pubs/generator";
import { FormatSelect, useFormats } from "@/components/pubs/library";
import { Recorder } from "@/components/pubs/recorder";
import { adsAssetsStore, genCreasStore } from "@/lib/data";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsAsset } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer, demander } from "@/lib/dialogue";

const BUCKET = "creas";
type Onglet = "son" | "video" | "image" | "demos";
const ONGLETS: [Onglet, string][] = [["son", "Sons"], ["video", "Vidéos"], ["image", "Images"], ["demos", "Démos de l'app"]];
/** Les catégories proposées : ce sont des tags, lus par l'IA quand elle choisit une musique ou un plan. */
const CATEGORIES: Record<AdsAsset["type"], string[]> = {
  son: ["tendance", "émotion", "énergie", "calme", "piano", "hip-hop", "électro", "classique", "pop", "suspense", "voix"],
  video: ["démo écran", "démo filmée", "réaction", "ugc", "b-roll", "fond"],
  image: ["tableau", "photo", "capture", "fond", "réaction"],
};
// Tags techniques, posés par les imports : jamais montrés comme catégories.
const TECH = new Set(["musique", "musopen", "concurrent", "favori", "rejete", "extrait-remplace", "muet", "a-valider", "enregistrement", "fil", "filmee", "doublon-fichier-absent"]);
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const kindOf = (f: File): AdsAsset["type"] | null => (f.type.startsWith("image/") ? "image" : f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "son" : null);
const size = (n: number | null) => (n == null ? "" : n > 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo` : `${Math.round(n / 1e3)} Ko`);
const mmss = (s?: number) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
type Meta = { onde?: number[]; secondes?: number; licence?: string };
const metaOf = (a: AdsAsset) => (a.meta ?? {}) as Meta;
const hasTag = (a: AdsAsset, t: string) => a.tags.includes(t);
const toggleTag = (a: AdsAsset, t: string, on?: boolean) => {
  const has = hasTag(a, t);
  const want = on ?? !has;
  if (want === has) return;
  // Favori et à éviter s'excluent.
  const opp = t === "favori" ? "rejete" : t === "rejete" ? "favori" : null;
  void adsAssetsStore.update(a.id, { tags: want ? [...a.tags.filter((x) => x !== opp), t] : a.tags.filter((x) => x !== t) });
};
const categoriesOf = (a: AdsAsset) => a.tags.filter((t) => !TECH.has(t));
const MIME = "application/x-qg-asset";
/** Glisser un asset sur une catégorie (ou Favoris / À éviter) la lui ajoute. */
const glisser = (a: AdsAsset) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(MIME, a.id); e.dataTransfer.effectAllowed = "copy"; },
});

/** Les assets des pubs : sons, vidéos, images et démos de l'app, triés à la main. L'IA suit ce tri (catégories, favoris, à éviter). */
export function Assets({ slug }: { slug: string }) {
  const me = useMe();
  const all = useRows(adsAssetsStore);
  const creas = useRows(genCreasStore);
  const [onglet, setOnglet] = useState<Onglet>("son");
  const [portee, setPortee] = useState<"tout" | "app" | "commun">("tout");
  const [cat, setCat] = useState("");
  const [avis, setAvis] = useState<"" | "favori" | "rejete" | "a-trier">("");
  const [fmt, setFmt] = useState("");
  const [tri, setTri] = useState<"recent" | "nom" | "usage" | "duree">("recent");
  const formats = useFormats();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [nb, setNb] = useState(80);
  const [cible, setCible] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const type = onglet === "demos" ? null : onglet;

  // Utilisation de chaque son : créas faites avec, et créas gardées.
  const usage = useMemo(() => {
    const m = new Map<string, { n: number; gardees: number }>();
    for (const c of creas) {
      if (!c.musique || c.statut === "jetee") continue;
      const u = m.get(c.musique) ?? { n: 0, gardees: 0 };
      u.n++;
      if (c.statut === "gardee") u.gardees++;
      m.set(c.musique, u);
    }
    return m;
  }, [creas]);

  const scope = all.filter((a) => a.type === type && (portee === "tout" ? a.app_slug === slug || !a.app_slug : portee === "app" ? a.app_slug === slug : !a.app_slug));
  const count = (t: string) => scope.filter((a) => hasTag(a, t)).length;
  // Les catégories utilisées, les plus fréquentes d'abord ; la langue et le ratio ne sont pas des catégories.
  const cats = [...new Set([...scope.flatMap(categoriesOf), ...(type ? CATEGORIES[type] : [])])].filter((t) => !/^(\d+:\d+|[a-z]{2}(-[A-Z]{2})?)$/.test(t)).sort((x, y) => count(y) - count(x) || x.localeCompare(y, "fr"));
  /** Un asset déposé sur une puce : il reçoit la catégorie (ou l'avis). */
  function deposer(e: React.DragEvent, t: string | null) {
    e.preventDefault();
    setCible(null);
    const a = all.find((x) => x.id === e.dataTransfer.getData(MIME));
    if (!a) return;
    const ajouter = (v: string) => {
      v = v.trim().toLowerCase();
      if (!v) return;
      if (v === "favori" || v === "rejete") toggleTag(a, v, true);
      else if (!a.tags.includes(v)) void adsAssetsStore.update(a.id, { tags: [...a.tags, v] });
      toast(`« ${a.nom} » → ${v === "favori" ? "Favoris" : v === "rejete" ? "À éviter" : v}`);
    };
    if (t) ajouter(t);
    else void demander("Nouvelle catégorie").then((v) => v && ajouter(v));
  }
  const zone = (t: string | null) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(MIME)) { e.preventDefault(); setCible(t ?? "__nouvelle"); } },
    onDragLeave: () => setCible(null),
    onDrop: (e: React.DragEvent) => deposer(e, t),
  });
  const survol = (t: string) => cible === t && "border-now bg-now/15 text-foreground ring-2 ring-now/40";
  const list = scope
    .filter((a) => (!cat || hasTag(a, cat)) && (!fmt || (a.formats ?? []).includes(fmt)))
    .filter((a) => (avis === "a-trier" ? !categoriesOf(a).length : avis ? hasTag(a, avis) : true))
    .filter((a) => !q.trim() || norm([a.nom, ...a.tags, a.source ?? ""].join(" ")).includes(norm(q.trim())))
    .sort((a, b) => {
      if (tri === "nom") return a.nom.localeCompare(b.nom, "fr");
      if (tri === "usage") return (usage.get(b.id)?.n ?? 0) - (usage.get(a.id)?.n ?? 0);
      if (tri === "duree") return (metaOf(b).secondes ?? 0) - (metaOf(a).secondes ?? 0);
      return b.created_at.localeCompare(a.created_at);
    });
  const shown = list.slice(0, nb);

  useEffect(() => {
    const missing = shown.filter((a) => !(a.id in urls)).slice(0, 80);
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().storage.from(BUCKET).createSignedUrls(missing.map((a) => a.fichier), 3600).then(({ data }) => {
      if (alive) setUrls((u) => ({ ...u, ...Object.fromEntries(missing.map((a, i) => [a.id, data?.[i]?.signedUrl ?? ""])) }));
    });
    return () => { alive = false; };
  }, [shown, urls]);

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const kind = kindOf(file);
      if (!kind) { toast.error(`${file.name} : image, vidéo ou son uniquement`); continue; }
      setBusy((n) => n + 1);
      const id = newId();
      const commun = portee === "commun" || (portee === "tout" && kind === "son");
      const path = `assets/${commun ? "commun" : slug}/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const { error } = await supabaseBrowser().storage.from(BUCKET).upload(path, file, { contentType: file.type });
      if (error) toast.error(`${file.name} : ${error.message}`);
      else {
        await adsAssetsStore.insert({ id, app_slug: commun ? null : slug, type: kind, nom: file.name.replace(/\.[^.]+$/, ""), fichier: path, taille: file.size, tags: [...(kind === "son" ? ["musique"] : []), ...(cat ? [cat] : [])], formats: fmt ? [fmt] : [], created_by: me.short, created_at: new Date().toISOString() });
        if (kind !== onglet) setOnglet(kind);
      }
      setBusy((n) => n - 1);
    }
  }
  async function remove(a: AdsAsset) {
    const u = usage.get(a.id)?.n ?? 0;
    if (!(await confirmer(`Supprimer « ${a.nom} » ?${u ? ` Il sert dans ${u} créa${u > 1 ? "s" : ""}.` : ""}`))) return;
    await supabaseBrowser().storage.from(BUCKET).remove([a.fichier]);
    void adsAssetsStore.remove(a.id);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        {ONGLETS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setOnglet(k); setCat(""); setAvis(""); setFmt(""); setNb(80); }} className={cn("h-8 rounded-md px-3 text-[13px] font-medium transition-colors duration-100", onglet === k ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
            {l} {k !== "demos" && <span className="font-mono text-[11px] opacity-70">{all.filter((a) => a.type === k && (a.app_slug === slug || !a.app_slug)).length}</span>}
          </button>
        ))}
      </div>

      {onglet === "demos" ? (
        <>
          <Recorder slug={slug} />
          <DemosFilmees slug={slug} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un nom, une catégorie" aria-label="Chercher" className={cn(field, "h-8 w-full pl-8")} />
            </label>
            <select value={portee} onChange={(e) => setPortee(e.target.value as typeof portee)} aria-label="Portée" className={cn(field, "h-8 text-[12.5px]")}>
              <option value="tout">Cette app + communs</option>
              <option value="app">Cette app seulement</option>
              <option value="commun">Communs à toutes</option>
            </select>
            <select value={tri} onChange={(e) => setTri(e.target.value as typeof tri)} aria-label="Trier" className={cn(field, "h-8 text-[12.5px]")}>
              <option value="recent">Plus récents</option>
              <option value="nom">Nom</option>
              <option value="usage">Plus utilisés</option>
              {onglet === "son" && <option value="duree">Plus longs</option>}
            </select>
            {onglet !== "son" && (
              <select value={fmt} onChange={(e) => setFmt(e.target.value)} aria-label="Format" className={cn(field, "h-8 text-[12.5px]")}>
                <option value="">Tous formats</option>
                {formats.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
              </select>
            )}
            <input ref={input} type="file" multiple accept={onglet === "son" ? "audio/*" : onglet === "video" ? "video/*" : "image/*"} className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
            <button type="button" onClick={() => input.current?.click()} disabled={busy > 0} className={btn}><Upload className="size-3.5" aria-hidden /> {busy ? `Envoi… ${busy}` : "Ajouter"}</button>
          </div>

          <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-1 rounded-xl bg-background/85 px-1 py-1.5 backdrop-blur">
            <button type="button" className={chip(!avis)} onClick={() => setAvis("")}>Tous</button>
            <button type="button" {...zone("favori")} className={cn(chip(avis === "favori"), survol("favori"))} onClick={() => setAvis(avis === "favori" ? "" : "favori")}><Star className="mr-1 inline size-3" aria-hidden />Favoris <span className="font-mono opacity-70">{count("favori")}</span></button>
            <button type="button" {...zone("rejete")} className={cn(chip(avis === "rejete"), survol("rejete"))} onClick={() => setAvis(avis === "rejete" ? "" : "rejete")}><Ban className="mr-1 inline size-3" aria-hidden />À éviter <span className="font-mono opacity-70">{count("rejete")}</span></button>
            <button type="button" className={chip(avis === "a-trier")} onClick={() => setAvis(avis === "a-trier" ? "" : "a-trier")}>À trier <span className="font-mono opacity-70">{scope.filter((a) => !categoriesOf(a).length).length}</span></button>
            <span className="mx-1 h-4 w-px bg-line" aria-hidden />
            {cats.map((t) => <button key={t} type="button" {...zone(t)} className={cn(chip(cat === t), !count(t) && cat !== t && "opacity-60", survol(t))} onClick={() => setCat(cat === t ? "" : t)}>{t} <span className="font-mono opacity-70">{count(t)}</span></button>)}
            <span {...zone(null)} className={cn("inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-dashed border-line px-2 text-[12px] text-muted-foreground", survol("__nouvelle"))}><Plus className="size-3" aria-hidden />Nouvelle catégorie</span>
            <span className="ml-auto hidden text-[11px] text-faint lg:inline">Glisse un élément sur une catégorie pour la lui ajouter</span>
          </div>

          <div className="flex items-center justify-between text-[12px] text-muted-foreground">
            <span><span className="font-mono">{list.length}</span> {onglet === "son" ? "sons" : onglet === "video" ? "vidéos" : "images"}</span>
            {(q || cat || avis || fmt) && <button type="button" onClick={() => { setQ(""); setCat(""); setAvis(""); setFmt(""); }} className="hover:text-foreground">Effacer les filtres</button>}
          </div>

          {!list.length && <p className="py-8 text-center text-[13px] text-muted-foreground">Rien ici.</p>}
          {onglet === "son" ? (
            <Sons list={shown} urls={urls} usage={usage} cats={CATEGORIES.son} onRemove={remove} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {shown.map((a) => <Carte key={a.id} a={a} url={urls[a.id]} formats={formats} cats={CATEGORIES[a.type]} onRemove={() => void remove(a)} />)}
            </div>
          )}
          {list.length > nb && <button type="button" onClick={() => setNb((n) => n + 80)} className={cn(btn, "self-center")}>Voir plus · {list.length - nb}</button>}
        </>
      )}
    </div>
  );
}

/** Les catégories d'un asset : un clic en retire une, « + » en ajoute une (proposée ou nouvelle). */
function Categories({ a, cats }: { a: AdsAsset; cats: string[] }) {
  const [ajout, setAjout] = useState(false);
  const mine = categoriesOf(a);
  const add = (t: string) => { const v = t.trim().toLowerCase(); if (v && !a.tags.includes(v)) void adsAssetsStore.update(a.id, { tags: [...a.tags, v] }); setAjout(false); };
  return (
    <div className="flex flex-wrap items-center gap-1">
      {mine.map((t) => <button key={t} type="button" onClick={() => void adsAssetsStore.update(a.id, { tags: a.tags.filter((x) => x !== t) })} className="group/c inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium" title="Retirer">{t}<X className="size-2.5 opacity-0 group-hover/c:opacity-60" aria-hidden /></button>)}
      {ajout ? (
        <select autoFocus defaultValue="" onBlur={() => setAjout(false)} onChange={(e) => { if (e.target.value === "__autre") { void demander("Nouvelle catégorie").then((v) => (v ? add(v) : setAjout(false))); } else add(e.target.value); }} aria-label="Ajouter une catégorie" className={cn(field, "h-6 text-[11px]")}>
          <option value="" disabled>Catégorie…</option>
          {cats.filter((c) => !mine.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
          <option value="__autre">Autre…</option>
        </select>
      ) : (
        <button type="button" onClick={() => setAjout(true)} className="inline-flex h-5 items-center rounded border border-dashed border-line px-1 text-[11px] text-muted-foreground hover:text-foreground" aria-label="Ajouter une catégorie"><Plus className="size-3" aria-hidden />{!mine.length && <span className="ml-0.5">catégorie</span>}</button>
      )}
    </div>
  );
}

function Avis({ a }: { a: AdsAsset }) {
  return (
    <span className="flex items-center gap-0.5">
      <button type="button" onClick={() => toggleTag(a, "favori")} className={cn("rounded p-1 transition-colors duration-100", hasTag(a, "favori") ? "text-now" : "text-muted-foreground hover:text-foreground")} aria-label="Favori" aria-pressed={hasTag(a, "favori")} title="Favori : l'IA le prend en priorité"><Star className={cn("size-3.5", hasTag(a, "favori") && "fill-current")} /></button>
      <button type="button" onClick={() => toggleTag(a, "rejete")} className={cn("rounded p-1 transition-colors duration-100", hasTag(a, "rejete") ? "text-bad" : "text-muted-foreground hover:text-foreground")} aria-label="À éviter" aria-pressed={hasTag(a, "rejete")} title="À éviter : l'IA ne le prend plus"><Ban className="size-3.5" /></button>
    </span>
  );
}

/** Une vidéo ou une image : aperçu, nom, catégories, formats, avis. */
function Carte({ a, url, formats, cats, onRemove }: { a: AdsAsset; url?: string; formats: ReturnType<typeof useFormats>; cats: string[]; onRemove: () => void }) {
  return (
    <article {...glisser(a)} className={cn("group flex cursor-grab flex-col overflow-hidden rounded-2xl border border-line bg-card active:cursor-grabbing", hasTag(a, "rejete") && "opacity-55")}>
      {a.type === "video" ? (
        url ? <video src={url} muted playsInline preload="metadata" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} className="aspect-[3/4] w-full bg-muted object-cover" /> : <div className="aspect-[3/4] bg-muted" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- fichier privé, URL signée
        url ? <img src={url} alt="" loading="lazy" className="aspect-[3/4] w-full bg-muted object-cover" /> : <div className="aspect-[3/4] bg-muted" />
      )}
      <div className="flex flex-col gap-1.5 p-2.5">
        <div className="flex items-center gap-1">
          <input defaultValue={a.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== a.nom && void adsAssetsStore.update(a.id, { nom: e.target.value.trim() })} aria-label="Nom" className="min-w-0 flex-1 truncate bg-transparent text-[12.5px] font-medium outline-none" />
          <Avis a={a} />
        </div>
        <Categories a={a} cats={cats} />
        <div className="flex flex-wrap gap-1">
          {(a.formats ?? []).map((f) => <button key={f} type="button" onClick={() => void adsAssetsStore.update(a.id, { formats: a.formats.filter((x) => x !== f) })} className="rounded border border-line px-1.5 py-0.5 text-[10.5px] hover:line-through" title="Retirer">{formats.find((x) => x.id === f)?.nom ?? f}</button>)}
        </div>
        <FormatSelect value={null} formats={formats.filter((f) => !(a.formats ?? []).includes(f.id))} onChange={(v) => v && void adsAssetsStore.update(a.id, { formats: [...(a.formats ?? []), v] })} className="w-full" />
        <div className="flex items-center gap-2 font-mono text-[10.5px] text-faint">
          <span>{size(a.taille)}</span>
          <span className="flex-1" />
          {url && <a href={url} download={a.nom} className="hover:text-foreground" aria-label="Télécharger"><Download className="size-3.5" /></a>}
          <button type="button" onClick={onRemove} className="opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad" aria-label="Supprimer"><Trash2 className="size-3.5" /></button>
        </div>
      </div>
    </article>
  );
}

/** La bibliothèque de sons : une ligne par son, lecture en un clic, forme d'onde, durée, catégories, utilisation. */
function Sons({ list, urls, usage, cats, onRemove }: { list: AdsAsset[]; urls: Record<string, string>; usage: Map<string, { n: number; gardees: number }>; cats: string[]; onRemove: (a: AdsAsset) => void }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [joue, setJoue] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  useEffect(() => () => audio.current?.pause(), []);

  function jouer(a: AdsAsset, depuis?: number) {
    const url = urls[a.id];
    if (!url) return;
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.ontimeupdate = () => setPos(audio.current && audio.current.duration ? audio.current.currentTime / audio.current.duration : 0);
      audio.current.onended = () => setJoue(null);
    }
    const el = audio.current;
    if (joue === a.id && depuis == null) { el.pause(); setJoue(null); return; }
    if (joue !== a.id) { el.src = url; setPos(0); }
    el.onloadedmetadata = () => { if (depuis != null && el.duration) el.currentTime = depuis * el.duration; };
    if (depuis != null && el.duration && joue === a.id) el.currentTime = depuis * el.duration;
    void el.play().then(() => setJoue(a.id)).catch(() => toast.error("Lecture impossible"));
    if (!metaOf(a).onde) void analyser(a, url);
  }

  return (
    <div className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
      {list.map((a) => {
        const m = metaOf(a);
        const u = usage.get(a.id);
        const on = joue === a.id;
        return (
          <div key={a.id} {...glisser(a)} className={cn("group grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 sm:grid-cols-[auto_auto_minmax(0,14rem)_minmax(0,1fr)_auto]", hasTag(a, "rejete") && "opacity-55")}>
            <GripVertical className="-mr-2 size-3.5 cursor-grab text-faint opacity-0 group-hover:opacity-100" aria-hidden />
            <button type="button" onClick={() => jouer(a)} disabled={!urls[a.id]} className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors duration-100", on ? "border-now bg-now text-white" : "border-line hover:border-foreground")} aria-label={on ? "Pause" : "Écouter"}>
              {on ? <Pause className="size-3.5" /> : <Play className="ml-0.5 size-3.5" />}
            </button>
            <div className="flex min-w-0 flex-col gap-1">
              <input defaultValue={a.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== a.nom && void adsAssetsStore.update(a.id, { nom: e.target.value.trim() })} aria-label="Nom" className="min-w-0 truncate bg-transparent text-[13px] font-medium outline-none" />
              <Categories a={a} cats={cats} />
              <Morceau a={a} />
            </div>
            <Onde peaks={m.onde} pos={on ? pos : 0} actif={on} onSeek={(x) => jouer(a, x)} className="col-span-4 sm:col-span-1" />
            <div className="col-start-4 row-start-1 flex items-center gap-2 sm:col-start-5">
              <span className="hidden w-24 flex-col items-end text-[11px] leading-tight text-muted-foreground sm:flex">
                <span className="font-mono">{mmss(m.secondes)}</span>
                <span>{u ? `${u.n} créa${u.n > 1 ? "s" : ""}${u.gardees ? ` · ${u.gardees} gardée${u.gardees > 1 ? "s" : ""}` : ""}` : "jamais utilisé"}</span>
              </span>
              {a.licence && /vérifier/i.test(a.licence) && <span className="hidden rounded bg-warn/15 px-1.5 py-0.5 text-[10.5px] font-medium text-warn md:inline" title={a.licence}>Droits ?</span>}
              <Avis a={a} />
              {urls[a.id] && <a href={urls[a.id]} download={a.nom} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Télécharger"><Download className="size-3.5" /></a>}
              <button type="button" onClick={() => onRemove(a)} className="p-1 text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad" aria-label="Supprimer"><Trash2 className="size-3.5" /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Forme d'onde (64 barres) ; un clic place la lecture à cet endroit. */
function Onde({ peaks, pos, actif, onSeek, className }: { peaks?: number[]; pos: number; actif: boolean; onSeek: (x: number) => void; className?: string }) {
  const bars = peaks?.length ? peaks : Array.from({ length: 64 }, () => 0.12);
  return (
    <button type="button" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); }} className={cn("flex h-8 w-full items-center gap-[2px]", className)} aria-label="Placer la lecture">
      {bars.map((p, i) => <span key={i} className={cn("flex-1 rounded-full transition-colors duration-100", actif && i / bars.length <= pos ? "bg-now" : peaks ? "bg-foreground/25" : "bg-foreground/10")} style={{ height: `${Math.max(8, p * 100)}%` }} />)}
    </button>
  );
}

const analyses = new Set<string>();
/** Au premier passage, la forme d'onde et la durée sont calculées dans le navigateur et gardées dans l'asset. */
async function analyser(a: AdsAsset, url: string) {
  if (analyses.has(a.id)) return;
  analyses.add(a.id);
  try {
    const buf = await fetch(url).then((r) => r.arrayBuffer());
    const ctx = new AudioContext();
    const audio = await ctx.decodeAudioData(buf);
    void ctx.close();
    const ch = audio.getChannelData(0);
    const n = 64, step = Math.floor(ch.length / n);
    const raw = Array.from({ length: n }, (_, i) => { let m = 0; for (let j = i * step; j < (i + 1) * step; j += 32) m = Math.max(m, Math.abs(ch[j])); return m; });
    const max = Math.max(...raw, 0.01);
    const onde = raw.map((x) => Math.round((x / max) * 100) / 100);
    void adsAssetsStore.update(a.id, { meta: { ...(a.meta ?? {}), onde, secondes: Math.round(audio.duration * 10) / 10 } });
  } catch { /* son illisible : pas d'onde */ }
}
/** Le morceau reconnu par l'IA dans un son, et l'original libre de droits s'il a été retrouvé. */
function Morceau({ a }: { a: AdsAsset }) {
  const [busy, setBusy] = useState(false);
  const meta = (a.meta ?? {}) as { morceau?: { reconnu: boolean; titre: string; compositeur: string; genre: string }; original_id?: string; original_raison?: string; morceau_erreur?: string; extrait_id?: string };
  async function identifier() {
    setBusy(true);
    const r = (await fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "identifier_son", id: a.id }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as { ok?: boolean; raison?: string; error?: string };
    setBusy(false);
    if (r.error) toast.error(r.error);
    else if (r.ok) toast.success("Original trouvé et ajouté aux sons");
    else if (r.raison) toast(r.raison);
    void adsAssetsStore.load();
  }
  if (meta.extrait_id) return <span className="text-[11px] text-good">Original entier, libre de droits</span>;
  const m = meta.morceau;
  return (
    <div className="flex flex-wrap gap-x-2 text-[11px]">
      {m && <span className="truncate" title={m.genre}>{m.reconnu ? `${m.titre} · ${m.compositeur}` : `Non reconnu · ${m.genre}`}</span>}
      {meta.original_id ? <span className="text-good">Remplacé par l&apos;original</span> : meta.original_raison ? <span className="text-muted-foreground">{meta.original_raison}</span> : null}
      {!meta.original_id && <button type="button" disabled={busy} onClick={() => void identifier()} className="self-start text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{busy ? "Écoute…" : m ? "Réécouter" : "Retrouver le morceau"}</button>}
    </div>
  );
}
