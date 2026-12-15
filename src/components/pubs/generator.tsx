"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { PlanMontage, Reglage as RecipeReglage } from "@/lib/gen/recipe";
import type { Brouillon, Donnees } from "./apercu";
import { Timeline, montageDeBase } from "./timeline";

import { ArrowUp, Check, Copy, Languages, Lightbulb, ChevronDown, CornerDownLeft, Download, Loader2, Pencil, Plus, RefreshCw, Shuffle, Sparkles, Trash2, Upload, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useFormats } from "@/components/pubs/library";
import { useSigned } from "@/components/pubs/signed";
import { adsAssetsStore, adsFormatsStore, adsImageCatsStore, adsVeilleStore, genCreasStore, genHooksStore } from "@/lib/data";
import { LANGUES } from "@/lib/pubs/lang";
import { newId, useRows } from "@/lib/store";
import { uploadGros } from "@/lib/supabase/upload-gros";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsAsset, AdsFormat, GenCrea, GenHook } from "@/lib/types";
import { cn } from "@/lib/utils";

const Apercu = dynamic(() => import("./apercu").then((m) => m.Apercu), { ssr: false, loading: () => <div className="aspect-[9/16] w-full animate-pulse rounded-lg bg-muted" /> });

const post = (body: object) => fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const STATUT: Record<GenCrea["statut"], [string, string]> = { en_attente: ["En attente du rendu", "bg-muted text-muted-foreground"], rendu: ["À valider", "bg-now-soft text-now"], gardee: ["Gardée", "bg-good-soft text-good"], jetee: ["Jetée", "bg-muted text-muted-foreground"], erreur: ["Erreur", "bg-bad-soft text-bad"] };

type Voix = { id: string; nom: string; infos: string };
let voixCache: Promise<{ voix?: Voix[]; error?: string }> | null = null;
/** Les voix ElevenLabs du compte (lues une fois par session) ; vide tant que la clé n'est pas dans Vercel. */
function useVoix() {
  const [list, setList] = useState<Voix[] | null>(null);
  useEffect(() => {
    voixCache ??= post({ action: "voix_liste" }) as Promise<{ voix?: Voix[]; error?: string }>;
    let on = true;
    void voixCache.then((r) => { if (on) setList(r.voix ?? []); });
    return () => { on = false; };
  }, []);
  return list;
}

