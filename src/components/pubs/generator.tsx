"use client";

import { useState } from "react";
import { Check, ChevronDown, CornerDownLeft, Download, Plus, RefreshCw, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useFormats } from "@/components/pubs/library";
import { useSigned } from "@/components/pubs/signed";
import { adsAssetsStore, adsImageCatsStore, genCreasStore, genHooksStore } from "@/lib/data";
import { LANGUES } from "@/lib/pubs/lang";
import { newId, useRows } from "@/lib/store";
import type { GenCrea, GenHook } from "@/lib/types";
import { cn } from "@/lib/utils";

const post = (body: object) => fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const STATUT: Record<GenCrea["statut"], [string, string]> = { en_attente: ["En attente du rendu", "bg-muted text-muted-foreground"], rendu: ["À valider", "bg-now-soft text-now"], gardee: ["Gardée", "bg-good-soft text-good"], jetee: ["Jetée", "bg-muted text-muted-foreground"], erreur: ["Erreur", "bg-bad-soft text-bad"] };

/** Générateur de créas : tire au hasard tableaux × accroches × mots × musiques et fabrique des vidéos à valider. */
export function Generator({ slug }: { slug: string }) {
  const formats = useFormats().filter((f) => f.recette);
  const assets = useRows(adsAssetsStore);
  const hooks = useRows(genHooksStore).filter((h) => h.app_slug === slug);
  const creas = useRows(genCreasStore).filter((c) => c.app_slug === slug && c.statut !== "jetee").sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [format, setFormat] = useState("");
  const [langue, setLangue] = useState("fr");
  const [n, setN] = useState(5);
  const cats = useRows(adsImageCatsStore).filter((c) => c.usage !== "ads").sort((a, b) => a.sort_order - b.sort_order);
  const [fonds, setFonds] = useState("tableau");
  const [sonCat, setSonCat] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [vue, setVue] = useState<"valider" | "gardees" | "toutes">("valider");
  const [showHooks, setShowHooks] = useState(false);
  const fmt = format || formats[0]?.id || "";
  const tableaux = assets.filter((a) => a.type === "image" && a.tags.includes("tableau")).length;
  const musiques = assets.filter((a) => a.type === "son" && a.source).length;
  const sonCats = [...new Set(assets.filter((a) => a.type === "son").flatMap((a) => a.tags).filter((t) => !["musique", "musopen"].includes(t)))].sort();
  const langs = [...new Set(["fr", ...hooks.map((h) => h.langue)])];
  const actives = hooks.filter((h) => h.langue === langue && h.actif).length;
  const shown = creas.filter((c) => (vue === "valider" ? c.statut === "rendu" || c.statut === "en_attente" || c.statut === "erreur" : vue === "gardees" ? c.statut === "gardee" : true));

  async function run(action: string, extra: object = {}, label?: string) {
    setBusy(action);
    const res = (await post({ action, ...extra })) as { error?: string; ajoutes?: number; refuses?: number; creas?: unknown[]; rendu?: string | null };
    setBusy(null);
    if (res.error) { toast.error(res.error); return null; }
    if (res.rendu) toast.error(`Rendu pas lancé : ${res.rendu}`);
    if (label) toast(label.replace("{n}", String(res.ajoutes ?? res.creas?.length ?? 0)) + (res.refuses ? ` · ${res.refuses} écartés (nudité ou violence)` : ""));
    void adsAssetsStore.load();
    void genCreasStore.load();
    return res;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card p-2.5">
        <select value={fmt} onChange={(e) => { setFormat(e.target.value); if (e.target.value === "montage-nb") setFonds("genies-nb"); }} aria-label="Format" className={cn(field, "h-9")}>
          {formats.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
          {!formats.length && <option value="">Aucun format avec recette</option>}
        </select>
        <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-9")}>
          {langs.map((l) => <option key={l} value={l}>{LANGUES[l] ?? l.toUpperCase()}</option>)}
        </select>
        {(formats.find((f) => f.id === fmt)?.recette as { plans?: { fond?: string }[] } | undefined)?.plans?.some((p) => p.fond === "tableau") && (
          <select value={fonds} onChange={(e) => setFonds(e.target.value)} aria-label="Fonds" className={cn(field, "h-9")}>
            {cats.map((c) => <option key={c.id} value={c.id}>Fonds : {c.nom}</option>)}
          </select>
        )}
        {sonCats.length > 1 && (
          <select value={sonCat} onChange={(e) => setSonCat(e.target.value)} aria-label="Musique" className={cn(field, "h-9")}>
            <option value="">Musique : toutes</option>
            {sonCats.map((t) => <option key={t} value={t}>Musique : {t}</option>)}
          </select>
        )}
        <div className="flex gap-1">{[5, 10, 20].map((v) => <button key={v} type="button" className={chip(n === v)} onClick={() => setN(v)}>{v}</button>)}</div>
        <button type="button" disabled={!fmt || busy !== null} onClick={() => void run("preparer", { app: slug, format: fmt, langue, n, fonds, musique: sonCat }, "{n} créas en préparation")} className={btnMain}><Wand2 className="size-3.5" aria-hidden /> {busy === "preparer" ? "Tirage…" : "Générer"}</button>
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" disabled={busy !== null} onClick={() => void run("tableaux", {}, "{n} tableaux ajoutés")} className={cn(btn, "h-8 text-[12.5px]")}><RefreshCw className={cn("size-3.5", busy === "tableaux" && "animate-spin")} aria-hidden /> Tableaux <span className="font-mono">{tableaux}</span></button>
        <button type="button" disabled={busy !== null} onClick={() => void run("musiques", {}, "{n} musiques ajoutées")} className={cn(btn, "h-8 text-[12.5px]")}><RefreshCw className={cn("size-3.5", busy === "musiques" && "animate-spin")} aria-hidden /> Musiques <span className="font-mono">{musiques}</span></button>
        <button type="button" onClick={() => setShowHooks((v) => !v)} className={cn(btn, "h-8 text-[12.5px]")}>Accroches <span className="font-mono">{actives}</span><ChevronDown className={cn("size-3.5 transition-transform", showHooks && "rotate-180")} aria-hidden /></button>
      </div>

      {showHooks && <Hooks slug={slug} langue={langue} all={hooks} />}

      <div className="flex gap-1">
        {([["valider", "À valider"], ["gardees", "Gardées"], ["toutes", "Toutes"]] as const).map(([k, l]) => <button key={k} type="button" className={chip(vue === k)} onClick={() => setVue(k)}>{l} <span className="font-mono opacity-60">{k === "valider" ? creas.filter((c) => c.statut !== "gardee").length : k === "gardees" ? creas.filter((c) => c.statut === "gardee").length : creas.length}</span></button>)}
      </div>
      {!shown.length && <p className="text-[13px] text-muted-foreground">Rien ici.</p>}
      {creas.some((c) => c.statut === "en_attente") && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          {creas.filter((c) => c.statut === "en_attente").length} en attente · rendu sur GitHub, ~1 min par créa
          <button type="button" disabled={busy !== null} onClick={() => void run("rendre")} className={cn(btn, "h-7 px-2 text-[12px]")}><RefreshCw className="size-3" aria-hidden /> Relancer</button>
        </p>
      )}
      <Grid creas={shown} onAction={(action, id) => void run(action, { id })} />
    </>
  );
}

