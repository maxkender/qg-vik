import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond } from "../../../src/lib/gen/recipe";
import { SAFE } from "./insta";

/** Mots entre *astérisques* : surlignés en orange, comme dans les pubs « histoire ». */
export function Highlight({ texte, color = "#FF9F1C" }: { texte: string; color?: string }) {
  return <>{texte.split(/(\*[^*]+\*)/g).map((part, i) => (part.startsWith("*") && part.endsWith("*") ? <span key={i} style={{ color, fontWeight: 700 }}>{part.slice(1, -1)}</span> : <span key={i}>{part}</span>))}</>;
}

/** Style « histoire » : une image en haut, puis un long texte sur fond noir, paragraphe par paragraphe, mots clés en orange. */
export function Story({ fond, frames, texte }: { fond: Fond; frames: number; texte: string }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const paras = texte.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const len = texte.length;
  const size = (len > 800 ? 31 : len > 600 ? 34 : len > 400 ? 38 : 43) * k;
  // Chaque paragraphe arrive quand le précédent a eu le temps d'être lu.
  const words = paras.map((p) => p.split(/\s+/).length);
  const total = words.reduce((a, b) => a + b, 0) || 1;
  const at = words.map((_, i) => Math.round((words.slice(0, i).reduce((a, b) => a + b, 0) / total) * frames * 0.85));
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "36%", overflow: "hidden" }}>
        {fond.type === "image" ? <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${interpolate(f, [0, frames], [1.04, 1.12])})` }} /> : <div style={{ width: "100%", height: "100%", background: fond.type === "couleur" ? fond.couleur : "#111" }} />}
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 60%, #000 100%)" }} />
      </div>
      <div style={{ position: "absolute", top: "35%", left: SAFE.left * 0.8 * k, right: SAFE.right * k, bottom: (SAFE.bottom - 120) * k, display: "flex", flexDirection: "column", gap: size * 0.55 }}>
        {paras.map((p, i) => (
          <p key={i} style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.24, letterSpacing: -0.2 * k, opacity: interpolate(f, [at[i], at[i] + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
            <Highlight texte={p} />
          </p>
        ))}
      </div>
    </AbsoluteFill>
  );
}
