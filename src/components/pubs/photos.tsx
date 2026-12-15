"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Link2, Plus, Sparkles, Trash2, Upload, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useSigned } from "@/components/pubs/signed";
import { adsAssetsStore, adsImageCatsStore } from "@/lib/data";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsAsset, AdsImageCat } from "@/lib/types";
import { cn } from "@/lib/utils";

const post = (body: object) => fetch("/api/pubs/images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const USAGE: Record<AdsImageCat["usage"], string> = { ads: "Pour les ads", montage: "Pour les montages", "les-deux": "Ads et montages" };
const slugify = (v: string) => v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const meta = (a: AdsAsset) => (a.meta ?? {}) as { statut?: string; exemple?: boolean; lien?: string | null; auteur?: string | null };

/** Bibliothèque photo : des catégories, des exemples, et des photos Pinterest du même style proposées par l'IA. */
export function Photos() {
  const me = useMe();
  const cats = useRows(adsImageCatsStore).sort((a, b) => a.sort_order - b.sort_order || a.nom.localeCompare(b.nom));
  const photos = useRows(adsAssetsStore).filter((a) => a.type === "image" || a.type === "video");
  const [sel, setSel] = useState("");
  const cat = cats.find((c) => c.id === sel) ?? cats[0];
  const inCat = cat ? photos.filter((p) => p.tags.includes(cat.id)) : [];
  const proposees = inCat.filter((p) => meta(p).statut === "proposee");
  const gardees = inCat.filter((p) => meta(p).statut !== "proposee").sort((a, b) => Number(Boolean(meta(b).exemple)) - Number(Boolean(meta(a).exemple)) || b.created_at.localeCompare(a.created_at));
  const [vue, setVue] = useState<"gardees" | "proposees">("gardees");
  // Sous-catégories : les autres étiquettes des fichiers de la catégorie (femme, homme, émotion…).
  const [sous, setSous] = useState<string | null>(null);
  const sousTags = [...new Set(inCat.flatMap((p) => p.tags))].filter((t) => t !== cat?.id && t !== "ia").sort();
  const shown = (vue === "proposees" ? proposees : gardees).filter((p) => !sous || p.tags.includes(sous));
  const urls = useSigned(shown.map((p) => p.fichier));
  const [busy, setBusy] = useState<string | null>(null);
  const [liens, setLiens] = useState<string | null>(null);
  const [nouvelle, setNouvelle] = useState<string | null>(null);
  const [n, setN] = useState(20);
  const [ia, setIa] = useState<string | null>(null);
  const [nIa, setNIa] = useState(4);
  const [styleIa, setStyleIa] = useState(true);
  const [video, setVideo] = useState(false);
  // Les vidéos Veo en cours (une à trois minutes chacune) : le serveur les suit, la page demande où ça en est.
  const [enCours, setEnCours] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let stop = false;
    const t = setTimeout(async () => {
      const r = (await post({ action: "video_suivre" })) as { restants?: number; pretes?: number; echecs?: number; error?: string };
      if (stop) return;
      if (r.error) { setEnCours(0); return; }
      if (r.pretes) { toast(`${r.pretes} vidéo${r.pretes > 1 ? "s" : ""} prête${r.pretes > 1 ? "s" : ""} · à garder ou jeter`); void adsAssetsStore.load(); }
      if (r.echecs) toast.error(`${r.echecs} vidéo${r.echecs > 1 ? "s" : ""} refusée${r.echecs > 1 ? "s" : ""} par Veo`);
      setEnCours(r.restants ?? 0);
      if (r.restants) setTick((x) => x + 1);
    }, tick ? 12_000 : 300);
    return () => { stop = true; clearTimeout(t); };
  }, [tick]);
  async function lancerVideos() {
    if (!cat || !ia?.trim()) return;
    setBusy("video");
    const r = (await post({ action: "video_lancer", categorie: cat.id, prompt: ia, n: nIa })) as { ops?: object[]; error?: string };
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    setEnCours((x) => x + (r.ops?.length ?? 0));
    setTick((x) => x + 1);
    setVue("proposees");
    toast(`${r.ops?.length ?? 0} vidéo${(r.ops?.length ?? 0) > 1 ? "s" : ""} en tournage · 1 à 3 min`);
  }
  const input = useRef<HTMLInputElement>(null);

  async function run(action: string, extra: object, done: (r: Record<string, number>) => string) {
    if (!cat) return;
    setBusy(action);
    const r = (await post({ action, categorie: cat.id, ...extra })) as Record<string, number> & { error?: string };
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    toast(done(r));
    void adsAssetsStore.load();
    void adsImageCatsStore.load();
  }
  async function addCat(nom: string) {
    const id = slugify(nom) || newId();
    if (cats.some((c) => c.id === id)) return void toast.error("Cette catégorie existe déjà.");
    await adsImageCatsStore.insert({ id, nom: nom.trim(), usage: "les-deux", description: null, recherches: [], sort_order: cats.length, created_by: me.short, created_at: new Date().toISOString() });
    setSel(id);
    setNouvelle(null);
  }
  async function upload(files: FileList | null) {
    if (!cat) return;
    for (const file of Array.from(files ?? []).filter((f) => f.type.startsWith("image/"))) {
      setBusy("upload");
      const id = newId();
      const path = `assets/commun/photos/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const { error } = await supabaseBrowser().storage.from("creas").upload(path, file, { contentType: file.type });
      if (error) toast.error(`${file.name} : ${error.message}`);
      else await adsAssetsStore.insert({ id, app_slug: null, type: "image", nom: file.name.replace(/\.[^.]+$/, ""), fichier: path, taille: file.size, tags: [cat.id], formats: [], source: null, licence: null, meta: { exemple: true }, created_by: me.short, created_at: new Date().toISOString() });
    }
    setBusy(null);
  }
  async function remove(p: AdsAsset) {
    const rest = p.tags.filter((t) => t !== cat?.id);
    if (rest.length) return void adsAssetsStore.update(p.id, { tags: rest });
    await supabaseBrowser().storage.from("creas").remove([p.fichier]);
    void adsAssetsStore.remove(p.id);
  }
  const keep = (p: AdsAsset) => adsAssetsStore.update(p.id, { meta: { ...meta(p), statut: "gardee" } });

  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {cats.map((c) => (
          <button key={c.id} type="button" className={chip(cat?.id === c.id)} onClick={() => { setSel(c.id); setSous(null); setVue(photos.some((p) => p.tags.includes(c.id) && meta(p).statut === "proposee") ? "proposees" : "gardees"); }}>
            {c.nom} <span className="font-mono opacity-70">{photos.filter((p) => p.tags.includes(c.id) && meta(p).statut !== "proposee").length}</span>
            {(() => { const n = photos.filter((p) => p.tags.includes(c.id) && meta(p).statut === "proposee").length; return n ? <span className="ml-1 rounded bg-orange-500 px-1 font-mono text-[10.5px] text-white">{n} à valider</span> : null; })()}
          </button>
        ))}
        {nouvelle === null ? (
          <button type="button" className={cn(chip(false), "inline-flex items-center gap-1")} onClick={() => setNouvelle("")}><Plus className="size-3" aria-hidden /> Catégorie</button>
        ) : (
          <input autoFocus value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && nouvelle.trim()) void addCat(nouvelle); if (e.key === "Escape") setNouvelle(null); }} onBlur={() => !nouvelle.trim() && setNouvelle(null)} placeholder="Nom de la catégorie" aria-label="Nouvelle catégorie" className={cn(field, "h-7 w-48 text-[12px]")} />
        )}
      </div>

      {cat && (
        <section className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input key={cat.id} defaultValue={cat.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== cat.nom && void adsImageCatsStore.update(cat.id, { nom: e.target.value.trim() })} aria-label="Nom de la catégorie" className="min-w-0 bg-transparent text-[15px] font-semibold outline-none" />
            <select value={cat.usage} onChange={(e) => void adsImageCatsStore.update(cat.id, { usage: e.target.value as AdsImageCat["usage"] })} aria-label="Usage" className={cn(field, "h-8 text-[12.5px]")}>
              {(Object.keys(USAGE) as AdsImageCat["usage"][]).map((u) => <option key={u} value={u}>{USAGE[u]}</option>)}
            </select>
            <span className="flex-1" />
            {cat.id !== "tableau" && !inCat.length && <button type="button" onClick={() => { void adsImageCatsStore.remove(cat.id); setSel(""); }} className="text-muted-foreground hover:text-bad" aria-label="Supprimer la catégorie"><Trash2 className="size-3.5" /></button>}
          </div>
          {cat.description && (
            <p title={`${cat.description}\n${cat.recherches.join(" · ")}`} className="line-clamp-2 text-[12.5px] text-muted-foreground">{cat.description}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input ref={input} type="file" multiple accept="image/*" className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
            <button type="button" onClick={() => input.current?.click()} disabled={busy !== null} className={cn(btn, "h-8 text-[12.5px]")}><Upload className="size-3.5" aria-hidden /> {busy === "upload" ? "Envoi…" : "Ajouter des exemples"}</button>
            <button type="button" onClick={() => setLiens(liens === null ? "" : null)} disabled={busy !== null} className={cn(btn, "h-8 text-[12.5px]")}><Link2 className="size-3.5" aria-hidden /> Épingles Pinterest</button>
            <span className="mx-1 h-5 w-px bg-line" />
            {[20, 40].map((x) => <button key={x} type="button" className={chip(n === x)} onClick={() => setN(x)}>{x}</button>)}
            <button type="button" disabled={busy !== null || !gardees.length} onClick={() => void run("similaires", { n }, (r) => { setVue("proposees"); return `${r.proposees} photos proposées · ${r.ecartees} écartées`; })} className={cn(btnMain, "h-8 text-[12.5px]")}>
              <Sparkles className="size-3.5" aria-hidden /> {busy === "similaires" ? "Recherche sur Pinterest…" : "Trouver des photos similaires"}
            </button>
            <button type="button" onClick={() => setIa(ia === null ? "" : null)} disabled={busy !== null} className={cn(btn, "h-8 text-[12.5px]")}><Wand2 className="size-3.5" aria-hidden /> Générer avec l&apos;IA</button>
            {gardees.length > 0 && <button type="button" disabled={busy !== null} onClick={() => void run("analyse", {}, () => "Style mis à jour")} className="text-[12px] text-muted-foreground hover:text-foreground">{busy === "analyse" ? "Analyse…" : cat.description ? "Réanalyser le style" : "Analyser le style"}</button>}
          </div>
          {ia !== null && (
            <div className="flex flex-col gap-2">
              <textarea autoFocus value={ia} onChange={(e) => setIa(e.target.value)} rows={3} placeholder={video ? "Ex. : une jeune femme à Times Square la nuit, néons, elle lit son téléphone puis devient choquée" : "Ex. : une jeune femme dans sa chambre le soir, choquée en regardant son téléphone, lumière de l'écran sur son visage"} aria-label="Prompt" className={cn(field, "py-2 text-[12.5px]")} />
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1">{([[false, "Image"], [true, "Vidéo"]] as const).map(([v, l]) => <button key={l} type="button" className={chip(video === v)} onClick={() => { setVideo(v); setNIa(v ? 2 : 4); }}>{l}</button>)}</div>
                <span className="h-4 w-px bg-line" />
                {(video ? [1, 2, 4] : [1, 4, 8]).map((x) => <button key={x} type="button" className={chip(nIa === x)} onClick={() => setNIa(x)}>{x}</button>)}
                {!video && gardees.length > 0 && <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground"><input type="checkbox" checked={styleIa} onChange={(e) => setStyleIa(e.target.checked)} className="accent-foreground" /> Suivre le style des photos gardées</label>}
                <span className="flex-1" />
                {video ? <button type="button" disabled={busy !== null || !ia.trim()} onClick={() => void lancerVideos()} className={cn(btnMain, "h-8 text-[12.5px]")}><Wand2 className="size-3.5" aria-hidden /> {busy === "video" ? "Lancement…" : "Générer"}</button> : <button type="button" disabled={busy !== null || !ia.trim()} onClick={() => void run("generer", { prompt: ia, n: nIa, style: styleIa }, (r) => { setVue("proposees"); return `${r.proposees} image${r.proposees > 1 ? "s" : ""} générée${r.proposees > 1 ? "s" : ""} · à garder ou jeter`; })} className={cn(btnMain, "h-8 text-[12.5px]")}><Wand2 className="size-3.5" aria-hidden /> {busy === "generer" ? "Nano Banana dessine…" : "Générer"}</button>}
                <button type="button" onClick={() => setIa(null)} className={cn(btn, "h-8 text-[12.5px]")}>Annuler</button>
              </div>
            </div>
          )}
          {liens !== null && (
            <div className="flex flex-col gap-2">
              <textarea autoFocus value={liens} onChange={(e) => setLiens(e.target.value)} rows={3} placeholder="Un lien d'épingle par ligne (pinterest.com/pin/…)" aria-label="Liens d'épingles" className={cn(field, "py-2 text-[12.5px]")} />
              <div className="flex gap-2">
                <button type="button" disabled={busy !== null || !liens.trim()} onClick={() => void run("epingles", { liens: liens.split(/\s+/).filter(Boolean) }, (r) => { setLiens(null); return `${r.ajoutees} exemples ajoutés`; })} className={cn(btnMain, "h-8 text-[12.5px]")}>{busy === "epingles" ? "Import…" : "Ajouter comme exemples"}</button>
                <button type="button" onClick={() => setLiens(null)} className={cn(btn, "h-8 text-[12.5px]")}>Annuler</button>
              </div>
            </div>
          )}
        </section>
      )}

      {cat && (
        <div className="flex items-center gap-1">
          <button type="button" className={chip(vue === "gardees")} onClick={() => setVue("gardees")}>Gardées <span className="font-mono opacity-70">{gardees.length}</span></button>
          <button type="button" className={chip(vue === "proposees")} onClick={() => setVue("proposees")}>À valider <span className="font-mono opacity-70">{proposees.length}</span></button>
          {enCours > 0 && <span className="ml-2 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><span className="size-1.5 animate-pulse rounded-full bg-now" />{enCours} vidéo{enCours > 1 ? "s" : ""} en tournage</span>}
          {vue === "proposees" && proposees.length > 1 && <button type="button" onClick={() => proposees.forEach((p) => void keep(p))} className="ml-2 text-[12px] text-muted-foreground hover:text-foreground">Tout garder</button>}
        </div>
      )}
      {cat && sousTags.length > 0 && (
        <div className="-mt-1 flex flex-wrap items-center gap-1">
          <button type="button" className={chip(!sous)} onClick={() => setSous(null)}>Tout</button>
          {sousTags.map((t) => <button key={t} type="button" className={chip(sous === t)} onClick={() => setSous(sous === t ? null : t)}>{t} <span className="font-mono opacity-70">{inCat.filter((p) => p.tags.includes(t)).length}</span></button>)}
        </div>
      )}
      {!cats.length && <p className="text-[13px] text-muted-foreground">Crée une catégorie, puis ajoute quelques photos exemples.</p>}
      {cat && !shown.length && <p className="text-[13px] text-muted-foreground">{vue === "proposees" ? "Rien à valider." : "Aucune photo : ajoute des exemples."}</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
        {shown.map((p) => {
          const m = meta(p);
          return (
            <figure key={p.id} className="group relative overflow-hidden rounded-xl border border-line bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé, URL signée */}
              {urls[p.fichier] ? p.type === "video" ? <video src={urls[p.fichier]} muted loop playsInline autoPlay className="aspect-[4/5] w-full object-cover" /> : <img src={urls[p.fichier]} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" /> : <div className="aspect-[4/5]" />}
              {m.exemple && <span className="absolute top-1.5 left-1.5 rounded bg-foreground/80 px-1.5 py-0.5 text-[10px] font-semibold text-background">Exemple</span>}
              <div className={cn("absolute inset-x-1.5 bottom-1.5 flex items-center gap-1 transition-opacity duration-100", vue === "proposees" ? "opacity-100" : "opacity-0 group-hover:opacity-100")}>
                {vue === "proposees" && <button type="button" onClick={() => void keep(p)} className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-foreground text-[11.5px] font-semibold text-background"><Check className="size-3.5" aria-hidden /> Garder</button>}
                {m.lien && <a href={m.lien} target="_blank" rel="noreferrer" className="inline-flex size-7 items-center justify-center rounded-md bg-card/90 text-muted-foreground hover:text-foreground" aria-label="Voir sur Pinterest"><Link2 className="size-3.5" /></a>}
                <button type="button" onClick={() => void remove(p)} className="ml-auto inline-flex size-7 items-center justify-center rounded-md bg-card/90 text-muted-foreground hover:text-bad" aria-label={vue === "proposees" ? "Rejeter" : "Retirer"}>{vue === "proposees" ? <X className="size-3.5" /> : <Trash2 className="size-3.5" />}</button>
              </div>
            </figure>
          );
        })}
      </div>
    </>
  );
}
