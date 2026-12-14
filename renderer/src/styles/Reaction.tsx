import { AbsoluteFill, Img, OffthreadVideo, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond } from "../../../src/lib/gen/recipe";

/** La légende façon TikTok : blanc avec contour, ou dans une bulle blanche. */
export function Caption({ texte, bulle, size }: { texte: string; bulle?: boolean; size: number }) {
  const t = texte.replace(/ (h|%|\?|!|:|;)(?=\s|$)/g, " $1");
  if (bulle) return <span style={{ display: "inline", background: "#fff", color: "#111", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.45, padding: `${size * 0.12}px ${size * 0.4}px`, borderRadius: size * 0.35, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>{t}</span>;
  return <span style={{ color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.22, textShadow: `0 0 ${size * 0.08}px #000, 0 ${size * 0.03}px ${size * 0.25}px rgba(0,0,0,0.7)`, WebkitTextStroke: `${size * 0.025}px rgba(0,0,0,0.55)`, paintOrder: "stroke fill" }}>{t}</span>;
}

/** Style « réaction » : une personne (vidéo ou photo) plein écran, la légende par-dessus, léger zoom avant. */
export function Reaction({ fond, frames, texte, bulle, position }: { fond: Fond; frames: number; texte: string; bulle?: boolean; position?: "haut" | "centre" | "bas" }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const scale = interpolate(f, [0, frames], [1.0, 1.09]);
  const appear = interpolate(f, [2, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})` }}>
        {fond.type === "video" && <OffthreadVideo src={fond.url} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        {fond.type === "image" && <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: position === "centre" ? "center" : position === "bas" ? "flex-end" : "flex-start", padding: `${330 * k}px ${80 * k}px ${420 * k}px`, textAlign: "center", opacity: appear }}>
        <p style={{ margin: 0, textAlign: "center" }}><Caption texte={texte} bulle={bulle} size={(texte.length > 80 ? 52 : 60) * k} /></p>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
