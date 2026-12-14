import { AbsoluteFill, Img, OffthreadVideo, interpolate, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS } from "../../../src/lib/gen/recipe";

/** Style « démo » : la vraie app filmée sur le simulateur, dans un iPhone, sur le tableau flouté ; léger zoom sur les temps forts. */
export function Demo({ video, debut, fond, frames, texte, start, beats }: { video: string; debut: number; fond: string | null; frames: number; texte: string; start: number; beats: number[] }) {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const k = width / 1080;
  const enter = interpolate(f, [0, 12], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const t = f / FPS + start;
  const near = beats.reduce((m, b) => Math.min(m, Math.abs(t - b)), 9);
  const pulse = near < 0.12 ? (0.12 - near) / 0.12 : 0;
  const phoneW = 760 * k, phoneH = phoneW * 2.1667;
  const scale = (0.9 + 0.1 * enter) * (1 + 0.012 * pulse) * interpolate(f, [0, frames], [1, 1.06]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#111" }}>
      {fond && <Img src={fond} style={{ width: "100%", height: "100%", objectFit: "cover", filter: `blur(${40 * k}px) brightness(0.7)`, transform: "scale(1.15)" }} />}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: texte ? 170 * k : 0 }}>
        <div style={{ width: phoneW, height: Math.min(phoneH, height * 0.86), borderRadius: 110 * k, background: "#0a0a0a", padding: 18 * k, boxShadow: `0 ${40 * k}px ${90 * k}px rgba(0,0,0,0.5), inset 0 0 0 ${3 * k}px #2a2a2c`, transform: `translateY(${(1 - enter) * 120 * k}px) scale(${scale})`, opacity: enter }}>
          <div style={{ width: "100%", height: "100%", borderRadius: 94 * k, overflow: "hidden", position: "relative", background: "#fff" }}>
            <OffthreadVideo src={video} startFrom={Math.round(debut * FPS)} playbackRate={1.3} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
        </div>
      </AbsoluteFill>
      {texte && (
        <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", padding: `${110 * k}px ${70 * k}px 0` }}>
          <p style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 700, fontSize: 58 * k, lineHeight: 1.15, textAlign: "center", textShadow: "0 2px 14px rgba(0,0,0,0.5)", opacity: enter }}>{texte}</p>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
