import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type TexteStyle } from "../../../src/lib/gen/recipe";
import { InstaText, SafeText, textSize, useVitesse } from "./insta";

const SPEED = 1.3;
type Variante = "plein" | "main" | "coupes" | "zoom" | "filmee" | "ecran";

/** Un léger tremblé de main : quelques sinusoïdes lentes, jamais deux fois le même (graine). */
const sway = (f: number, s: number, amp: number) => amp * (Math.sin(f / 23 + s) * 0.6 + Math.sin(f / 9.7 + s * 2.1) * 0.25 + Math.sin(f / 4.3 + s * 3.3) * 0.15);

/**
 * Style « démo » : la vraie app (filmée sur le simulateur), mise en scène de quatre façons pour que les pubs ne se ressemblent pas.
 * - plein : l'écran en plein cadre, comme une capture filmée à la main ;
 * - main : l'iPhone tenu à la main devant le tableau flouté ;
 * - coupes : trois moments coupés sur la musique (le fil, le cours, le détail) ;
 * - zoom : l'iPhone, le tableau plein écran, puis on plonge dans le cours ;
 * - filmee : une de nos vraies vidéos de l'app filmée à la main, prise à un endroit différent pour chaque créa.
 */
export function Demo({ video, sequences, fil, filmee, filmeeDebut = 0, variante = "zoom", debut, fond, frames, texte, points, start, beats, reglage }: { video: string; sequences?: number[]; fil?: string | null; filmee?: string; filmeeDebut?: number; variante?: Variante; debut: number; fond: string | null; frames: number; texte: string; points: string[]; start: number; beats: number[]; reglage?: { taille?: number; style?: TexteStyle } }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const vitesse = useVitesse();
  const lines = points.length ? points : texte ? [texte] : [];
  const t = f / FPS + start;
  const near = beats.reduce((m, x) => Math.min(m, Math.abs(t - x)), 9);
  const pulse = near < 0.12 ? (0.12 - near) / 0.12 : 0;

  // Découpe en passages : 3 pour « zoom » et « coupes » (coupes calées sur les temps forts), sinon les phrases défilent seules.
  let cuts: number[] = [0, frames];
  if (variante === "zoom" && fond && frames > 4 * FPS) cuts = [0, Math.round(frames * 0.38), Math.round(frames * 0.62), frames];
  if (variante === "coupes" && frames > 3 * FPS) {
    const snap = (x: number) => { const abs = start + x / FPS; const b = beats.filter((y) => Math.abs(y - abs) < 0.45).sort((p, q) => Math.abs(p - abs) - Math.abs(q - abs))[0]; return b != null ? Math.round((b - start) * FPS) : Math.round(x); };
    cuts = [0, snap(frames / 3), snap((2 * frames) / 3), frames];
  }
  // « ecran » : l'enregistrement brut, plein cadre, en plusieurs passages coupés net (calés sur la musique si possible).
  const seqs = variante === "ecran" ? (sequences?.length ? sequences : [debut]) : [];
  if (variante === "ecran" && seqs.length > 1) {
    const snap = (x: number) => { const abs = start + x / FPS; const b = beats.filter((y) => Math.abs(y - abs) < 0.35).sort((p, q) => Math.abs(p - abs) - Math.abs(q - abs))[0]; return b != null ? Math.round((b - start) * FPS) : Math.round(x); };
    cuts = [0, ...seqs.slice(1).map((_, i) => snap(((i + 1) * frames) / seqs.length)), frames];
  }
  const nSeg = cuts.length - 1;
  const seg = Math.max(0, cuts.findIndex((c, i) => i < nSeg && f >= c && f < cuts[i + 1]));
  const li = nSeg > 1 ? seg : Math.floor((f / frames) * lines.length);
  const line = lines.length ? lines[Math.min(lines.length - 1, li)] : "";
  const lineStart = nSeg > 1 ? cuts[seg] : Math.floor((li * frames) / Math.max(1, lines.length));
  const appear = interpolate(f - lineStart, [0, 2], [0.6, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const bg = fond ? <Img src={fond} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", filter: `blur(${40 * k}px) brightness(0.65)`, transform: "scale(1.15)" }} /> : null;
  const len = (i: number) => cuts[i + 1] - cuts[i];
  const src = fil ?? video, from0 = fil ? 0.3 : debut;

  return (
    <AbsoluteFill style={{ backgroundColor: "#111" }}>
      {variante === "filmee" && filmee && <Filmee video={filmee} from={filmeeDebut} frames={frames} vitesse={vitesse} />}
      {variante === "ecran" && seqs.map((d, i) => (
        <Sequence key={i} from={cuts[i]} durationInFrames={Math.max(1, len(i))}>
          <AbsoluteFill style={{ backgroundColor: "#000" }}>
            <OffthreadVideo src={video} startFrom={Math.round(d * FPS)} playbackRate={vitesse} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </AbsoluteFill>
        </Sequence>
      ))}
      {variante === "plein" && <Plein video={src} from={from0} frames={frames} k={k} pulse={pulse} />}
      {variante === "main" && <>{bg}<Phone video={src} from={from0} frames={frames} pulse={pulse} zoom={false} k={k} hand /></>}
      {variante === "coupes" && (
        <>
          {bg}
          <Sequence durationInFrames={len(0)}><Plein video={src} from={fil ? 0.3 : 0.6} frames={len(0)} k={k} pulse={pulse} /></Sequence>
          {nSeg > 1 && <Sequence from={cuts[1]} durationInFrames={len(1)}><Phone video={video} from={1.9} frames={len(1)} pulse={pulse} zoom={false} k={k} hand /></Sequence>}
          {nSeg > 1 && <Sequence from={cuts[2]} durationInFrames={len(2)}><Plein video={video} from={5.6} frames={len(2)} k={k} pulse={pulse} push /></Sequence>}
        </>
      )}
      {variante === "zoom" && (
        <>
          {bg}
          <Sequence durationInFrames={len(0)}><Phone video={video} from={debut} frames={len(0)} pulse={pulse} zoom={false} k={k} /></Sequence>
          {nSeg > 1 && <Sequence from={cuts[1]} durationInFrames={len(1)}><Detail video={video} at={debut} frames={len(1)} /></Sequence>}
          {nSeg > 1 && <Sequence from={cuts[2]} durationInFrames={len(2)}><Phone video={video} from={debut + (cuts[2] / FPS) * SPEED} frames={len(2)} pulse={pulse} zoom k={k} /></Sequence>}
        </>
      )}
      {line && <SafeText k={k} position="haut" opacity={appear}><InstaText texte={line} size={textSize(line, k, reglage?.taille)} variante={reglage?.style ?? "boite"} /></SafeText>}
    </AbsoluteFill>
  );
}

/** L'écran en plein cadre, filmé à la main : léger tremblé, on s'approche doucement (franchement avec « push »). */
function Plein({ video, from, frames, k, pulse, push }: { video: string; from: number; frames: number; k: number; pulse: number; push?: boolean }) {
  const f = useCurrentFrame();
  const vitesse = useVitesse();
  const z = interpolate(f, [0, frames], push ? [1.15, 1.6] : [1.03, 1.1], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
  const x = sway(f, from * 3.1, 9 * k), y = sway(f, from * 1.7 + 4, 12 * k), r = sway(f, from + 2, 0.5);
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000" }}>
      <OffthreadVideo src={video} startFrom={Math.round(from * FPS)} playbackRate={SPEED * vitesse} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${z * (1 + 0.01 * pulse)})`, transformOrigin: push ? "50% 28%" : "50% 45%" }} />
    </AbsoluteFill>
  );
}

/** L'app dans un iPhone ; « zoom » : on s'approche de l'écran ; « hand » : le téléphone est tenu à la main, légèrement penché. */
function Phone({ video, from, frames, pulse, zoom, k, hand }: { video: string; from: number; frames: number; pulse: number; zoom: boolean; k: number; hand?: boolean }) {
  const f = useCurrentFrame();
  const vitesse = useVitesse();
  const { height } = useVideoConfig();
  const enter = zoom ? 1 : interpolate(f, [0, 10], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const z = zoom ? interpolate(f, [0, frames * 0.35, frames], [1.05, 1.55, 1.62], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) }) : interpolate(f, [0, frames], hand ? [1.0, 1.08] : [0.94, 1.0]);
  const phoneW = (hand ? 760 : 700) * k, phoneH = phoneW * 2.1667;
  const hx = hand ? sway(f, from * 2.3, 14 * k) : 0, hy = hand ? sway(f, from * 1.3 + 1, 18 * k) : 0, hr = hand ? -2.5 + sway(f, from + 5, 1.6) : 0, ry = hand ? 6 + sway(f, from + 9, 3) : 0;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: (hand ? 220 : 150) * k, perspective: 2400 * k }}>
      <div style={{ width: phoneW, height: Math.min(phoneH, height * (hand ? 0.86 : 0.8)), borderRadius: 100 * k, background: "#0a0a0a", padding: 16 * k, boxShadow: `0 ${40 * k}px ${90 * k}px rgba(0,0,0,0.5), inset 0 0 0 ${3 * k}px #2a2a2c`, transform: `translate(${hx}px, ${(1 - enter) * 120 * k + hy}px) rotate(${hr}deg) rotateY(${ry}deg) scale(${z * (1 + 0.012 * pulse)})`, transformOrigin: "50% 30%", opacity: enter }}>
        <div style={{ width: "100%", height: "100%", borderRadius: 86 * k, overflow: "hidden", position: "relative", background: "#fff" }}>
          <OffthreadVideo src={video} startFrom={Math.round(from * FPS)} playbackRate={SPEED * vitesse} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** Le tableau du cours en plein écran (pris dans l'enregistrement, image figée) : on plonge vers un détail. */
function Detail({ video, at, frames }: { video: string; at: number; frames: number }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [0, frames], [0, 1], { easing: Easing.inOut(Easing.cubic) });
  const appear = interpolate(f, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ overflow: "hidden", opacity: appear, backgroundColor: "#000" }}>
      <OffthreadVideo src={video} startFrom={Math.round(at * FPS)} playbackRate={0.04} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${2.3 + p * 0.9}) translate(${p * 3}%, ${-p * 1.5}%)`, transformOrigin: "50% 24%" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)" }} />
    </AbsoluteFill>
  );
}

/** Démo filmée à la main : déjà vraie, on la laisse telle quelle, à peine resserrée pour remplir le cadre vertical. */
function Filmee({ video, from, frames, vitesse = 1 }: { video: string; from: number; frames: number; vitesse?: number }) {
  const f = useCurrentFrame();
  const z = interpolate(f, [0, frames], [1.0, 1.05], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000" }}>
      <OffthreadVideo src={video} startFrom={Math.round(from * FPS)} playbackRate={vitesse} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${z})` }} />
    </AbsoluteFill>
  );
}