/** Le générateur, en 3 blocs : 1. Créer (5 façons), 2. À valider, 3. Sources. Une créa gardée part dans l'onglet Créas. */
export function Generator({ slug }: { slug: string }) {
  const router = useRouter();
  const formats = useFormats().filter((f) => f.recette);
  const assets = useRows(adsAssetsStore);
  const hooks = useRows(genHooksStore).filter((h) => h.app_slug === slug);
  const creas = useRows(genCreasStore).filter((c) => c.app_slug === slug && c.statut !== "jetee").sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [mode, setMode] = useState<Mode>("nouveau");
  const [langue, setLangue] = useState("fr");
  const [busy, setBusy] = useState<string | null>(null);
  const langs = [...new Set(["fr", "en", ...hooks.map((h) => h.langue)])];
  const aValider = creas.filter((c) => c.statut === "rendu" || c.statut === "en_attente" || c.statut === "erreur");
  const gardees = creas.filter((c) => c.statut === "gardee");
  const enCours = creas.filter((c) => c.statut === "en_attente").length;
  const voirCreas = () => router.replace(`/pubs?app=${slug}&onglet=creas`, { scroll: false });

  async function run(action: string, extra: object = {}, label?: string) {
    setBusy(action);
    const res = (await post({ action, ...extra })) as { error?: string; ajoutes?: number; refuses?: number; creas?: unknown[] | number; rendu?: string | null };
    setBusy(null);
    if (res.error) { toast.error(res.error); return null; }
    if (res.rendu) toast.error(`Rendu pas lancé : ${res.rendu}`);
    if (label) toast(label.replace("{n}", String(res.ajoutes ?? (Array.isArray(res.creas) ? res.creas.length : res.creas) ?? 0)) + (res.refuses ? ` · ${res.refuses} écartés (nudité ou violence)` : ""));
    if (action === "garder") toast.success("Gardée · rangée dans Créas", { action: { label: "Voir", onClick: voirCreas } });
    void adsAssetsStore.load();
    void genCreasStore.load();
    return res;
  }

  return (
    <div className="flex flex-col gap-6">
      <Bloc n={1} titre="Créer" droite={
        <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-8 text-[12.5px]")}>
          {langs.map((l) => <option key={l} value={l}>{LANGUES[l] ?? l.toUpperCase()}</option>)}
        </select>
      }>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5" role="tablist" aria-label="Façon de créer">
          {MODES.map(([m, titre, sous, Icon]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors duration-100", mode === m ? "border-foreground bg-foreground text-background" : "border-line hover:border-line-strong")}>
              <Icon className={cn("size-4", mode === m ? "text-background" : "text-now")} aria-hidden />
              <span className="text-[13px] font-semibold leading-tight">{titre}</span>
              <span className={cn("text-[11.5px] leading-snug", mode === m ? "text-background/70" : "text-muted-foreground")}>{sous}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-line bg-background/40 p-3">
          {mode === "format" ? <Serie slug={slug} langue={langue} formats={formats} assets={assets} busy={busy} run={run} />
            : mode === "iterer" ? <IterChoix gardees={gardees} onVoir={voirCreas} />
            : <Brief key={mode} mode={mode} slug={slug} langue={langue} />}
        </div>
      </Bloc>

      <Bloc n={2} titre="À valider" compte={aValider.length} droite={
        <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
          {enCours > 0 && <><Loader2 className="size-3.5 animate-spin" aria-hidden /> {enCours} en montage <button type="button" disabled={busy !== null} onClick={() => void run("rendre")} className={cn(btn, "h-7 px-2 text-[12px]")}><RefreshCw className="size-3" aria-hidden /> Relancer</button></>}
          <button type="button" onClick={voirCreas} className={cn(btn, "h-7 px-2 text-[12px]")}>Gardées · <span className="font-mono">{gardees.length}</span> → Créas</button>
        </span>
      }>
        {!aValider.length
          ? <p className="rounded-xl border border-dashed border-line py-10 text-center text-[13px] text-muted-foreground">Rien à valider. Crée des vidéos au-dessus.</p>
          : <Grid creas={aValider} formats={formats} assets={assets} onAction={(action, id, raison) => void run(action, { id, raison })} />}
      </Bloc>

      <Sources slug={slug} langue={langue} hooks={hooks} assets={assets} busy={busy} run={run} />
    </div>
  );
}

/** Un bloc numéroté de la page. */
function Bloc({ n, titre, compte, droite, children }: { n: number; titre: string; compte?: number; droite?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2.5">
        <span className="grid size-6 place-items-center rounded-full bg-foreground font-mono text-[11px] font-semibold text-background">{n}</span>
        <h2 className="text-[16px] font-semibold tracking-tight">{titre}</h2>
        {compte != null && <span className="font-mono text-[13px] text-muted-foreground">{compte}</span>}
        <span className="ml-auto">{droite}</span>
      </header>
      <div className="rounded-2xl border border-line bg-card p-3">{children}</div>
    </section>
  );
}

type Run = (action: string, extra?: object, label?: string) => Promise<unknown>;

/** Mode « Depuis un format » : une série tirée au hasard d'une recette (images × accroches × musiques). */
function Serie({ slug, langue, formats, assets, busy, run }: { slug: string; langue: string; formats: AdsFormat[]; assets: AdsAsset[]; busy: string | null; run: Run }) {
  const [format, setFormat] = useState("");
  const [n, setN] = useState(5);
  const cats = useRows(adsImageCatsStore).filter((c) => c.usage !== "ads").sort((a, b) => a.sort_order - b.sort_order);
  const [fonds, setFonds] = useState("tableau");
  const [sonCat, setSonCat] = useState("");
  const [voix, setVoix] = useState("");
  const voixList = useVoix();
  const fmt = format || formats[0]?.id || "";
  const sonCats = [...new Set(assets.filter((a) => a.type === "son").flatMap((a) => a.tags).filter((t) => !["musique", "musopen", "favori", "rejete"].includes(t)))].sort();
  const lab = "flex flex-col gap-1 text-[11px] font-medium text-muted-foreground";
  const f = formats.find((x) => x.id === fmt);
  const defaut = ((f?.recette ?? {}) as { consigne?: string }).consigne ?? "";
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const prompt = prompts[fmt] ?? defaut;
  const enregistrer = () => { if (f) { void adsFormatsStore.update(f.id, { recette: { ...(f.recette as object), consigne: prompt.trim() } } as Partial<AdsFormat>); toast.success(`Prompt enregistré pour « ${f.nom} »`); } };
  return (
    <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-end gap-3">
      <label className={lab}>Format
        <select value={fmt} onChange={(e) => { setFormat(e.target.value); if (e.target.value === "montage-nb") setFonds("genies-nb"); }} className={cn(field, "h-9 text-foreground")}>
          {formats.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
          {!formats.length && <option value="">Aucun format avec recette</option>}
        </select>
      </label>
      {(formats.find((f) => f.id === fmt)?.recette as { plans?: { fond?: string }[] } | undefined)?.plans?.some((p) => p.fond === "tableau") && (
        <label className={lab}>Images
          <select value={fonds} onChange={(e) => setFonds(e.target.value)} className={cn(field, "h-9 text-foreground")}>{cats.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select>
        </label>
      )}
      <label className={lab}>Musique
        <select value={sonCat} onChange={(e) => setSonCat(e.target.value)} className={cn(field, "h-9 text-foreground")}>
          <option value="">Toutes (favoris d&apos;abord)</option>
          {sonCats.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className={lab}>Voix-off
        <select value={voix} onChange={(e) => setVoix(e.target.value)} disabled={!voixList?.length} title={voixList && !voixList.length ? "Ajoute ELEVENLABS_API_KEY dans Vercel" : undefined} className={cn(field, "h-9 text-foreground")}>
          <option value="">{voixList && !voixList.length ? "Indisponible" : "Sans"}</option>
          {voixList?.map((v) => <option key={v.id} value={v.id}>{v.nom}{v.infos ? ` · ${v.infos}` : ""}</option>)}
        </select>
      </label>
      <div className={lab}>Combien
        <div className="flex h-9 items-center gap-1">{[5, 10, 20].map((v) => <button key={v} type="button" className={chip(n === v)} onClick={() => setN(v)}>{v}</button>)}</div>
      </div>
    </div>
      <label className={lab}>
        <span className="flex items-center gap-2">Prompt <span className="font-normal text-faint">accroches et textes écrits pour ce prompt · vide = accroches de la liste</span>
          {f && prompt.trim() !== defaut.trim() && <button type="button" onClick={enregistrer} className="ml-auto text-[11px] text-now hover:underline">Enregistrer comme prompt de « {f.nom} »</button>}
          {f && prompt.trim() === defaut.trim() && defaut && <span className="ml-auto text-[11px] font-normal text-faint">prompt du format</span>}
        </span>
        <textarea value={prompt} onChange={(e) => setPrompts((p) => ({ ...p, [fmt]: e.target.value }))} rows={2} placeholder="ex. réaction choquée d'une fille qui découvre l'histoire d'un tableau, accroche en « POV : »" className={cn(field, "min-h-14 resize-y py-2 text-[13px] text-foreground field-sizing-content")} />
      </label>
      <button type="button" disabled={!fmt || busy !== null} onClick={() => void run("preparer", { app: slug, format: fmt, langue, n, fonds, musique: sonCat, voix, texte: prompt.trim() || undefined }, "{n} créas en préparation")} className={cn(btnMain, "h-10 self-end px-5 text-[14px]")}><Wand2 className="size-3.5" aria-hidden /> {busy === "preparer" ? (prompt.trim() ? "L'IA écrit…" : "Tirage…") : `Générer · ${n} vidéos`}</button>
    </div>
  );
}

/** Mode « Itérer » : on choisit une créa gardée, puis ce qui change. */
function IterChoix({ gardees, onVoir }: { gardees: GenCrea[]; onVoir: () => void }) {
  const [id, setId] = useState("");
  const [variable, setVariable] = useState<(typeof VARIABLES)[number][0]>("accroche");
  const [consigne, setConsigne] = useState("");
  const [busy, setBusy] = useState(false);
  const c = gardees.find((x) => x.id === id) ?? gardees[0];
  const urls = useSigned(gardees.slice(0, 40).flatMap((g) => [g.apercu, g.fichier]));
  if (!gardees.length) return <p className="text-[13px] text-muted-foreground">Garde d&apos;abord une créa : elle apparaîtra ici.</p>;
  async function go() {
    if (!c) return;
    setBusy(true);
    const r = (await post({ action: "iterer", id: c.id, texte: variable, n: 3, raison: consigne.trim() || undefined })) as { reponse?: string; error?: string; rendu?: string };
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    toast.success(r.reponse ?? "3 variantes lancées · elles arrivent dans À valider");
    if (r.rendu) toast.error(`Rendu pas lancé : ${r.rendu}`);
    setConsigne("");
    void genCreasStore.load();
  }
  const pas = "flex items-center gap-2 text-[12px] font-semibold";
  const num = "grid size-5 place-items-center rounded-full bg-muted font-mono text-[10.5px]";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className={pas}><span className={num}>a</span>Clique sur la créa gagnante <span className="font-normal text-muted-foreground">· {gardees.length} gardées</span>
          <button type="button" onClick={onVoir} className="ml-auto text-[11.5px] font-normal text-muted-foreground hover:text-foreground">Voir dans Créas →</button></span>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {gardees.slice(0, 40).map((g) => {
            const on = g.id === c?.id;
            const poster = g.apercu ? urls[g.apercu] : undefined;
            return (
              <button key={g.id} type="button" onClick={() => setId(g.id)} title={g.hook_texte ?? g.nom} className={cn("flex w-24 shrink-0 flex-col gap-1 rounded-lg border-2 p-0.5 text-left transition-colors duration-100", on ? "border-now" : "border-transparent hover:border-line-strong")}>
                {poster ? <img src={poster} alt="" className="aspect-[9/16] w-full rounded-md bg-black object-cover" /> : g.fichier && urls[g.fichier] ? <video src={urls[g.fichier]} muted playsInline preload="metadata" className="aspect-[9/16] w-full rounded-md bg-black object-cover" /> : <span className="aspect-[9/16] w-full rounded-md bg-muted" />}
                <span className="line-clamp-2 px-0.5 text-[10.5px] leading-tight text-muted-foreground">{g.hook_texte ?? g.nom}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className={pas}><span className={num}>b</span>Ce qui change <span className="font-normal text-muted-foreground">· tout le reste reste identique</span></span>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {VARIABLES.map(([v, l]) => <button key={v} type="button" onClick={() => setVariable(v)} className={cn("h-10 rounded-lg border text-[13px] font-medium transition-colors duration-100", variable === v ? "border-foreground bg-foreground text-background" : "border-line hover:border-line-strong")}>{l}</button>)}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-[11px] font-medium text-muted-foreground">Consigne (facultatif)
          <input value={consigne} onChange={(e) => setConsigne(e.target.value)} placeholder={variable === "accroche" ? "ex. plus choc, en « POV : »" : variable === "musique" ? "ex. plus calme, piano" : "ex. texte blanc plus gros"} className={cn(field, "h-9 text-[13px] text-foreground")} />
        </label>
        <button type="button" disabled={busy || !c} onClick={() => void go()} className={cn(btnMain, "h-10 self-end px-5 text-[14px]")}>{busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Wand2 className="size-3.5" aria-hidden />} Générer · 3 variantes</button>
      </div>
    </div>
  );
}

/** Bloc 3, replié : ce qui alimente le générateur (images, musiques, sons, accroches). */
function Sources({ slug, langue, hooks, assets, busy, run }: { slug: string; langue: string; hooks: GenHook[]; assets: AdsAsset[]; busy: string | null; run: Run }) {
  const [open, setOpen] = useState(false);
  const [lienSon, setLienSon] = useState<string | null>(null);
  const tableaux = assets.filter((a) => a.type === "image" && a.tags.includes("tableau")).length;
  const musiques = assets.filter((a) => a.type === "son" && a.source).length;
  const actives = hooks.filter((h) => h.langue === langue && h.actif).length;
  const b = cn(btn, "h-8 text-[12.5px]");
  return (
    <section className="flex flex-col gap-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-2.5 text-left">
        <span className="grid size-6 place-items-center rounded-full border border-line font-mono text-[11px] font-semibold">3</span>
        <h2 className="text-[16px] font-semibold tracking-tight">Sources</h2>
        <span className="text-[12.5px] text-muted-foreground">images {tableaux} · musiques {musiques} · accroches {actives}</span>
        <ChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-24 text-[12px] font-medium text-muted-foreground">Images</span>
            <button type="button" disabled={busy !== null} onClick={() => void run("tableaux", {}, "{n} tableaux ajoutés")} className={b}><RefreshCw className={cn("size-3.5", busy === "tableaux" && "animate-spin")} aria-hidden /> Chercher des tableaux</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-24 text-[12px] font-medium text-muted-foreground">Musiques</span>
            <button type="button" disabled={busy !== null} onClick={() => void run("musiques", {}, "{n} musiques ajoutées")} className={b}><RefreshCw className={cn("size-3.5", busy === "musiques" && "animate-spin")} aria-hidden /> Libres de droits</button>
            <button type="button" disabled={busy !== null} title="Prend les sons des pubs vidéo des concurrents, les met sur les créas en cours et relance le rendu" onClick={() => void run("sons_concurrents", {}, "Sons des concurrents sur {n} créas")} className={b}><RefreshCw className={cn("size-3.5", busy === "sons_concurrents" && "animate-spin")} aria-hidden /> {busy === "sons_concurrents" ? "Récupération…" : "Sons des concurrents"}</button>
            <button type="button" disabled={busy !== null} title="Les sons les plus utilisés en ce moment sur TikTok dans notre niche" onClick={() => void run("sons_tendance", { app: slug }, "{n} sons TikTok ajoutés")} className={b}><RefreshCw className={cn("size-3.5", busy === "sons_tendance" && "animate-spin")} aria-hidden /> {busy === "sons_tendance" ? "Recherche…" : "Tendance TikTok"}</button>
            {lienSon === null
              ? <button type="button" onClick={() => setLienSon("")} className={b}><Plus className="size-3.5" aria-hidden /> Depuis un lien TikTok / Insta</button>
              : <form onSubmit={(e) => { e.preventDefault(); if (lienSon.trim()) void run("son_lien", { texte: lienSon.trim() }, "Son ajouté aux musiques").then((r) => r && setLienSon(null)); }} className="flex items-center gap-1">
                  <input autoFocus value={lienSon} onChange={(e) => setLienSon(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setLienSon(null)} placeholder="Lien TikTok ou Reel Instagram" aria-label="Lien du son" className={cn(field, "h-8 w-60 text-[12.5px]")} />
                  <button type="submit" disabled={busy !== null || !lienSon.trim()} className={cn(btnMain, "h-8 text-[12.5px]")}>{busy === "son_lien" ? "Récupération…" : "Ajouter"}</button>
                </form>}
            <a href={`/pubs?app=${slug}&onglet=assets`} className="text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Trier les sons dans Assets</a>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium text-muted-foreground">Accroches · {LANGUES[langue] ?? langue}</span>
            <Hooks slug={slug} langue={langue} all={hooks} />
          </div>
        </div>
      )}
    </section>
  );
}

/** Les créas gardées du générateur, montrées dans l'onglet Créas. */
export function CreasGardees({ slug }: { slug: string }) {
  const formats = useFormats().filter((f) => f.recette);
  const assets = useRows(adsAssetsStore);
  const gardees = useRows(genCreasStore).filter((c) => c.app_slug === slug && c.statut === "gardee").sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (!gardees.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-2 text-[15px] font-semibold tracking-tight">Gardées du générateur <span className="font-mono text-[12.5px] font-normal text-muted-foreground">{gardees.length}</span></h2>
      <Grid creas={gardees} formats={formats} assets={assets} onAction={(action, id, raison) => void post({ action, id, raison }).then((r: { error?: string }) => { if (r.error) toast.error(r.error); void genCreasStore.load(); })} />
    </section>
  );
}

/** Les façons de créer. */
type Mode = "nouveau" | "format" | "exemple" | "fidele" | "iterer";
const MODES: [Mode, string, string, typeof Sparkles][] = [
  ["nouveau", "Décrire", "Tu écris l'idée, l'IA monte", Sparkles],
  ["format", "Depuis un format", "Une série tirée d'une recette", Wand2],
  ["exemple", "D'après une pub", "S'inspirer d'un concurrent", Lightbulb],
  ["fidele", "Copie fidèle", "Même montage, nos textes", Copy],
  ["iterer", "Itérer", "Varier une créa gardée", Shuffle],
];

/** Décrire, d'après une pub, copie fidèle. */
function Brief({ mode, slug, langue }: { mode: "nouveau" | "exemple" | "fidele"; slug: string; langue: string }) {
  const [texte, setTexte] = useState("");
  const [veille, setVeille] = useState("");
  const [busy, setBusy] = useState(false);
  const pubs = useRows(adsVeilleStore);
  // Les pubs concurrentes qui durent le plus en premier : celles qui marchent.
  const exemples = useMemo(() => pubs.filter((a) => mode !== "fidele" || a.video_url).sort((a, b) => (b.jours ?? 0) - (a.jours ?? 0)).slice(0, 200), [pubs, mode]);
  async function go() {
    if (busy) return;
    if (mode === "nouveau" && !texte.trim()) return;
    if ((mode === "exemple" || mode === "fidele") && !veille) return void toast.error("Choisis la pub d'exemple");
    setBusy(true);
    const body = mode === "nouveau" ? { action: "brief", app: slug, texte, langue } : { action: mode === "fidele" ? "recreer_fidele" : "recreer", veille, app: slug, langue, texte };
    const r = (await post(body)) as { error?: string; reponse?: string; creas?: unknown[]; rendu?: string | null };
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    toast.success(`${r.reponse ?? "C'est parti."} · ${r.creas?.length ?? 0} créa${(r.creas?.length ?? 0) > 1 ? "s" : ""} en préparation`);
    if (r.rendu) toast.error(`Rendu pas lancé : ${r.rendu}`);
    setTexte("");
    void genCreasStore.load();
  }
  const ex = exemples.find((a) => a.id === veille);
  return (
    <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="flex flex-col gap-2.5">
      {mode !== "nouveau" && (
        <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">{mode === "fidele" ? "Pub vidéo à recopier" : "Pub d'exemple"}
          <span className="flex items-center gap-2">
            <select value={veille} onChange={(e) => setVeille(e.target.value)} className={cn(field, "h-9 min-w-0 flex-1 text-[12.5px] text-foreground")}>
              <option value="">Choisir (les plus durables d&apos;abord)…</option>
              {exemples.map((a) => <option key={a.id} value={a.id}>{[a.page_name, (a.titre || a.texte || "").slice(0, 60), a.jours != null ? `${a.jours} j` : null].filter(Boolean).join(" · ")}</option>)}
            </select>
            {ex?.video_url && <a href={ex.video_url} target="_blank" rel="noreferrer" className={cn(btn, "h-9 text-[12px]")}>Voir</a>}
          </span>
        </label>
      )}
      <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">{mode === "nouveau" ? "Ton idée" : "Consigne (facultatif)"}
        <textarea value={texte} onChange={(e) => setTexte(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void go(); } }} rows={2} disabled={busy}
          placeholder={mode === "nouveau" ? "des génies en noir et blanc qui défilent, musique épique, accroche sur TikTok, 5 versions" : mode === "fidele" ? "ce qui doit changer en plus des textes et des images" : "ce qu'il faut garder de l'exemple, ce qui change"}
          className={cn(field, "min-h-16 resize-none py-2 text-[13.5px] text-foreground field-sizing-content")} />
      </label>
      <button type="submit" disabled={busy || (mode === "nouveau" ? !texte.trim() : !veille)} className={cn(btnMain, "h-10 self-end px-5 text-[14px]")}>{busy ? <><Loader2 className="size-3.5 animate-spin" aria-hidden /> {mode === "fidele" ? "Découpage de la pub…" : "L'IA prépare…"}</> : <><Wand2 className="size-3.5" aria-hidden /> Générer</>}</button>
    </form>
  );
}

/** Raisons de rejet en un clic : elles apprennent au générateur ce qui ne plaît pas. */
const RAISONS = ["Musique nulle", "Fait faux", "Texte illisible", "Mauvaise langue", "Hook nul", "Démo à côté", "Trop lent", "Moche"];

type QaVue = { ok: boolean; note: number; problemes: string[] };
/** Le verdict du contrôle IA de la vidéo, ou le bouton pour le lancer. */
function Controle({ crea }: { crea: GenCrea }) {
  const qa = (crea.props as { qa?: QaVue }).qa;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  if (!qa) return (
    <button type="button" disabled={busy} onClick={async () => { setBusy(true); const r = (await post({ action: "controler", id: crea.id })) as { error?: string; qa?: QaVue | null }; setBusy(false); if (r.error) toast.error(r.error); else if (!r.qa) toast.error("Contrôle impossible pour l'instant."); void genCreasStore.load(); }} className="self-start text-[11px] text-faint hover:text-foreground">
      {busy ? "Contrôle en cours…" : "Contrôler la vidéo"}
    </button>
  );
  return (
    <div className="flex flex-col gap-0.5">
      <button type="button" onClick={() => qa.problemes.length && setOpen((v) => !v)} className={cn("inline-flex items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-[11px] font-semibold", qa.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad")}>
        {qa.ok ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />} Contrôle {qa.note}/10{qa.problemes.length ? ` · ${qa.problemes.length} défaut${qa.problemes.length > 1 ? "s" : ""}` : ""}
      </button>
      {open && <ul className="list-disc pl-4 text-[11.5px] text-muted-foreground">{qa.problemes.map((p, i) => <li key={i}>{p}</li>)}</ul>}
    </div>
  );
}

function Grid({ creas, formats, assets, onAction }: { creas: GenCrea[]; formats: AdsFormat[]; assets: AdsAsset[]; onAction: (action: "garder" | "jeter", id: string, raison?: string) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [jeter, setJeter] = useState<string | null>(null);
  const [iter, setIter] = useState<string | null>(null);
  const [trad, setTrad] = useState<string | null>(null);
  const urls = useSigned(creas.slice(0, 60).flatMap((c) => [c.fichier, c.apercu]));
  return (
    <div className="grid grid-cols-3 items-start gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
      {creas.slice(0, 60).map((c) => {
        const src = c.fichier ? urls[c.fichier] : undefined;
        return (
          <article key={c.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-card">
            <div className="relative">
              {src ? <video src={src} poster={c.apercu ? urls[c.apercu] : undefined} controls loop playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" /> : <div className={cn("aspect-[9/16] w-full bg-muted", c.statut === "en_attente" && "animate-pulse")} />}
              {c.statut === "en_attente" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white backdrop-blur-[2px]" role="status">
                  <Loader2 className="size-7 animate-spin" aria-hidden />
                  <span className="text-[12px] font-semibold">Rendu en cours…</span>
                </div>
              )}
              <span className={cn("absolute top-1.5 left-1.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold", STATUT[c.statut][1])}>{STATUT[c.statut][0]}</span>
            </div>
            <div className="flex flex-col gap-1 p-2.5">
              <p className="truncate font-mono text-[11px] font-semibold" title={c.nom}>{c.nom}</p>
              {(c.props as { traduction?: { nom: string } }).traduction && <p className="truncate text-[10.5px] text-muted-foreground">Traduction de {(c.props as { traduction: { nom: string } }).traduction.nom}</p>}
              {(c.props as { iteration?: { nom: string; variable: string } }).iteration && <p className="truncate text-[10.5px] text-muted-foreground">Variante de {(c.props as { iteration: { nom: string } }).iteration.nom} · {(c.props as { iteration: { variable: string } }).iteration.variable}</p>}
              {(c.props as { consigne?: string }).consigne && <p className="line-clamp-1 text-[10.5px] text-muted-foreground" title={(c.props as { consigne: string }).consigne}>Prompt : {(c.props as { consigne: string }).consigne}</p>}
              {c.hook_texte && <p className="line-clamp-2 text-[12px]">{c.hook_texte}</p>}
              {c.mot && <p className="truncate text-[12px] text-muted-foreground"><span className="font-semibold text-foreground">{c.mot}</span> · {c.mot_def}</p>}
              {c.erreur && <p className="text-[11.5px] text-bad">{c.erreur}</p>}
              {c.statut !== "en_attente" && c.fichier && <Controle crea={c} />}
              {c.statut !== "jetee" && <Commande id={c.id} />}
              {edit === c.id && <Editor crea={c} format={formats.find((f) => f.id === c.format_id)} assets={assets} onClose={() => setEdit(null)} />}
              <div className="mt-1 flex flex-wrap gap-0.5">
                {c.statut === "rendu" && <button type="button" onClick={() => onAction("garder", c.id)} className={cn(btnMain, "h-7 w-full px-2 text-[12px]")}><Check className="size-3" aria-hidden /> Garder</button>}
                <button type="button" onClick={() => setEdit(edit === c.id ? null : c.id)} className={cn(btn, "h-7 min-w-0 flex-1 justify-center px-0 text-[12px]", edit === c.id && "border-foreground")} aria-label="Modifier à la main" title="Modifier à la main"><Pencil className="size-3" /></button>
                {(c.statut === "rendu" || c.statut === "gardee") && <button type="button" onClick={() => setIter(iter === c.id ? null : c.id)} className={cn(btn, "h-7 min-w-0 flex-1 justify-center px-0 text-[12px]", iter === c.id && "border-foreground")} aria-label="Itérer" title="Itérer : 3 variantes où une seule chose change"><Shuffle className="size-3" /></button>}
                {(c.statut === "rendu" || c.statut === "gardee") && <button type="button" onClick={() => setTrad(trad === c.id ? null : c.id)} className={cn(btn, "h-7 min-w-0 flex-1 justify-center px-0 text-[12px]", trad === c.id && "border-foreground")} aria-label="Traduire" title="Traduire : même montage dans d'autres langues"><Languages className="size-3" /></button>}
                {src && <a href={src} download={`${c.nom}.mp4`} className={cn(btn, "h-7 min-w-0 flex-1 justify-center px-0 text-[12px]")} aria-label="Télécharger"><Download className="size-3" /></a>}
                <button type="button" onClick={() => setJeter(jeter === c.id ? null : c.id)} className={cn(btn, "h-7 min-w-0 flex-1 justify-center px-0 text-[12px] hover:text-bad", c.statut !== "rendu" && "ml-auto", jeter === c.id && "border-bad text-bad")} aria-label="Je n'en veux pas" title="Je n'en veux pas : la vidéo disparaît"><Trash2 className="size-3" /></button>
              </div>
              {iter === c.id && <Iterer crea={c} onClose={() => setIter(null)} />}
              {trad === c.id && <Traduire crea={c} onClose={() => setTrad(null)} />}
              {jeter === c.id && (
                <div className="flex flex-wrap gap-1 pt-1" role="group" aria-label="Pourquoi ?">
                  {RAISONS.map((r) => <button key={r} type="button" onClick={() => { setJeter(null); onAction("jeter", c.id, r); }} className="h-6 rounded-md border border-line px-1.5 text-[11px] text-muted-foreground hover:border-bad hover:text-bad">{r}</button>)}
                  <button type="button" onClick={() => { setJeter(null); onAction("jeter", c.id); }} className="h-6 rounded-md px-1.5 text-[11px] text-faint hover:text-bad">Sans raison</button>
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

type Art = { slug: string; titre: string; artiste?: string; image: string };
type Reglage = RecipeReglage;
const DEMOS = [["ecran", "Screen recording"], ["filmee", "Démo IRL"]] as const;
const STYLES_TEXTE = [["boite", "Boîte noire"], ["classique", "Blanc"], ["boite_blanche", "Boîte blanche"], ["contour", "Contour"]] as const;

/** Édition à la main : accroche, musique, texte, œuvres et durées. Enregistrer relance le rendu. */
function Editor({ crea, format, assets, onClose }: { crea: GenCrea; format?: AdsFormat; assets: AdsAsset[]; onClose: () => void }) {
  const sons = assets.filter((a) => a.type === "son");
  const fichiers = new Map(assets.map((a) => [a.id, a.fichier]));
  const props = crea.props as { oeuvres?: Art[]; durees?: Record<string, number>; texte?: Reglage; voix?: { id: string; texte: string }; histoire?: string; pseudo?: string; points?: string[]; outro?: { texte?: string; sous?: string } | false };
  const [histoire, setHistoire] = useState(props.histoire ?? "");
  const [pseudo, setPseudo] = useState(props.pseudo ?? "");
  const reaction0 = (crea.props as { reaction?: string }).reaction;
  const [reaction, setReaction] = useState(reaction0);
  const tagReaction = ((format?.recette as { plans?: { fond?: string; tag?: string }[] } | undefined)?.plans ?? []).find((p) => p.fond === "reaction");
  const reactions = (tagReaction ? assets.filter((a) => (a.type === "video" || a.type === "image") && a.tags.includes(tagReaction.tag ?? "reaction") && (!a.app_slug || a.app_slug === crea.app_slug) && (a.meta as { statut?: string } | null)?.statut !== "proposee") : []).sort((x, y) => Number(y.id === reaction0) - Number(x.id === reaction0));
  const reactThumbs = useSigned(reactions.slice(0, 40).map((a) => a.fichier));
  const [points, setPoints] = useState<string[]>(props.points ?? ["", "", ""]);
  const [outroOn, setOutroOn] = useState(props.outro !== false);
  const [outroTexte, setOutroTexte] = useState(props.outro ? props.outro.texte ?? "" : "");
  const [outroSous, setOutroSous] = useState(props.outro ? props.outro.sous ?? "" : "");
  const [styleTexte, setStyleTexte] = useState<Reglage["style"]>(props.texte?.style);
  const [demo, setDemo] = useState<string | undefined>((crea.props as { demo?: string }).demo);
  const [apparition, setApparition] = useState<Reglage["apparition"]>(props.texte?.apparition ?? "tout");
  const [hautImage, setHautImage] = useState(props.texte?.image ?? 0.36);
  const [rythme, setRythme] = useState(props.texte?.rythme ?? 2.2);
  const [accent, setAccent] = useState(props.texte?.accent ?? "#FF9F1C");
  const me = useMe();
  const [envoi, setEnvoi] = useState(false);
  /** Importer un son pour cette créa : il rejoint les musiques communes. */
  async function importSon(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("audio/") && !file.type.startsWith("video/")) return void toast.error("Un fichier audio (mp3, m4a, wav) ou une vidéo.");
    setEnvoi(true);
    const id = newId();
    const path = `assets/commun/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
    const { error } = await supabaseBrowser().storage.from("creas").upload(path, file, { contentType: file.type });
    if (error) { setEnvoi(false); return void toast.error(error.message); }
    await adsAssetsStore.insert({ id, app_slug: null, type: "son", nom: file.name.replace(/\.[^.]+$/, ""), fichier: path, taille: file.size, tags: ["musique", "importé"], formats: [], created_by: me.short, created_at: new Date().toISOString() });
    setMusique(id);
    setEnvoi(false);
  }
  const voixList = useVoix();
  const [voixId, setVoixId] = useState(props.voix?.id ?? "");
  const [voixTexte, setVoixTexte] = useState(props.voix?.texte ?? "");
  const plans = ((format?.recette as { plans?: { style: string; duree: number }[] } | undefined)?.plans ?? []);
  const oeuvres0 = props.oeuvres ?? [];
  const [accroche, setAccroche] = useState(crea.hook_texte ?? "");
  const [musique, setMusique] = useState(crea.musique ?? "");
  const [taille, setTaille] = useState(props.texte?.taille ?? 1);
  const [position, setPosition] = useState<Reglage["position"]>(props.texte?.position);
  const [ordre, setOrdre] = useState(oeuvres0.map((_, i) => i + 1));
  const [remplacer, setRemplacer] = useState<number[]>([]);
  const [durees, setDurees] = useState<Record<string, number>>(Object.fromEntries(plans.map((p, i) => [String(i), props.durees?.[i] ?? p.duree])));
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState(oeuvres0.length ? [] : crea.tableaux);
  const thumbs = useSigned([...oeuvres0.map((o) => o.image), ...crea.tableaux.map((id) => fichiers.get(id) ?? null)]);

  const [donnees, setDonnees] = useState<Donnees | null>(null);
  const [montage, setMontage] = useState<PlanMontage[] | null>(null);
  const [planSel, setPlanSel] = useState(0);
  const touche = useRef(false);
  const charge = useCallback((d: Donnees) => { setDonnees(d); setMontage(d.montage ?? montageDeBase(d.base)); }, []);
  const changeMontage = (m: PlanMontage[]) => { touche.current = true; setMontage(m); };
  const cible = useMemo(() => {
    if (!montage || !donnees) return undefined;
    let t = 0;
    for (let i = 0; i < planSel && i < montage.length; i++) t += montage[i].duree ?? (montage[i].base >= 0 ? donnees.base[montage[i].base]?.duree ?? 4 : 4);
    return t + 0.05;
  }, [planSel, donnees]); // eslint-disable-line react-hooks/exhaustive-deps
  const estHistoire = plans.some((p) => p.style === "story");
  const brouillon = useMemo<Brouillon>(() => ({
    accroche: crea.hook_texte ? { avant: crea.hook_texte, apres: accroche } : undefined,
    histoire: props.histoire ? { avant: props.histoire, apres: histoire } : undefined,
    texte: { taille, ...(position ? { position } : {}), ...(styleTexte ? { style: styleTexte } : {}), ...(estHistoire ? { apparition, image: hautImage, rythme, accent } : {}) },
    durees,
    points,
    ...(montage ? { montage } : {}),
  }), [crea.hook_texte, accroche, props.histoire, histoire, taille, position, styleTexte, estHistoire, apparition, hautImage, rythme, accent, durees, points, montage]);
  function move(k: number) { setOrdre((o) => { const n = [...o]; [n[k - 1], n[k]] = [n[k], n[k - 1]]; return n; }); }
  async function save() {
    const changes: Record<string, unknown> = {};
    if (accroche.trim() && accroche.trim() !== (crea.hook_texte ?? "")) changes.accroche = accroche.trim();
    if (musique && musique !== crea.musique) changes.musique = musique;
    if (taille !== (props.texte?.taille ?? 1) || position !== props.texte?.position) changes.texte = { taille, ...(position ? { position } : {}) };
    if (ordre.length !== oeuvres0.length || ordre.some((n, i) => n !== i + 1)) changes.ordre_oeuvres = ordre;
    if (remplacer.length) changes.remplacer_oeuvres = remplacer.map((n) => ordre.indexOf(n) + 1).filter((n) => n > 0);
    const d = Object.fromEntries(Object.entries(durees).filter(([k, v]) => v !== (props.durees?.[Number(k)] ?? plans[Number(k)]?.duree)));
    if (Object.keys(d).length) changes.durees = d;
    if (histoire.trim() && histoire.trim() !== (props.histoire ?? "")) changes.histoire = histoire.trim();
    if (pseudo.trim() && pseudo.trim() !== (props.pseudo ?? "")) changes.pseudo = pseudo.trim();
    if (reaction && reaction !== reaction0) changes.reaction = reaction;
    if (points.join("|") !== (props.points ?? ["", "", ""]).join("|")) changes.points = points;
    if (!outroOn && props.outro !== false) changes.outro = false;
    else if (outroOn && (props.outro === false || outroTexte !== (props.outro ? props.outro.texte ?? "" : "") || outroSous !== (props.outro ? props.outro.sous ?? "" : ""))) changes.outro = { texte: outroTexte, sous: outroSous };
    if (demo && demo !== (crea.props as { demo?: string }).demo) changes.demo = demo;
    if (styleTexte && styleTexte !== props.texte?.style) changes.texte = { ...((changes.texte as object | undefined) ?? {}), style: styleTexte };
    if (estHistoire) {
      const t: Reglage = {};
      if (apparition !== (props.texte?.apparition ?? "tout")) t.apparition = apparition;
      if (hautImage !== (props.texte?.image ?? 0.36)) t.image = hautImage;
      if (rythme !== (props.texte?.rythme ?? 2.2)) t.rythme = rythme;
      if (accent !== (props.texte?.accent ?? "#FF9F1C")) t.accent = accent;
      if (Object.keys(t).length) changes.texte = { ...((changes.texte as object | undefined) ?? {}), ...t };
    }
    if (!voixId && props.voix) changes.voix = null;
    else if (voixId && voixTexte.trim() && (voixId !== props.voix?.id || voixTexte.trim() !== props.voix?.texte)) changes.voix = { id: voixId, texte: voixTexte.trim() };
    if (photos.length && photos.join() !== crea.tableaux.join()) changes.tableaux = photos;
    if (touche.current && montage) changes.montage = montage;
    if (!Object.keys(changes).length) return onClose();
    setBusy(true);
    const res = (await post({ action: "modifier", id: crea.id, changes })) as { error?: string; rendu?: string | null };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast("Modifiée · nouveau rendu en cours");
    if (res.rendu) toast.error(`Rendu pas lancé : ${res.rendu}`);
    void genCreasStore.load();
    onClose();
  }

  const label = "text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" onClick={onClose}>
    <div className="grid h-full max-h-full w-full max-w-[1020px] grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden rounded-xl sm:grid-rows-[minmax(0,1fr)] border border-line bg-background p-3 shadow-xl sm:grid-cols-[minmax(0,330px)_1fr]" onClick={(e) => e.stopPropagation()}>
    <div className="mx-auto w-full max-w-[330px]"><Apercu id={crea.id} brouillon={brouillon} onDonnees={charge} cible={cible} /><p className="mt-1 text-center text-[10.5px] text-muted-foreground">Aperçu en direct · la musique change au rendu</p></div>
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
      {donnees && montage && <Timeline base={donnees.base} sources={donnees.sources} montage={montage} onChange={changeMontage} sel={Math.min(planSel, montage.length - 1)} onSel={setPlanSel} />}
      {(crea.props as { fidele?: Fidele }).fidele && <Original f={(crea.props as { fidele: Fidele }).fidele} montage={montage ?? []} sel={planSel} onSel={setPlanSel} />}
      {crea.hook_texte !== null && <label className="flex flex-col gap-1"><span className={label}>Accroche</span><textarea value={accroche} onChange={(e) => setAccroche(e.target.value)} rows={2} className={cn(field, "h-auto py-1 text-[12px]")} /></label>}
      <div className="flex flex-col gap-1"><span className={label}>Musique</span>
        <select value={musique} onChange={(e) => setMusique(e.target.value)} aria-label="Musique" className={cn(field, "h-7 text-[12px]")}>
          {!musique && <option value="">—</option>}
          {sons.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
        </select>
        <label className="flex cursor-pointer items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"><input type="file" accept="audio/*,video/*" disabled={envoi} onChange={(e) => { void importSon(e.target.files?.[0]); e.target.value = ""; }} className="sr-only" /><Plus className="size-3" aria-hidden />{envoi ? "Envoi…" : "Importer un son"}</label>
      </div>
      {(props.voix || (voixList?.length ?? 0) > 0) && (
        <div className="flex flex-col gap-1"><span className={label}>Voix-off</span>
          <select value={voixId} onChange={(e) => setVoixId(e.target.value)} className={cn(field, "h-7 text-[12px]")}>
            <option value="">Aucune</option>
            {voixList?.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
            {props.voix && !voixList?.some((v) => v.id === props.voix?.id) && <option value={props.voix.id}>Voix actuelle</option>}
          </select>
          {voixId && <textarea value={voixTexte} onChange={(e) => setVoixTexte(e.target.value)} rows={3} placeholder="Ce que dit la voix" className={cn(field, "h-auto py-1 text-[12px]")} />}
        </div>
      )}
      <div className="flex flex-col gap-1"><span className={label}>Texte</span>
        <div className="flex items-center gap-2">
          <input type="range" min={0.6} max={1.6} step={0.1} value={taille} onChange={(e) => setTaille(Number(e.target.value))} aria-label="Taille du texte" className="flex-1 accent-foreground" />
          <span className="w-8 text-right font-mono text-[11px]">×{taille.toFixed(1)}</span>
        </div>
        <div className="flex gap-1">{(["haut", "centre", "bas"] as const).map((p) => <button key={p} type="button" className={chip(position === p)} onClick={() => setPosition(position === p ? undefined : p)}>{p}</button>)}</div>
        <div className="flex flex-wrap gap-1">{STYLES_TEXTE.map(([v, l]) => <button key={v} type="button" className={chip((styleTexte ?? "boite") === v)} onClick={() => setStyleTexte(v)}>{l}</button>)}</div>
      </div>
      {estHistoire && (
        <div className="flex flex-col gap-1"><span className={label}>Histoire · mise en page</span>
          <div className="flex gap-1">{([["tout", "Texte d'un coup"], ["progressif", "Paragraphe par paragraphe"]] as const).map(([v, l]) => <button key={v} type="button" className={chip(apparition === v)} onClick={() => setApparition(v)}>{l}</button>)}</div>
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Images<input type="range" min={0.2} max={0.6} step={0.02} value={hautImage} onChange={(e) => setHautImage(Number(e.target.value))} className="flex-1 accent-foreground" /><span className="w-9 text-right font-mono">{Math.round(hautImage * 100)} %</span></label>
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Défilé<input type="range" min={0.8} max={5} step={0.2} value={rythme} onChange={(e) => setRythme(Number(e.target.value))} className="flex-1 accent-foreground" /><span className="w-9 text-right font-mono">{rythme.toFixed(1)} s</span></label>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">Surlignage
            {["#FF9F1C", "#FFD60A", "#FF5C5C", "#4CD964", "#5AC8FA", "#FFFFFF"].map((c) => <button key={c} type="button" onClick={() => setAccent(c)} aria-label={c} className={cn("size-5 rounded-full border", accent === c ? "border-foreground ring-2 ring-foreground/30" : "border-line")} style={{ background: c }} />)}
          </div>
        </div>
      )}
      {props.histoire !== undefined && <label className="flex flex-col gap-1"><span className={label}>Histoire</span><textarea value={histoire} onChange={(e) => setHistoire(e.target.value)} rows={6} className={cn(field, "h-auto py-1 text-[12px]")} /><span className="text-[10.5px] text-muted-foreground">Un paragraphe par ligne · *mots* en orange</span></label>}
      {reactions.length > 0 && (
        <div className="flex flex-col gap-1"><span className={label}>Réaction · {reactions.length}</span>
          <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">{reactions.slice(0, 40).map((a) => { const u = reactThumbs[a.fichier]; return (
            <button key={a.id} type="button" onClick={() => setReaction(a.id)} title={a.nom} className={cn("relative h-16 w-9 shrink-0 overflow-hidden rounded border-2 bg-muted", reaction === a.id ? "border-now" : "border-transparent opacity-80 hover:opacity-100")}>
              {u ? (a.type === "video" ? <video src={u} muted playsInline preload="metadata" className="size-full object-cover" /> : <img src={u} alt="" className="size-full object-cover" />) : <span className="block size-full bg-muted" />}
            </button>
          ); })}</div>
        </div>
      )}
      {props.pseudo !== undefined && <label className="flex flex-col gap-1"><span className={label}>Pseudo</span><input value={pseudo} onChange={(e) => setPseudo(e.target.value)} className={cn(field, "h-7 text-[12px]")} /></label>}
      {plans.some((p) => p.style === "demo") && (
        <div className="flex flex-col gap-1"><span className={label}>Démo</span>
          <div className="flex flex-wrap gap-1">{DEMOS.map(([v, l]) => <button key={v} type="button" className={chip(demo === v)} onClick={() => setDemo(v)}>{l}</button>)}</div>
          {[0, 1, 2].map((i) => <input key={i} value={points[i] ?? ""} onChange={(e) => setPoints((l) => { const n = [...l]; n[i] = e.target.value; return n; })} placeholder={i === 0 ? "Par défaut" : ""} className={cn(field, "h-7 text-[12px]")} />)}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={outroOn} onChange={(e) => setOutroOn(e.target.checked)} className="accent-foreground" /><span className={label}>Outro</span></label>
        {outroOn && <><input value={outroTexte} onChange={(e) => setOutroTexte(e.target.value)} placeholder="Phrase de fin (par défaut)" className={cn(field, "h-7 text-[12px]")} /><input value={outroSous} onChange={(e) => setOutroSous(e.target.value)} placeholder="Bouton (par défaut)" className={cn(field, "h-7 text-[12px]")} /></>}
      </div>
      {ordre.length > 0 && (
        <div className="flex flex-col gap-1"><span className={label}>Œuvres</span>
          {ordre.map((n, k) => { const o = oeuvres0[n - 1]; const swap = remplacer.includes(n); return (
            <div key={n} className={cn("flex items-center gap-1.5", swap && "opacity-50")}>
              {thumbs[o.image] ? <img src={thumbs[o.image]} alt="" className="size-7 shrink-0 rounded object-cover" /> : <span className="size-7 shrink-0 rounded bg-muted" />}
              <span className="min-w-0 flex-1 truncate text-[11.5px]" title={o.titre}>{swap ? "Remplacée au rendu" : o.titre}</span>
              <button type="button" disabled={k === 0} onClick={() => move(k)} className="text-muted-foreground hover:text-foreground disabled:opacity-30" aria-label="Monter"><ArrowUp className="size-3" /></button>
              <button type="button" onClick={() => setRemplacer((r) => (swap ? r.filter((x) => x !== n) : [...r, n]))} className={cn("hover:text-foreground", swap ? "text-foreground" : "text-muted-foreground")} aria-label="Remplacer"><Shuffle className="size-3" /></button>
              <button type="button" disabled={ordre.length <= 1} onClick={() => { setOrdre((o) => o.filter((x) => x !== n)); setRemplacer((r) => r.filter((x) => x !== n)); }} className="text-muted-foreground hover:text-bad disabled:opacity-30" aria-label="Retirer"><X className="size-3" /></button>
            </div>
          ); })}
        </div>
      )}
      {photos.length > 0 && (
        <div className="flex flex-col gap-1"><span className={label}>Photos · {photos.length}</span>
          <div className="flex flex-wrap gap-1">{photos.map((id, k) => { const f = fichiers.get(id); return (
            <div key={id} className="group relative size-11 shrink-0 overflow-hidden rounded">
              {f && thumbs[f] ? <img src={thumbs[f]} alt="" className="size-full object-cover" /> : <span className="block size-full bg-muted" />}
              <div className="absolute inset-0 flex items-start justify-between p-0.5 opacity-0 transition-opacity duration-100 group-hover:opacity-100">
                <button type="button" disabled={k === 0} onClick={() => setPhotos((l) => { const n = [...l]; [n[k - 1], n[k]] = [n[k], n[k - 1]]; return n; })} className="rounded bg-black/60 p-0.5 text-white disabled:opacity-0" aria-label="Avancer"><ArrowUp className="size-3 -rotate-90" /></button>
                <button type="button" disabled={photos.length <= 3} onClick={() => setPhotos((l) => l.filter((x) => x !== id))} className="rounded bg-black/60 p-0.5 text-white disabled:opacity-0" aria-label="Retirer"><X className="size-3" /></button>
              </div>
            </div>
          ); })}</div>
        </div>
      )}
      <div className="sticky bottom-0 -mb-px flex gap-1 border-t border-line bg-background pt-2 pb-0.5">
        <button type="button" disabled={busy} onClick={() => void save()} className={cn(btnMain, "h-7 flex-1 px-2 text-[12px]")}>{busy ? "Envoi…" : "Re-rendre"}</button>
        <button type="button" onClick={onClose} className={cn(btn, "h-7 px-2 text-[12px]")}>Annuler</button>
      </div>
    </div>
    </div>
    </div>
  );
}

/** Modifier une créa en une phrase : « mets du Satie », « texte plus gros », « remplace la 3e œuvre ». */
/** Décliner une créa dans d'autres langues : même montage, textes traduits. */
function Traduire({ crea, onClose }: { crea: GenCrea; onClose: () => void }) {
  const [choix, setChoix] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const r = (await post({ action: "traduire", id: crea.id, langues: choix })) as { reponse?: string; error?: string; rendu?: string };
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    toast.success(r.reponse ?? "Traductions lancées");
    if (r.rendu) toast.error(`Rendu pas lancé : ${r.rendu}`);
    void genCreasStore.load();
    onClose();
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-line p-1.5" role="group" aria-label="Traduire en">
      <span className="px-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Même montage, en</span>
      <div className="flex flex-wrap gap-1">
        {Object.entries(LANGUES).filter(([k]) => k !== crea.langue).map(([k, v]) => <button key={k} type="button" onClick={() => setChoix((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} className={cn("h-6 rounded-md border px-1.5 text-[11px]", choix.includes(k) ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")} title={v}>{k.toUpperCase()}</button>)}
      </div>
      <button type="button" disabled={busy || !choix.length} onClick={() => void go()} className={cn(btnMain, "h-7 text-[12px]")}>{busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Languages className="size-3" aria-hidden />} Traduire{choix.length ? ` · ${choix.length}` : ""}</button>
    </div>
  );
}

const VARIABLES = [["accroche", "L'accroche"], ["musique", "La musique"], ["texte", "Le style du texte"]] as const;

/** Itérer une gagnante : 3 copies où une seule chose change. */
function Iterer({ crea, onClose }: { crea: GenCrea; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function go(variable: string) {
    setBusy(variable);
    const r = (await fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "iterer", id: crea.id, texte: variable, n: 3 }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as { reponse?: string; error?: string; rendu?: string };
    setBusy(null);
    if (r.error) return void toast.error(r.error);
    toast.success(r.reponse ?? "Variantes lancées");
    if (r.rendu) toast.error(`Rendu pas lancé : ${r.rendu}`);
    void genCreasStore.load();
    onClose();
  }
  return (
    <div className="flex flex-col gap-1 rounded-md border border-line p-1.5" role="group" aria-label="Que changer ?">
      <span className="px-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">3 variantes, changer seulement</span>
      {VARIABLES.map(([v, l]) => <button key={v} type="button" disabled={!!busy} onClick={() => void go(v)} className="flex h-7 items-center gap-1.5 rounded px-1.5 text-left text-[12px] hover:bg-muted disabled:opacity-50">{busy === v ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Shuffle className="size-3" aria-hidden />}{l}</button>)}
    </div>
  );
}

type Fidele = { video: string; duree: number; plans: { debut: number; duree: number; type: string; texte_original: string; texte: string }[] };

/** Recréation fidèle : la pub d'origine à côté, plan par plan (son texte, le nôtre). Un clic sur un plan le sélectionne des deux côtés. */
function Original({ f, montage, sel, onSel }: { f: Fidele; montage: { texte?: string; duree?: number }[]; sel: number; onSel: (i: number) => void }) {
  const [url, setUrl] = useState<string>();
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { void supabaseBrowser().storage.from("creas").createSignedUrl(f.video, 3600).then(({ data }) => setUrl(data?.signedUrl)); }, [f.video]);
  const choisir = (i: number) => { onSel(i); if (video.current) { video.current.currentTime = f.plans[i]?.debut ?? 0; void video.current.play().catch(() => {}); } };
  return (
    <details open className="rounded-lg border border-line p-2">
      <summary className="cursor-pointer text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Original · {f.plans.length} plans · {f.duree.toFixed(1)} s</summary>
      <div className="mt-2 grid grid-cols-[110px_minmax(0,1fr)] gap-2">
        {url ? <video ref={video} src={url} controls playsInline className="aspect-[9/16] w-full rounded-md bg-black object-contain" /> : <div className="aspect-[9/16] rounded-md bg-muted" />}
        <ol className="flex max-h-[200px] flex-col gap-1 overflow-y-auto text-[11.5px]">
          {f.plans.map((p, i) => (
            <li key={i}>
              <button type="button" onClick={() => choisir(i)} className={cn("grid w-full grid-cols-[1.5rem_2.6rem_minmax(0,1fr)] gap-1 rounded px-1 py-0.5 text-left transition-colors duration-100", sel === i ? "bg-now/15" : "hover:bg-muted")}>
                <span className="font-mono text-faint">{i + 1}</span>
                <span className="font-mono text-muted-foreground">{p.duree.toFixed(1)}s</span>
                <span className="min-w-0">
                  <span className="block truncate text-muted-foreground" title={p.texte_original}>{p.texte_original || <i>{p.type}</i>}</span>
                  {montage[i]?.texte ? <span className="block truncate" title={montage[i].texte}>{montage[i].texte}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

function Commande({ id }: { id: string }) {
  const [ordre, setOrdre] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!ordre.trim() || busy) return;
    setBusy(true);
    const res = (await post({ action: "commander", id, ordre })) as { error?: string; reponse?: string; rendu?: string | null };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast(res.reponse ?? "C'est fait.");
    if (res.rendu) toast.error(`Rendu pas lancé : ${res.rendu}`);
    setOrdre("");
    void genCreasStore.load();
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="relative">
      <input value={ordre} onChange={(e) => setOrdre(e.target.value)} disabled={busy} placeholder={busy ? "Je m'en occupe…" : "Commander une modif…"} aria-label="Commander une modification" className={cn(field, "h-7 w-full pr-7 text-[12px]")} />
      <button type="submit" disabled={busy || !ordre.trim()} className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground disabled:opacity-40" aria-label="Envoyer"><CornerDownLeft className="size-3.5" /></button>
    </form>
  );
}

function Hooks({ slug, langue, all }: { slug: string; langue: string; all: GenHook[] }) {
  const hooks = all.filter((h) => h.langue === langue);
  const me = useMe();
  const [texte, setTexte] = useState("");
  const [variantes, setVariantes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const nextCode = () => `h${Math.max(0, ...all.map((h) => Number(h.code.replace(/\D/g, "")) || 0)) + 1}`;
  function add(t: string) {
    const v = t.trim();
    if (!v) return;
    void genHooksStore.insert({ id: newId(), app_slug: slug, langue, code: nextCode(), texte: v, actif: true, created_by: me.short, created_at: new Date().toISOString() });
  }
  async function propose() {
    setBusy(true);
    const res = (await post({ action: "variantes", app: slug, langue })) as { variantes?: string[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setVariantes(res.variantes ?? []);
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
      {[...hooks].sort((a, b) => (Number(a.code.slice(1)) || 0) - (Number(b.code.slice(1)) || 0)).map((h) => (
        <div key={h.id} className="group flex items-center gap-2">
          <button type="button" onClick={() => void genHooksStore.update(h.id, { actif: !h.actif })} className={cn("grid size-4 shrink-0 place-items-center rounded border", h.actif ? "border-good bg-good text-background" : "border-line-strong")} aria-label={h.actif ? "Désactiver" : "Activer"}>{h.actif && <Check className="size-3" />}</button>
          <span className="w-9 shrink-0 font-mono text-[11px] text-muted-foreground">{h.code}</span>
          <input defaultValue={h.texte} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== h.texte && void genHooksStore.update(h.id, { texte: e.target.value.trim() })} aria-label="Accroche" className={cn("min-w-0 flex-1 bg-transparent text-[13px] outline-none", !h.actif && "text-muted-foreground line-through")} />
          <button type="button" onClick={() => void genHooksStore.remove(h.id)} className="text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad" aria-label="Supprimer"><X className="size-3.5" /></button>
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); add(texte); setTexte(""); }} className="mt-1 flex gap-2">
        <input value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Nouvelle accroche" aria-label="Nouvelle accroche" className={cn(field, "h-8 flex-1")} />
        <button type="submit" disabled={!texte.trim()} className={cn(btn, "h-8")}><Plus className="size-3.5" aria-hidden /> Ajouter</button>
        <button type="button" disabled={busy} onClick={() => void propose()} className={cn(btn, "h-8")}><Sparkles className={cn("size-3.5", busy && "animate-pulse")} aria-hidden /> Variantes IA</button>
      </form>
      {variantes && (
        <div className="mt-1 flex flex-col gap-1 border-t border-line pt-2">
          {variantes.map((v) => (
            <div key={v} className="flex items-center gap-2 text-[13px]">
              <span className="flex-1">{v}</span>
              <button type="button" onClick={() => { add(v); setVariantes((l) => l?.filter((x) => x !== v) ?? null); }} className={cn(btn, "h-7 px-2 text-[12px]")}><Plus className="size-3" aria-hidden /> Garder</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Démos filmées à la main (l'app dans un vrai téléphone) : on les dépose entières, le montage en prend un passage. */
export function DemosFilmees({ slug }: { slug: string }) {
  const me = useMe();
  const demos = useRows(adsAssetsStore).filter((a) => a.type === "video" && a.app_slug === slug && a.tags.includes("demo-filmee")).sort((a, b) => b.created_at.localeCompare(a.created_at));
  // Plusieurs vidéos en même temps : 3 envois en parallèle, la progression de chacune affichée.
  const [envois, setEnvois] = useState<Record<string, { nom: string; pct: number }>>({});
  const busy = Object.keys(envois).length;
  const urls = useSigned(demos.map((d) => d.fichier));
  async function envoyer(file: File) {
    const id = newId();
    setEnvois((e) => ({ ...e, [id]: { nom: file.name, pct: 0 } }));
    // Durée lue dans le navigateur : le montage choisit un passage qui tient dedans.
    const secondes = await new Promise<number | null>((ok) => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { ok(Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null); URL.revokeObjectURL(v.src); }; v.onerror = () => ok(null); v.src = URL.createObjectURL(file); });
    const ext = (file.name.split(".").pop() ?? "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const path = `assets/${slug}/demos/${id}.${ext}`;
    const err = await uploadGros("creas", path, file, (pct) => setEnvois((e) => (e[id] ? { ...e, [id]: { ...e[id], pct } } : e)));
    if (err) toast.error(`${file.name} : ${/maximum allowed size|exceeded/i.test(err) ? "trop lourde pour la limite d'envoi de Supabase (Storage › Settings)" : err}`);
    else {
      await adsAssetsStore.insert({ id, app_slug: slug, type: "video", nom: file.name.replace(/\.[^.]+$/, ""), fichier: path, taille: file.size, tags: ["demo-filmee"], formats: [], source: `filmee:${id}`, licence: "Notre app", meta: { secondes }, created_by: me.short, created_at: new Date().toISOString() });
      // L'IA la découpe en passages (le fil qui défile, un tableau en plein écran…) pour que chaque créa montre ce que dit son accroche.
      void fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "analyser_demo", id }) }).then((r) => r.json()).then((r: { moments?: unknown[]; error?: string }) => { if (r.moments) { toast.success(`${file.name} : ${r.moments.length} passages repérés`); void adsAssetsStore.load(); } else toast.error(`${file.name} : ${r.error ?? "analyse impossible"}`); }).catch(() => toast.error(`${file.name} : analyse impossible`));
    }
    setEnvois((e) => { const { [id]: _fini, ...reste } = e; void _fini; return reste; });
  }
  async function upload(files: FileList | null) {
    const file = Array.from(files ?? []).filter((f) => f.type.startsWith("video/") || /\.(mov|mp4|m4v|webm)$/i.test(f.name));
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(3, file.length) }, async () => { while (i < file.length) await envoyer(file[i++]); }));
  }
  async function remove(d: AdsAsset) {
    await supabaseBrowser().storage.from("creas").remove([d.fichier]);
    void adsAssetsStore.remove(d.id);
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold">Démos filmées</h3>
        <label className={cn(btn, "h-8 cursor-pointer text-[12.5px]")}>
          <Upload className="size-3.5" aria-hidden /> {busy ? `Envoi (${busy})… ajouter` : "Déposer des vidéos"}
          <input type="file" accept="video/*,.mov,.mp4,.m4v" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        </label>
        <span className="text-[12px] text-muted-foreground">Entières, sans couper : chaque créa en prend un passage différent.</span>
      </div>
      {busy > 0 && (
        <ul className="flex flex-col gap-1">
          {Object.entries(envois).map(([id, e]) => (
            <li key={id} className="flex items-center gap-2 text-[12px]">
              <span className="w-48 truncate">{e.nom}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-foreground transition-[width] duration-150" style={{ width: `${e.pct}%` }} /></span>
              <span className="w-10 text-right font-mono text-muted-foreground">{e.pct} %</span>
            </li>
          ))}
        </ul>
      )}
      {demos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {demos.map((d) => (
            <figure key={d.id} className="group relative w-24 overflow-hidden rounded-lg border border-line bg-muted">
              {urls[d.fichier] ? <video src={urls[d.fichier]} muted loop playsInline autoPlay className="aspect-[9/16] w-full object-cover" /> : <div className="aspect-[9/16]" />}
              {typeof (d.meta as { secondes?: number } | null)?.secondes === "number" && <span className="absolute bottom-1 left-1 rounded bg-foreground/80 px-1 font-mono text-[10px] text-background">{Math.round((d.meta as { secondes: number }).secondes)} s{(d.meta as { langue?: string }).langue ? ` · ${(d.meta as { langue: string }).langue.toUpperCase()}` : ""}</span>}
              <button type="button" onClick={() => void remove(d)} aria-label="Retirer" className="absolute top-1 right-1 inline-flex size-6 items-center justify-center rounded-md bg-card/90 text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad"><Trash2 className="size-3" /></button>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
