import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond } from "../../../src/lib/gen/recipe";
import { InstaText, SafeText, textSize } from "./insta";

/** La fin de chaque pub : l'icône de l'app, son nom et l'invitation à la télécharger, sur le tableau flouté. */
export function Outro({ fond, app, texte, sous }: { fond: Fond; app: { nom: string; icone: string | null }; texte: string; sous: string }) {
  const f = useCurrentFrame();
  const { width, fps } = useVideoConfig();
  const k = width / 1080;
  const pop = spring({ frame: f, fps, config: { damping: 14, stiffness: 160 } });
  const appear = interpolate(f, [4, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const icon = 250 * k;
  return (
    <AbsoluteFill style={{ backgroundColor: "#0b0b0b" }}>
      {fond.type === "image" && <Img src={fond.url} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", filter: `blur(${36 * k}px) brightness(0.55)`, transform: "scale(1.2)" }} />}
      <SafeText k={k} position="haut" opacity={appear}><InstaText texte={texte} size={textSize(texte, k)} variante="boite" /></SafeText>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 28 * k, paddingTop: 120 * k }}>
        {app.icone ? <Img src={app.icone} style={{ width: icon, height: icon, borderRadius: icon * 0.225, boxShadow: `0 ${24 * k}px ${60 * k}px rgba(0,0,0,0.5)`, transform: `scale(${pop})` }} /> : <div style={{ width: icon, height: icon, borderRadius: icon * 0.225, background: "#fff", transform: `scale(${pop})` }} />}
        <p style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 700, fontSize: 64 * k, letterSpacing: -1 * k, opacity: appear }}>{app.nom}</p>
        {sous && <span style={{ fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: 34 * k, color: "#000", background: "#fff", padding: `${14 * k}px ${36 * k}px`, borderRadius: 999, opacity: appear }}>{sous}</span>}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
