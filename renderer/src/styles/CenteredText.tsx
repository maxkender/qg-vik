import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Anim, Fond } from "../../../src/lib/gen/recipe";
import { Background } from "./Background";

/** Style « texte centré sur image » : l'accroche en blanc, ombre légère, qui apparaît en douceur. */
export function CenteredText({ fond, anim, frames, texte, reglage }: { fond: Fond; anim: Anim; frames: number; texte: string; reglage?: { taille?: number; position?: "haut" | "centre" | "bas" } }) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const appear = interpolate(frame, [3, 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const size = (texte.length > 90 ? 58 : texte.length > 60 ? 64 : 72) * k * (reglage?.taille ?? 1);
  const justify = reglage?.position === "haut" ? "flex-start" : reglage?.position === "bas" ? "flex-end" : "center";
  return (
    <AbsoluteFill>
      <Background fond={fond} anim={anim} frames={frames} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.12) 60%, rgba(0,0,0,0) 100%)" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: justify, padding: `${300 * k}px ${90 * k}px` }}>
        <p
          style={{
            margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.22, textAlign: "center", letterSpacing: -0.5 * k,
            textShadow: `0 ${2 * k}px ${14 * k}px rgba(0,0,0,0.55), 0 ${1 * k}px ${3 * k}px rgba(0,0,0,0.35)`,
            opacity: appear, transform: `translateY(${(1 - appear) * 18 * k}px)`,
          }}
        >
          {texte.replace(/ (h|%|\?|!|:|;)(?=\s|$)/g, "\u00a0$1")}
        </p>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
