"use client";

import { useRef } from "react";
import { ArrowLeft, ArrowRight, Copy, Plus, Scissors, Trash2 } from "lucide-react";
import { TRANSITIONS, type Plan, type PlanMontage, type SourceDemo } from "@/lib/gen/recipe";
import { field } from "@/components/dev/ui";
import { cn } from "@/lib/utils";

const NOM: Record<string, string> = { centered_text: "Accroche", lockscreen: "Écran verrouillé", image: "Image", homescreen: "Écran d'accueil", montage: "Montage", demo: "Démo", story: "Histoire", tweet: "Tweet", reaction: "Réaction", outro: "Fin" };
const chip = (on: boolean) => cn("h-6 shrink-0 rounded-md border px-1.5 text-[11px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");

/** Le montage par défaut : les plans de la recette, dans l'ordre, sans réglage. */
export const montageDeBase = (base: Plan[]): PlanMontage[] => base.map((_, i) => ({ base: i }));

/** Le plan tel qu'il sortira (durée, texte, source), pour l'afficher dans la timeline. */
function vu(base: Plan[], m: PlanMontage, sources: SourceDemo[]) {
  const b = m.base === -1 ? null : base[m.base];
  const style = b?.style ?? "demo";
  const src = m.source ? sources.find((s) => s.id === m.source) : null;
  const variante = src ? (src.kind === "irl" ? "filmee" : "ecran") : b?.variante;
  const nom = style === "demo" ? (variante === "filmee" ? "Démo IRL" : "Démo écran") : NOM[style] ?? style;
  const texte = m.texte ?? (style === "demo" ? (b?.points ?? []).join("\n") : Object.entries(b?.textes ?? {}).find(([k]) => k !== "pseudo" && k !== "sous")?.[1] ?? "");
  const video = style === "demo" || (style === "reaction" && b?.fond.type === "video");
  const secondes = src?.secondes ?? null;
  return { style, nom, duree: m.duree ?? b?.duree ?? 4, texte, video, secondes, debut: m.debut ?? (variante === "filmee" ? b?.filmee_debut : b?.debut) ?? 0 };
}

