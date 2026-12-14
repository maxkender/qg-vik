import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond } from "../../../src/lib/gen/recipe";
import { Highlight } from "./Story";

function Badge({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24"><path fill="#1D9BF0" d="M22.5 12.5c0-1.58-.88-2.95-2.18-3.65.15-.44.23-.91.23-1.4 0-2.21-1.71-4-3.82-4-.47 0-.92.08-1.34.25C14.79 2.38 13.49 1.5 12 1.5s-2.79.88-3.39 2.2c-.42-.17-.87-.25-1.34-.25-2.11 0-3.82 1.79-3.82 4 0 .49.08.96.23 1.4-1.3.7-2.18 2.07-2.18 3.65 0 1.5.8 2.8 1.97 3.53-.04.25-.06.51-.06.77 0 2.21 1.71 4 3.82 4 .47 0 .92-.09 1.34-.25.6 1.32 1.9 2.2 3.39 2.2s2.79-.88 3.39-2.2c.42.16.87.25 1.34.25 2.11 0 3.82-1.79 3.82-4 0-.26-.02-.52-.06-.77 1.17-.73 1.97-2.03 1.97-3.53z" /><path fill="#fff" d="M10.5 16.2 7 12.7l1.4-1.4 2.1 2.1 5-5L17 9.8z" /></svg>
  );
}

/** Style « tweet » : un faux post (avatar, pseudo, badge) avec la phrase choc, et l'image dessous. */
export function Tweet({ fond, frames, texte, pseudo, icone }: { fond: Fond; frames: number; texte: string; pseudo: string; icone: string | null }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const appear = interpolate(f, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  const handle = "@" + pseudo.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "").slice(0, 14);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", padding: `${330 * k}px ${60 * k}px 0`, fontFamily: "Inter, sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 22 * k, opacity: appear }}>
        <div style={{ width: 96 * k, height: 96 * k, borderRadius: "50%", overflow: "hidden", background: "#333" }}>{icone && <Img src={icone} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}</div>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 * k, color: "#fff", fontWeight: 700, fontSize: 38 * k }}>{pseudo}<Badge size={36 * k} /></div>
          <div style={{ color: "#71767b", fontSize: 32 * k }}>{handle}</div>
        </div>
      </div>
      <p style={{ margin: `${34 * k}px 0 ${40 * k}px`, color: "#e7e9ea", fontSize: (texte.length > 90 ? 46 : 54) * k, lineHeight: 1.25, fontWeight: 500, opacity: appear }}><Highlight texte={texte} color="#e7e9ea" /></p>
      {fond.type === "image" && (
        <div style={{ borderRadius: 32 * k, overflow: "hidden", border: `${2 * k}px solid #2f3336`, height: 900 * k, opacity: interpolate(f, [6, 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
          <Img src={fond.url} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${interpolate(f, [0, frames], [1, 1.08])})` }} />
        </div>
      )}
    </AbsoluteFill>
  );
}
