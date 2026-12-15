import { AbsoluteFill, Img, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Fond, Oeuvre } from "../../../src/lib/gen/recipe";
import { InstaText, SafeText, textSize } from "./insta";

/**
 * La fin de chaque pub : des colonnes de tableaux qui défilent lentement en sens contraire, assombries,
 * l'icône qui arrive en rebond, le nom, puis un bouton « Télécharger » qu'un doigt vient toucher.
 */
export function Outro({ fond, oeuvres = [], frames, app, texte, sous }: { fond: Fond; oeuvres?: Oeuvre[]; frames: number; app: { nom: string; icone: string | null }; texte: string; sous: string }) {
  const f = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const k = width / 1080;
  const images = oeuvres.map((o) => o.image).filter(Boolean);
  if (!images.length && fond.type === "image") images.push(fond.url);
  const pop = spring({ frame: f - 3, fps, config: { damping: 11, stiffness: 140 } });
  const appear = interpolate(f, [8, 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const bouton = spring({ frame: f - 14, fps, config: { damping: 13, stiffness: 150 } });
  // Le doigt arrive, touche le bouton (le bouton s'enfonce), puis repart un peu.
  const tap = Math.round(frames * 0.62);
  const doigt = interpolate(f, [tap - 14, tap, tap + 10], [1, 0, 0.25], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const presse = interpolate(f, [tap - 2, tap + 2, tap + 8], [1, 0.92, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const onde = interpolate(f, [tap, tap + 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const brille = interpolate((f % 45) / 45, [0, 1], [-60, 160]);
  const icon = 230 * k;
  const colW = width / 3;
  const cell = colW * 1.32;

  return (
    <AbsoluteFill style={{ backgroundColor: "#0b0b0b", overflow: "hidden" }}>
      {images.length > 0 && (
        <AbsoluteFill style={{ transform: "rotate(-8deg) scale(1.35)", opacity: interpolate(f, [0, 8], [0.4, 1], { extrapolateRight: "clamp" }) }}>
          {[0, 1, 2].map((c) => {
            const dir = c % 2 ? 1 : -1;
            const y = dir * interpolate(f, [0, frames], [0, cell * 0.9]) - cell * (c % 2 ? 1.4 : 0.6);
            return (
              <div key={c} style={{ position: "absolute", left: c * colW, top: 0, width: colW, transform: `translateY(${y}px)` }}>
                {Array.from({ length: Math.ceil(height / cell) + 4 }, (_, i) => (
                  <div key={i} style={{ padding: 10 * k, height: cell }}>
                    <Img src={images[(i * 3 + c) % images.length]} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 18 * k }} />
                  </div>
                ))}
              </div>
            );
          })}
        </AbsoluteFill>
      )}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 55%, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.85) 70%)" }} />
      {texte && <SafeText k={k} position="haut" opacity={appear}><InstaText texte={texte} size={textSize(texte, k)} variante="boite" /></SafeText>}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 26 * k, paddingTop: 140 * k }}>
        {app.icone
          ? <Img src={app.icone} style={{ width: icon, height: icon, borderRadius: icon * 0.225, boxShadow: `0 ${24 * k}px ${70 * k}px rgba(0,0,0,0.6), 0 0 0 ${2 * k}px rgba(255,255,255,0.15)`, transform: `scale(${pop}) rotate(${(1 - pop) * -12}deg)` }} />
          : <div style={{ width: icon, height: icon, borderRadius: icon * 0.225, background: "#fff", transform: `scale(${pop})` }} />}
        <p style={{ margin: 0, color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 700, fontSize: 70 * k, letterSpacing: -1.5 * k, opacity: appear, transform: `translateY(${(1 - appear) * 20 * k}px)` }}>{app.nom}</p>
        <div style={{ position: "relative", marginTop: 18 * k, transform: `scale(${bouton * presse})` }}>
          <div style={{ position: "absolute", inset: 0, borderRadius: 999, border: `${4 * k}px solid rgba(255,255,255,${0.7 * (1 - onde)})`, transform: `scale(${1 + onde * 0.5})` }} />
          <div style={{ position: "relative", overflow: "hidden", display: "flex", alignItems: "center", gap: 16 * k, background: "#fff", color: "#000", padding: `${24 * k}px ${54 * k}px`, borderRadius: 999, fontFamily: "Inter, sans-serif", fontWeight: 700, fontSize: 38 * k, boxShadow: `0 ${18 * k}px ${50 * k}px rgba(0,0,0,0.45)` }}>
              <svg width={40 * k} height={40 * k} viewBox="0 0 24 24" fill="#000" aria-hidden><path d="M16.37 12.6c-.02-2.1 1.72-3.12 1.8-3.17-.98-1.43-2.5-1.63-3.04-1.65-1.29-.13-2.52.76-3.18.76-.66 0-1.67-.74-2.75-.72-1.41.02-2.72.82-3.45 2.09-1.47 2.55-.38 6.32 1.06 8.39.7 1.01 1.53 2.15 2.62 2.11 1.05-.04 1.45-.68 2.72-.68 1.27 0 1.63.68 2.74.66 1.13-.02 1.85-1.03 2.54-2.05.8-1.17 1.13-2.31 1.15-2.37-.03-.01-2.2-.85-2.21-3.37zM14.3 6.43c.58-.7.97-1.68.86-2.65-.83.03-1.84.55-2.44 1.25-.53.62-1 1.61-.88 2.56.93.07 1.88-.47 2.46-1.16z" /></svg>
            {sous || "Télécharger"}
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${brille}%`, width: "30%", background: "linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.7), rgba(255,255,255,0))", transform: "skewX(-20deg)" }} />
          </div>
          <svg width={110 * k} height={110 * k} viewBox="0 0 24 24" style={{ position: "absolute", right: -20 * k, bottom: -80 * k, transform: `translate(${doigt * 120 * k}px, ${doigt * 160 * k}px)`, opacity: interpolate(f, [tap - 14, tap - 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), filter: `drop-shadow(0 ${6 * k}px ${10 * k}px rgba(0,0,0,0.5))` }} aria-hidden>
            <path fill="#fff" stroke="#000" strokeWidth="0.8" d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10l.6-.3a1.5 1.5 0 0 1 1.9.7l.2.4.5-.2a1.5 1.5 0 0 1 1.9.8l.1.3.4-.1a1.5 1.5 0 0 1 1.9 1l.6 2.3a6 6 0 0 1-.6 4.4L18 21H10l-3.6-5.2a1.5 1.5 0 0 1 .4-2.1 1.5 1.5 0 0 1 1.9.2L9 14.3z" />
          </svg>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