/** Timeline façon logiciel de montage : chaque plan se coupe, se raccourcit, s'accélère, se déplace ; on en ajoute. */
export function Timeline({ base, sources, montage, onChange, sel, onSel }: { base: Plan[]; sources: SourceDemo[]; montage: PlanMontage[]; onChange: (m: PlanMontage[]) => void; sel: number; onSel: (i: number) => void }) {
  const rows = montage.map((m) => vu(base, m, sources));
  const total = rows.reduce((s, r) => s + r.duree, 0);
  const barre = useRef<HTMLDivElement>(null);
  const set = (i: number, patch: Partial<PlanMontage>) => onChange(montage.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  const demoBase = base.findIndex((p) => p.style === "demo");

  // Tirer le bord droit d'un plan pour le raccourcir ou l'allonger.
  function tirer(i: number, e: React.PointerEvent) {
    e.preventDefault(); e.stopPropagation();
    const w = barre.current?.getBoundingClientRect().width ?? 1;
    const x0 = e.clientX, d0 = rows[i].duree;
    const move = (ev: PointerEvent) => set(i, { duree: Math.max(0.3, Math.round((d0 + ((ev.clientX - x0) / w) * Math.max(total, 1)) * 10) / 10) });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function deplacer(i: number, d: number) { const j = i + d; if (j < 0 || j >= montage.length) return; const n = [...montage]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); onSel(j); }
  function couper(i: number) {
    const r = rows[i], m = montage[i], moitie = Math.round((r.duree / 2) * 10) / 10;
    const suite: PlanMontage = { ...m, duree: Math.round((r.duree - moitie) * 10) / 10, ...(r.video ? { debut: Math.round((r.debut + moitie * (m.vitesse ?? 1)) * 10) / 10 } : {}) };
    const n = [...montage]; n.splice(i, 1, { ...m, duree: moitie }, suite); onChange(n);
  }
  function ajouter(kind: "ecran" | "irl") {
    const src = sources.find((s) => s.kind === kind);
    if (!src) return;
    const n = [...montage]; n.splice(sel + 1, 0, { base: demoBase, source: src.id, duree: 3, debut: 0 }); onChange(n); onSel(sel + 1);
  }

  const r = rows[sel], m = montage[sel];
  const label = "text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between"><span className={label}>Montage</span><span className="font-mono text-[11px] text-muted-foreground">{total.toFixed(1)} s</span></div>
      <div ref={barre} className="flex h-12 w-full gap-0.5 overflow-hidden rounded-md select-none">
        {rows.map((x, i) => (
          <div key={i} role="button" tabIndex={0} onClick={() => onSel(i)} onKeyDown={(e) => e.key === "Enter" && onSel(i)} style={{ flexGrow: x.duree, flexBasis: 0 }}
            className={cn("relative flex min-w-[34px] cursor-pointer flex-col justify-center overflow-hidden rounded px-1.5 text-left transition-colors duration-100", i === sel ? "bg-foreground text-background" : x.style === "demo" ? "bg-orange-500/15 hover:bg-orange-500/25" : "bg-muted hover:bg-muted/70")}>
            {i > 0 && montage[i].transition && montage[i].transition !== "fondu" && <span className="absolute top-0.5 left-0.5 rounded-sm bg-orange-500 px-0.5 text-[8px] font-bold leading-tight text-white" title={`Transition : ${montage[i].transition}`}>{TRANSITIONS.find(([k]) => k === montage[i].transition)?.[1]}</span>}
            <span className="truncate text-[10.5px] font-semibold">{x.nom}</span>
            <span className="font-mono text-[10px] opacity-70">{x.duree.toFixed(1)}s</span>
            <span onPointerDown={(e) => tirer(i, e)} className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-orange-500/60" aria-label="Raccourcir ou allonger" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={chip(false)} onClick={() => deplacer(sel, -1)} disabled={sel === 0} aria-label="Avant"><ArrowLeft className="size-3" /></button>
        <button type="button" className={chip(false)} onClick={() => deplacer(sel, 1)} disabled={sel === montage.length - 1} aria-label="Après"><ArrowRight className="size-3" /></button>
        <button type="button" className={cn(chip(false), "inline-flex items-center gap-1")} onClick={() => couper(sel)}><Scissors className="size-3" />Couper</button>
        <button type="button" className={cn(chip(false), "inline-flex items-center gap-1")} onClick={() => { const n = [...montage]; n.splice(sel + 1, 0, { ...montage[sel] }); onChange(n); onSel(sel + 1); }}><Copy className="size-3" />Dupliquer</button>
        <button type="button" className={cn(chip(false), "inline-flex items-center gap-1 hover:text-bad")} disabled={montage.length <= 1} onClick={() => { onChange(montage.filter((_, k) => k !== sel)); onSel(Math.max(0, sel - 1)); }}><Trash2 className="size-3" />Supprimer</button>
        <span className="mx-1 h-4 w-px bg-line" />
        {sources.some((s) => s.kind === "ecran") && <button type="button" className={cn(chip(false), "inline-flex items-center gap-1")} onClick={() => ajouter("ecran")}><Plus className="size-3" />Démo écran</button>}
        {sources.some((s) => s.kind === "irl") && <button type="button" className={cn(chip(false), "inline-flex items-center gap-1")} onClick={() => ajouter("irl")}><Plus className="size-3" />Démo IRL</button>}
      </div>
      {r && m && (
        <div className="flex flex-col gap-1.5 rounded-md border border-line p-2">
          <div className="flex items-center justify-between"><span className="text-[12px] font-semibold">{sel + 1}. {r.nom}</span></div>
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Durée<input type="range" min={0.3} max={20} step={0.1} value={r.duree} onChange={(e) => set(sel, { duree: Number(e.target.value) })} className="flex-1 accent-foreground" /><span className="w-10 text-right font-mono">{r.duree.toFixed(1)} s</span></label>
          {r.video && <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Départ<input type="range" min={0} max={Math.max(5, r.secondes ?? 60)} step={0.1} value={r.debut} onChange={(e) => set(sel, { debut: Number(e.target.value) })} className="flex-1 accent-foreground" /><span className="w-10 text-right font-mono">{r.debut.toFixed(1)} s</span></label>}
          {r.video && <div className="flex items-center gap-1 text-[11px] text-muted-foreground">Vitesse {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => <button key={v} type="button" className={chip((m.vitesse ?? 1) === v)} onClick={() => set(sel, { vitesse: v })}>×{v}</button>)}</div>}
          {r.style === "demo" && sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">Vidéo
              <button type="button" className={chip(!m.source)} onClick={() => set(sel, { source: undefined, debut: undefined })}>Auto</button>
              {sources.map((s) => <button key={s.id} type="button" className={chip(m.source === s.id)} onClick={() => set(sel, { source: s.id, debut: 0 })}>{s.nom}</button>)}
            </div>
          )}
          {sel > 0 && <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">Transition {TRANSITIONS.map(([k, l]) => <button key={k} type="button" className={chip((m.transition ?? "fondu") === k)} onClick={() => set(sel, { transition: k === "fondu" ? undefined : k })}>{l}</button>)}</div>}
          {r.style !== "outro" && <textarea value={r.texte} onChange={(e) => set(sel, { texte: e.target.value })} rows={r.style === "story" ? 5 : 2} placeholder={r.style === "demo" ? "Une phrase par passage (une par ligne)" : "Texte de ce plan"} className={cn(field, "h-auto py-1 text-[12px]")} />}
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Hauteur du texte<input type="range" min={0} max={1} step={0.01} value={m.y ?? 0} onChange={(e) => set(sel, { y: Number(e.target.value) })} className="flex-1 accent-foreground" /><button type="button" className={chip(m.y == null)} onClick={() => set(sel, { y: undefined })}>auto</button></label>
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">Taille du texte<input type="range" min={0.5} max={2} step={0.05} value={m.taille ?? 1} onChange={(e) => set(sel, { taille: Number(e.target.value) })} className="flex-1 accent-foreground" /><span className="w-10 text-right font-mono">×{(m.taille ?? 1).toFixed(2)}</span></label>
        </div>
      )}
    </div>
  );
}
