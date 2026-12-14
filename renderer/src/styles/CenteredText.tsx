import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Anim, Fond, TexteStyle } from "../../../src/lib/gen/recipe";
import { Background } from "./Background";
import { InstaText, SafeText, textSize } from "./insta";

/** Style « texte sur image » : l'accroche posée comme dans Instagram, dans la zone sûre. */
export function CenteredText({ fond, anim, frames, texte, reglage }: { fond: Fond; anim: Anim; frames: number; texte: string; reglage?: { taille?: number; position?: "haut" | "centre" | "bas"; style?: TexteStyle } }) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const appear = interpolate(frame, [2, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <Background fond={fond} anim={anim} frames={frames} />
      {texte && <SafeText k={k} position={reglage?.position ?? "centre"} opacity={appear}><InstaText texte={texte} size={textSize(texte, k, reglage?.taille)} variante={reglage?.style ?? "boite"} /></SafeText>}
    </AbsoluteFill>
  );
}
