import { AbsoluteFill } from "remotion";
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import type { TexteStyle } from "../../../src/lib/gen/recipe";

/**
 * Zones sûres Reels / TikTok (en px sur 1080 × 1920) : en haut les onglets, en bas la légende et la musique,
 * à droite la colonne de boutons. Tout texte reste dedans.
 */
export const SAFE = { top: 250, bottom: 500, left: 90, right: 150 };



const fix = (t: string) => t.replace(/ (h|%|\?|!|:|;|»)(?=\s|$)/g, "\u00a0$1").replace(/« /g, "«\u00a0").replace(/(\p{L})-(\p{L})/gu, "$1\u2011$2");

/**
 * Le texte comme posé dans l'éditeur de stories Instagram : police « Classique », centrée,
 * dans une boîte noire arrondie (le plus courant chez GenK), en blanc simple, en boîte blanche, ou avec contour.
 */
export function InstaText({ texte, size, variante = "boite", style }: { texte: string; size: number; variante?: TexteStyle; style?: CSSProperties }) {
  const base: CSSProperties = { fontFamily: "Inter, -apple-system, Helvetica, sans-serif", fontWeight: 500, fontSize: size, lineHeight: 1.28, textAlign: "center", letterSpacing: -0.01 * size, whiteSpace: "pre-line", ...style };
  const t = fix(texte);
  if (variante === "boite" || variante === "boite_blanche") {
    const dark = variante === "boite";
    return (
      <span style={{ ...base, display: "inline-block", color: dark ? "#fff" : "#000", background: dark ? "rgba(0,0,0,0.92)" : "#fff", padding: `${size * 0.32}px ${size * 0.55}px`, borderRadius: size * 0.42 }}>{t}</span>
    );
  }
  if (variante === "contour") {
    return <span style={{ ...base, fontWeight: 700, color: "#fff", WebkitTextStroke: `${size * 0.05}px #000`, paintOrder: "stroke fill", textShadow: `0 ${size * 0.04}px ${size * 0.12}px rgba(0,0,0,0.5)` }}>{t}</span>;
  }
  // Texte TikTok classique : blanc, gras, vrai contour noir épais (8 ombres autour de chaque lettre) et halo sombre.
  const w = Math.max(2, size * 0.055);
  const contour = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([x, y]) => `${x * w}px ${y * w}px 0 #000`).join(", ");
  return <span style={{ ...base, fontWeight: 800, color: "#fff", textShadow: `${contour}, 0 0 ${size * 0.25}px rgba(0,0,0,0.75)` }}>{t}</span>;
}

/** Réglages du plan en cours, posés par l'éditeur de montage : hauteur du texte (0 à 1) et vitesse des vidéos. */
export const PlanCtx = createContext<{ y?: number; vitesse: number }>({ vitesse: 1 });
export const useVitesse = () => useContext(PlanCtx).vitesse;

/** Place le texte dans la zone sûre, en haut, au centre ou en bas (ou à la hauteur choisie dans l'éditeur). */
export function SafeText({ k, position = "haut", children, opacity = 1 }: { k: number; position?: "haut" | "centre" | "bas"; children: ReactNode; opacity?: number }) {
  const { y } = useContext(PlanCtx);
  if (y != null) {
    return (
      <AbsoluteFill style={{ padding: `0 ${SAFE.right * k}px 0 ${SAFE.left * k}px`, opacity }}>
        <div style={{ position: "absolute", left: SAFE.left * k, right: SAFE.right * k, top: `${8 + y * 76}%`, transform: `translateY(-${y * 100}%)`, textAlign: "center" }}>{children}</div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ padding: `${SAFE.top * k}px ${SAFE.right * k}px ${SAFE.bottom * k}px ${SAFE.left * k}px`, alignItems: "center", justifyContent: position === "centre" ? "center" : position === "bas" ? "flex-end" : "flex-start", opacity }}>
      <div style={{ maxWidth: "100%", textAlign: "center" }}>{children}</div>
    </AbsoluteFill>
  );
}

/** Taille de texte selon la longueur, comme on le règle à la main dans Instagram. */
export const textSize = (texte: string, k: number, coef = 1) => (texte.length > 110 ? 44 : texte.length > 70 ? 50 : texte.length > 40 ? 56 : 62) * k * coef;
