import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond } from "../../../src/lib/gen/recipe";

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
  const size = (len > 800 ? 34 : len > 600 ? 38 : len > 400 ? 42 : 47) * k;
  const step = Math.max(4, Math.min(18, Math.floor((frames * 0.55) / Math.max(1, paras.length))));
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "40%", overflow: "hidden" }}>
        {fond.type === "image" ? <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${interpolate(f, [0, frames], [1.04, 1.12])})` }} /> : <div style={{ width: "100%", height: "100%", background: fond.type === "couleur" ? fond.couleur : "#111" }} />}
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 60%, #000 100%)" }} />
      </div>
      <div style={{ position: "absolute", top: "39%", left: 64 * k, right: 64 * k, bottom: 120 * k, display: "flex", flexDirection: "column", gap: size * 0.55 }}>
        {paras.map((p, i) => (
          <p key={i} style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.24, letterSpacing: -0.2 * k, opacity: interpolate(f, [i * step, i * step + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
            <Highlight texte={p} />
          </p>
        ))}
      </div>
    </AbsoluteFill>
  );
}
