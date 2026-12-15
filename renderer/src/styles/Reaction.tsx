import { AbsoluteFill, Img, OffthreadVideo, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond, TexteStyle } from "../../../src/lib/gen/recipe";
import { InstaText, SafeText, textSize, useVitesse } from "./insta";
import { FPS } from "../../../src/lib/gen/recipe";

/** Style « réaction » : une personne (vidéo ou photo) plein écran, la légende par-dessus, léger zoom avant. */
export function Reaction({ fond, debut = 0, frames, texte, bulle, position, reglage }: { fond: Fond; debut?: number; frames: number; texte: string; bulle?: boolean; position?: "haut" | "centre" | "bas"; reglage?: { taille?: number; style?: TexteStyle } }) {
  const f = useCurrentFrame();
  const vitesse = useVitesse();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const scale = interpolate(f, [0, frames], [1.0, 1.09]);
  const appear = interpolate(f, [2, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})` }}>
        {fond.type === "video" && <OffthreadVideo src={fond.url} startFrom={Math.round(debut * FPS)} playbackRate={vitesse} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        {fond.type === "image" && <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
      </AbsoluteFill>
      {texte && <SafeText k={k} position={position ?? "haut"} opacity={appear}><InstaText texte={texte} size={textSize(texte, k, reglage?.taille)} variante={reglage?.style ?? (bulle ? "boite_blanche" : "classique")} /></SafeText>}
    </AbsoluteFill>
  );
}
