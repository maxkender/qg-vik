"use client";

import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/700.css";
import { Player, type PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, useState } from "react";
import { FPS, appliquerMontage, totalFrames, type Plan, type PlanMontage, type RenderProps, type Reglage, type SourceDemo } from "@/lib/gen/recipe";
import { Crea } from "../../../renderer/src/Crea";

/** Ce qui a changé dans l'éditeur et pas encore enregistré : appliqué tout de suite à l'aperçu. */
export type Brouillon = {
  accroche?: { avant: string; apres: string };
  histoire?: { avant: string; apres: string };
  texte?: Reglage;
  durees?: Record<string, number>;
  points?: string[];
  musique?: string | null;
  /** Le montage en cours dans la timeline (plans, durées, coupes, sources…). */
  montage?: PlanMontage[];
};
export type Donnees = { base: Plan[]; sources: SourceDemo[]; montage: PlanMontage[] | null };

function appliquer(base: RenderProps, idx: number[], b: Brouillon): RenderProps {
  const remplace = (v: string) => {
    if (b.accroche && b.accroche.avant && v === b.accroche.avant) return b.accroche.apres;
    if (b.histoire && b.histoire.avant && v === b.histoire.avant) return b.histoire.apres;
    return v;
  };
  return {
    ...base,
    ...(b.musique !== undefined ? { musique: b.musique } : {}),
    texte: { ...(base.texte ?? {}), ...(b.texte ?? {}) },
    plans: base.plans.map((p, i) => ({
      ...p,
      duree: b.montage ? p.duree : b.durees?.[String(idx[i] ?? i)] ?? p.duree,
      textes: Object.fromEntries(Object.entries(p.textes).map(([k, v]) => [k, remplace(v)])),
      ...(p.style === "demo" && b.points?.some(Boolean) ? { points: b.points.filter(Boolean) } : {}),
    })),
  };
}

/** Aperçu en direct d'une créa : le même moteur que le rendu final, joué dans le navigateur. */
export function Apercu({ id, brouillon, onDonnees, cible }: { id: string; brouillon: Brouillon; onDonnees?: (d: Donnees) => void; cible?: number }) {
  const [base, setBase] = useState<{ props: RenderProps; idx: number[]; sources: SourceDemo[] } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const player = useRef<PlayerRef>(null);
  useEffect(() => {
    let vivant = true;
    void fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "props", id }) })
      .then((r) => r.json())
      .then((j: { props?: RenderProps; idx?: number[]; base?: Plan[]; sources?: SourceDemo[]; montage?: PlanMontage[] | null; error?: string }) => {
        if (!vivant) return;
        if (!j.props) return setErreur(j.error ?? "Aperçu impossible.");
        // On part des plans de base : le montage (enregistré ou en cours) est appliqué ici, en direct.
        const plans = j.base ?? j.props.plans;
        setBase({ props: { ...j.props, plans }, idx: j.idx ?? [], sources: j.sources ?? [] });
        onDonnees?.({ base: plans, sources: j.sources ?? [], montage: j.montage ?? null });
      })
      .catch(() => vivant && setErreur("Réseau"));
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const props = useMemo(() => {
    if (!base) return null;
    const p = appliquer(base.props, base.idx, brouillon);
    return { ...p, plans: appliquerMontage(p.plans, brouillon.montage, base.sources) };
  }, [base, brouillon]);
  // Aller au plan choisi dans la timeline.
  useEffect(() => { if (cible != null && player.current) player.current.seekTo(Math.round(cible * FPS)); }, [cible]);
  if (erreur) return <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg bg-muted p-4 text-center text-[12px] text-muted-foreground">{erreur}</div>;
  if (!props) return <div className="aspect-[9/16] w-full animate-pulse rounded-lg bg-muted" />;
  return (
    <Player
      ref={player}
      component={Crea}
      inputProps={props}
      durationInFrames={Math.max(1, totalFrames(props))}
      fps={FPS}
      compositionWidth={1080}
      compositionHeight={1920}
      controls
      loop
      autoPlay
      acknowledgeRemotionLicense
      style={{ width: "100%", aspectRatio: "9 / 16", borderRadius: 10, overflow: "hidden", background: "#000" }}
    />
  );
}
