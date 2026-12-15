"use client";

import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/700.css";
import { Player } from "@remotion/player";
import { useEffect, useMemo, useState } from "react";
import { FPS, totalFrames, type RenderProps, type Reglage } from "@/lib/gen/recipe";
import { Crea } from "../../../renderer/src/Crea";

/** Ce qui a changé dans l'éditeur et pas encore enregistré : appliqué tout de suite à l'aperçu. */
export type Brouillon = {
  accroche?: { avant: string; apres: string };
  histoire?: { avant: string; apres: string };
  texte?: Reglage;
  durees?: Record<string, number>;
  points?: string[];
  musique?: string | null;
};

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
      duree: b.durees?.[String(idx[i] ?? i)] ?? p.duree,
      textes: Object.fromEntries(Object.entries(p.textes).map(([k, v]) => [k, remplace(v)])),
      ...(p.style === "demo" && b.points?.some(Boolean) ? { points: b.points.filter(Boolean) } : {}),
    })),
  };
}

/** Aperçu en direct d'une créa : le même moteur que le rendu final, joué dans le navigateur. */
export function Apercu({ id, brouillon }: { id: string; brouillon: Brouillon }) {
  const [base, setBase] = useState<{ props: RenderProps; idx: number[] } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    void fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "props", id }) })
      .then((r) => r.json())
      .then((j: { props?: RenderProps; idx?: number[]; error?: string }) => { if (!vivant) return; if (j.props) setBase({ props: j.props, idx: j.idx ?? [] }); else setErreur(j.error ?? "Aperçu impossible."); })
      .catch(() => vivant && setErreur("Réseau"));
    return () => { vivant = false; };
  }, [id]);
  const props = useMemo(() => (base ? appliquer(base.props, base.idx, brouillon) : null), [base, brouillon]);
  if (erreur) return <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg bg-muted p-4 text-center text-[12px] text-muted-foreground">{erreur}</div>;
  if (!props) return <div className="aspect-[9/16] w-full animate-pulse rounded-lg bg-muted" />;
  return (
    <Player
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
