import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type TexteStyle } from "../../../src/lib/gen/recipe";
import { InstaText, SafeText, textSize } from "./insta";

const SPEED = 1.3;

/**
 * Style « démo » : montre l'intérêt de l'app en trois temps, chacun avec sa petite phrase.
 * 1. La vraie app (filmée sur le simulateur) dans un iPhone ; 2. le tableau plein écran, zoom sur un détail ;
 * 3. retour dans l'app, zoom sur l'écran pendant que le cours défile.
 */
export function Demo({ video, debut, fond, frames, texte, points, start, beats, reglage }: { video: string; debut: number; fond: string | null; frames: number; texte: string; points: string[]; start: number; beats: number[]; reglage?: { taille?: number; style?: TexteStyle } }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const lines = points.length ? points : texte ? [texte] : [];
  // Avec une seule phrase (ou sans tableau), on reste dans le téléphone.
  const full = Boolean(fond) && frames > 4 * FPS;
  const a = full ? Math.round(frames * 0.38) : frames;
  const b = full ? Math.round(frames * 0.24) : 0;
  const c = frames - a - b;
  const t = f / FPS + start;
  const near = beats.reduce((m, x) => Math.min(m, Math.abs(t - x)), 9);
  const pulse = near < 0.12 ? (0.12 - near) / 0.12 : 0;
  const seg = f < a ? 0 : f < a + b ? 1 : 2;
  const line = lines.length ? lines[Math.min(lines.length - 1, full ? seg : Math.floor((f / frames) * lines.length))] : "";
  const segStart = seg === 0 ? 0 : seg === 1 ? a : a + b;
  const appear = interpolate(f - segStart, [1, 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ backgroundColor: "#111" }}>
      {fond && <Img src={fond} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", filter: `blur(${40 * k}px) brightness(0.65)`, transform: "scale(1.15)" }} />}
      <Sequence durationInFrames={a}><Phone video={video} from={debut} frames={a} pulse={pulse} zoom={false} k={k} /></Sequence>
      {full && <Sequence from={a} durationInFrames={b}><Detail video={video} at={debut + (a / FPS) * SPEED} frames={b} /></Sequence>}
      {full && <Sequence from={a + b} durationInFrames={c}><Phone video={video} from={debut + ((a + b) / FPS) * SPEED} frames={c} pulse={pulse} zoom k={k} /></Sequence>}
      {line && <SafeText k={k} position="haut" opacity={appear}><InstaText texte={line} size={textSize(line, k, reglage?.taille)} variante={reglage?.style ?? "boite"} /></SafeText>}
    </AbsoluteFill>
  );
}

/** L'app dans un iPhone ; avec « zoom », on s'approche de l'écran (le tableau et le texte du cours). */
function Phone({ video, from, frames, pulse, zoom, k }: { video: string; from: number; frames: number; pulse: number; zoom: boolean; k: number }) {
  const f = useCurrentFrame();
  const { height } = useVideoConfig();
  const enter = zoom ? 1 : interpolate(f, [0, 10], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const z = zoom ? interpolate(f, [0, frames * 0.35, frames], [1.05, 1.55, 1.62], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) }) : interpolate(f, [0, frames], [0.94, 1.0]);
  const phoneW = 700 * k, phoneH = phoneW * 2.1667;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: 150 * k }}>
      <div style={{ width: phoneW, height: Math.min(phoneH, height * 0.8), borderRadius: 100 * k, background: "#0a0a0a", padding: 16 * k, boxShadow: `0 ${40 * k}px ${90 * k}px rgba(0,0,0,0.5), inset 0 0 0 ${3 * k}px #2a2a2c`, transform: `translateY(${(1 - enter) * 120 * k}px) scale(${z * (1 + 0.012 * pulse)})`, transformOrigin: "50% 30%", opacity: enter }}>
        <div style={{ width: "100%", height: "100%", borderRadius: 86 * k, overflow: "hidden", position: "relative", background: "#fff" }}>
          <OffthreadVideo src={video} startFrom={Math.round(from * FPS)} playbackRate={SPEED} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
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
  // Dans l'app, le tableau occupe le haut de l'écran du cours : on cadre dessus, puis on s'approche.
  return (
    <AbsoluteFill style={{ overflow: "hidden", opacity: appear, backgroundColor: "#000" }}>
      <OffthreadVideo src={video} startFrom={Math.round(Math.max(0, at - 1.2) * FPS)} playbackRate={0.04} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${2.7 + p * 1.1}) translate(${p * 4}%, ${3 - p * 2}%)`, transformOrigin: "50% 36%" }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)" }} />
    </AbsoluteFill>
  );
}
