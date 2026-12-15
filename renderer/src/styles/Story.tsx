import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { FPS, type Fond, type Oeuvre, type Reglage } from "../../../src/lib/gen/recipe";
import { SAFE } from "./insta";

/** Mots entre *astérisques* : surlignés en orange, comme dans les pubs « histoire ». */
export function Highlight({ texte, color = "#FF9F1C" }: { texte: string; color?: string }) {
  return <>{texte.split(/(\*[^*]+\*)/g).map((part, i) => (part.startsWith("*") && part.endsWith("*") ? <span key={i} style={{ color, fontWeight: 700 }}>{part.slice(1, -1)}</span> : <span key={i}>{part}</span>))}</>;
}

/** Le haut de l'écran : un défilé de tableaux en fondu (ou l'image seule), qui zoome doucement. */
function Defile({ fond, oeuvres, frames, rythme }: { fond: Fond; oeuvres: Oeuvre[]; frames: number; rythme: number }) {
  const f = useCurrentFrame();
  const imgs = oeuvres.map((o) => o.image).filter(Boolean);
  if (!imgs.length) {
    if (fond.type !== "image") return <div style={{ width: "100%", height: "100%", background: fond.type === "couleur" ? fond.couleur : "#111" }} />;
    imgs.push(fond.url);
  }
  const per = Math.max(12, Math.round(rythme * FPS));
  const X = 8;
  return (
    <>
      {imgs.map((src, i) => {
        // Chaque image reste « per » images, et le défilé recommence si la vidéo est plus longue.
        const cycle = per * imgs.length;
        const local = imgs.length === 1 ? f : ((f - i * per) % cycle + cycle) % cycle;
        const visible = imgs.length === 1 || local < per + X;
        if (!visible) return null;
        const opacity = imgs.length === 1 || (i === 0 && f < per) ? 1 : interpolate(local, [0, X], [0, 1], { extrapolateRight: "clamp" });
        const z = interpolate(imgs.length === 1 ? f : local, [0, imgs.length === 1 ? frames : per + X], [1.04, 1.12]);
        return <Img key={i} src={src} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity, transform: `scale(${z})` }} />;
      })}
    </>
  );
}

/** Style « histoire » : des tableaux en haut, puis un long texte sur fond noir, mots clés en orange. */
export function Story({ fond, oeuvres = [], frames, texte, reglage }: { fond: Fond; oeuvres?: Oeuvre[]; frames: number; texte: string; reglage?: Reglage }) {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const k = width / 1080;
  const paras = texte.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const len = texte.length;
  const haut = Math.min(0.6, Math.max(0.2, reglage?.image ?? 0.36));
  // Moins de place pour le texte quand l'image est plus grande : la taille suit.
  const base = (len > 800 ? 31 : len > 600 ? 34 : len > 450 ? 40 : len > 300 ? 46 : 50) * Math.min(1.15, (1 - haut) / 0.64);
  const size = base * (reglage?.taille ?? 1) * k;
  const progressif = reglage?.apparition === "progressif";
  const words = paras.map((p) => p.split(/\s+/).length);
  const total = words.reduce((a, b) => a + b, 0) || 1;
  const at = words.map((_, i) => Math.round((words.slice(0, i).reduce((a, b) => a + b, 0) / total) * frames * 0.85));
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: `${haut * 100}%`, overflow: "hidden" }}>
        <Defile fond={fond} oeuvres={oeuvres} frames={frames} rythme={reglage?.rythme ?? 2.2} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 62%, #000 100%)" }} />
      </div>
      <div style={{ position: "absolute", top: `${(haut - 0.01) * 100}%`, left: SAFE.left * 0.8 * k, right: SAFE.right * k, bottom: (SAFE.bottom - 120) * k, display: "flex", flexDirection: "column", gap: size * 0.55 }}>
        {paras.map((p, i) => (
          <p key={i} style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: size, lineHeight: 1.24, letterSpacing: -0.2 * k, opacity: progressif ? interpolate(f, [at[i], at[i] + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1 }}>
            <Highlight texte={p} color={reglage?.accent || "#FF9F1C"} />
          </p>
        ))}
      </div>
    </AbsoluteFill>
  );
}