function Grid({ creas, onAction }: { creas: GenCrea[]; onAction: (action: "garder" | "jeter", id: string) => void }) {
  const urls = useSigned(creas.slice(0, 60).flatMap((c) => [c.fichier, c.apercu]));
  return (
    <div className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {creas.slice(0, 60).map((c) => {
        const src = c.fichier ? urls[c.fichier] : undefined;
        return (
          <article key={c.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-card">
            <div className="relative">
              {src ? <video src={src} poster={c.apercu ? urls[c.apercu] : undefined} controls loop playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" /> : <div className={cn("aspect-[9/16] w-full bg-muted", c.statut === "en_attente" && "animate-pulse")} />}
              <span className={cn("absolute top-1.5 left-1.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold", STATUT[c.statut][1])}>{STATUT[c.statut][0]}</span>
            </div>
            <div className="flex flex-col gap-1 p-2.5">
              <p className="truncate font-mono text-[11px] font-semibold" title={c.nom}>{c.nom}</p>
              {c.hook_texte && <p className="line-clamp-2 text-[12px]">{c.hook_texte}</p>}
              {c.mot && <p className="truncate text-[12px] text-muted-foreground"><span className="font-semibold text-foreground">{c.mot}</span> · {c.mot_def}</p>}
              {c.erreur && <p className="text-[11.5px] text-bad">{c.erreur}</p>}
              {c.statut !== "jetee" && <Commande id={c.id} />}
              <div className="mt-1 flex gap-1">
                {c.statut === "rendu" && <button type="button" onClick={() => onAction("garder", c.id)} className={cn(btnMain, "h-7 flex-1 px-2 text-[12px]")}><Check className="size-3" aria-hidden /> Garder</button>}
                {src && <a href={src} download={`${c.nom}.mp4`} className={cn(btn, "h-7 px-2 text-[12px]")} aria-label="Télécharger"><Download className="size-3" /></a>}
                <button type="button" onClick={() => onAction("jeter", c.id)} className={cn(btn, "h-7 px-2 text-[12px]", c.statut !== "rendu" && "ml-auto")} aria-label="Jeter"><Trash2 className="size-3" /></button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/** Modifier une créa en une phrase : « mets du Satie », « texte plus gros », « remplace la 3e œuvre ». */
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
