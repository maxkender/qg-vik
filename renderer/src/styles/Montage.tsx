import { AbsoluteFill, Img, Sequence, interpolate, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type Oeuvre } from "../../../src/lib/gen/recipe";

/** Les coupes du montage : sur les temps forts de la musique, entre 0,35 s et 0,9 s par image. */
export function cuts(beats: number[], start: number, duree: number): number[] {
  const out = [0];
  let last = 0;
  for (const b of beats.map((x) => x - start).filter((x) => x > 0 && x < duree - 0.3)) {
    while (b - last > 0.9) { last += 0.7; out.push(last); }
    if (b - last >= 0.35) { out.push(b); last = b; }
  }
  while (duree - last > 1.1) { last += 0.7; out.push(last); }
  return out;
}

type Shot = { o: Oeuvre; fx: "punch" | "detail" | "glisse" | "flash" | "monte"; x: number; y: number };
const FX: Shot["fx"][] = ["punch", "detail", "glisse", "punch", "flash", "detail"];
const FX_NB: Shot["fx"][] = ["monte", "punch", "monte", "detail", "monte", "flash"];
// Pseudo-hasard stable : même créa, même montage.
const rnd = (i: number) => { const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };

function ShotView({ shot, frames, i, prev, nb }: { shot: Shot; frames: number; i: number; prev?: Shot; nb?: boolean }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const t = interpolate(f, [0, frames], [0, 1], { extrapolateRight: "clamp" });
  const hit = interpolate(f, [0, 7], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  let scale = 1.04 + 0.06 * t, tx = 0, ty = 0, blur = 0;
  if (shot.fx === "punch") scale = 1.22 - 0.16 * hit + 0.04 * t;
  if (shot.fx === "detail") { scale = 1.55 + 0.2 * t; tx = (shot.x - 0.5) * -24 * (1 + t * 0.3); ty = (shot.y - 0.5) * -24; }
  if (shot.fx === "glisse") { tx = (1 - hit) * (i % 2 ? -1 : 1) * 38; blur = (1 - hit) * 18; scale = 1.08 + 0.05 * t; }
  if (shot.fx === "monte") { ty = (1 - hit) * 100; scale = 1.06 + 0.05 * t; }
  const flash = shot.fx === "flash" ? interpolate(f, [0, 2, 6], [0.85, 0.6, 0], { extrapolateRight: "clamp" }) : 0;
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#0b0b0c" }}>
      {shot.fx === "monte" && prev && hit < 1 && <Img src={prev.o.image} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `translateY(${-hit * 100}%) scale(1.1)`, filter: nb ? "grayscale(1) contrast(1.15)" : undefined }} />}
      <Img src={shot.o.image} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `translate(${tx}%, ${ty}%) scale(${scale})`, filter: [blur ? `blur(${blur * (width / 1080)}px)` : "", nb ? "grayscale(1) contrast(1.15) brightness(0.95)" : ""].join(" ").trim() || undefined }} />
      {flash > 0 && <AbsoluteFill style={{ backgroundColor: `rgba(255,255,255,${flash})` }} />}
    </AbsoluteFill>
  );
}

/** Style « montage en rythme » : les œuvres s'enchaînent sur la musique (zoom, détail, glissé, flash), l'accroche par-dessus. */
export function Montage({ oeuvres, frames, start, beats, texte, reglage, look }: { oeuvres: Oeuvre[]; frames: number; start: number; beats: number[]; texte: string; reglage?: { taille?: number; position?: "haut" | "centre" | "bas" }; look?: "nb" }) {
  const nb = look === "nb";
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const duree = frames / FPS;
  const cs = cuts(beats, start, duree);
  const idx = Math.max(0, cs.findIndex((c, j) => f / FPS >= c && (j === cs.length - 1 || f / FPS < cs[j + 1])));
  const shots: Shot[] = cs.map((_, j) => ({ o: oeuvres[j % Math.max(1, oeuvres.length)], fx: j === 0 ? "punch" : (nb ? FX_NB : FX)[j % FX.length], x: rnd(j), y: rnd(j + 7) }));
  const from = Math.round(cs[idx] * FPS);
  const len = Math.round(((cs[idx + 1] ?? duree) - cs[idx]) * FPS);
  const shot = shots[idx];
  const appear = interpolate(f, [2, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const size = (texte.length > 70 ? 60 : 68) * k * (reglage?.taille ?? 1);
  const justify = reglage?.position === "centre" ? "center" : reglage?.position === "bas" ? "flex-end" : "flex-start";
  return (
    <AbsoluteFill>
      {shot?.o && <OffsetFrame from={from}><ShotView shot={shot} frames={len} i={idx} prev={shots[idx - 1]} nb={nb} /></OffsetFrame>}
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0.15) 30%, rgba(0,0,0,0) 42%, rgba(0,0,0,0) 70%, rgba(0,0,0,0.45) 100%)" }} />
      {texte && (
        <AbsoluteFill style={{ justifyContent: justify, alignItems: "center", padding: `${300 * k}px ${80 * k}px ${420 * k}px` }}>
          <p style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 700, fontSize: size, lineHeight: 1.18, textAlign: "center", letterSpacing: -0.6 * k, textShadow: `0 ${2 * k}px ${16 * k}px rgba(0,0,0,0.6)`, opacity: appear }}>
            {texte.replace(/ (h|%|\?|!|:|;)(?=\s|$)/g, " $1")}
          </p>
        </AbsoluteFill>
      )}
      {nb && <Grain />}
      {shot?.o?.titre && (
        <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 260 * k }}>
          <p style={{ margin: 0, color: "rgba(255,255,255,0.92)", fontFamily: "Figtree, Inter, sans-serif", fontWeight: 600, fontSize: 36 * k, textShadow: "0 2px 10px rgba(0,0,0,0.6)" }}>{shot.o.titre}</p>
          <p style={{ margin: `${6 * k}px 0 0`, color: "rgba(255,255,255,0.75)", fontFamily: "Figtree, Inter, sans-serif", fontSize: 28 * k, textShadow: "0 2px 10px rgba(0,0,0,0.6)" }}>{shot.o.sous_titre}</p>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}

/** Décale le temps des enfants. */
function OffsetFrame({ from, children }: { from: number; children: React.ReactNode }) {
  return <Sequence from={from} layout="none">{children}</Sequence>;
}

/** Grain de pellicule et vignette, pour le look noir et blanc. */
function Grain() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.22, mixBlendMode: "overlay" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={f % 12} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)" }} />
    </AbsoluteFill>
  );
}
