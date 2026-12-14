import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Anim, Fond, Oeuvre } from "../../../src/lib/gen/recipe";
import { Background } from "./Background";

const shadow = "0 2px 18px rgba(0,0,0,0.25)";

function Torch({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2h8l-1 6H9L8 2z" /><path d="M9 8v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V8" /><path d="M12 12v3" />
    </svg>
  );
}
function Camera({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

/**
 * Style « écran de verrouillage iPhone » : la date du jour, l'heure en grand, et un widget
 * avec un mot en gras et sa définition courte. Le fond (un tableau) zoome lentement.
 */
export function LockScreen({ fond, anim, frames, date, heure, mot, definition, oeuvres }: { fond: Fond; anim: Anim; frames: number; date: string; heure: string; mot: string; definition: string; oeuvres?: Oeuvre[] }) {
  const frame = useCurrentFrame();
  // Défilé : toutes les ~1,1 s l'heure avance d'une heure et le widget (et le fond) passe au chef-d'œuvre suivant.
  const n = oeuvres?.length ?? 0;
  const idx = n ? Math.min(n - 1, Math.floor((frame / frames) * n)) : 0;
  const cur = n ? oeuvres![idx] : null;
  if (cur) { fond = { type: "image", url: cur.image }; mot = cur.titre; definition = cur.sous_titre; heure = `${String(idx + 1).padStart(2, "0")}:00`; }
  const { width, height } = useVideoConfig();
  const k = width / 1080;
  const top = height > 1500 ? 1 : 0.55; // en 1:1 et 4:5, tout remonte
  const widgetIn = n ? 1 : interpolate(frame, [6, 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const def = definition.length > 90 ? `${definition.slice(0, 88).replace(/\s+\S*$/, "")}…` : definition;
  const ui = { fontFamily: "Inter, sans-serif", color: "#fff", textShadow: shadow } as const;
  return (
    <AbsoluteFill>
      <Background fond={fond} anim={n ? "aucune" : anim} frames={frames} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.38) 0%, rgba(0,0,0,0.12) 38%, rgba(0,0,0,0) 60%, rgba(0,0,0,0.25) 100%)" }} />
      {/* Barre d'état */}
      <div style={{ ...ui, position: "absolute", top: 46 * k * top + 8 * k, left: 92 * k, right: 80 * k, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 34 * k, fontWeight: 600 }}>
        <span style={{ opacity: 0 }}>.</span>
        <span style={{ display: "flex", gap: 14 * k, alignItems: "center" }}>
          <svg width={40 * k} height={26 * k} viewBox="0 0 20 13"><rect x="0" y="9" width="3.4" height="4" rx="1" fill="#fff" /><rect x="5.3" y="6" width="3.4" height="7" rx="1" fill="#fff" /><rect x="10.6" y="3" width="3.4" height="10" rx="1" fill="#fff" /><rect x="15.9" y="0" width="3.4" height="13" rx="1" fill="#fff" /></svg>
          <svg width={58 * k} height={27 * k} viewBox="0 0 29 13"><rect x="0.5" y="0.5" width="24" height="12" rx="3.5" fill="none" stroke="#fff" strokeOpacity="0.6" /><rect x="2.2" y="2.2" width="18" height="8.6" rx="2" fill="#fff" /><rect x="26" y="4" width="2" height="5" rx="1" fill="#fff" fillOpacity="0.6" /></svg>
        </span>
      </div>
      {/* Date et heure */}
      <div style={{ ...ui, position: "absolute", top: 210 * k * top, width: "100%", textAlign: "center", fontSize: 44 * k, fontWeight: 600, letterSpacing: 0.2 * k }}>{date}</div>
      <div style={{ ...ui, position: "absolute", top: 262 * k * top, width: "100%", textAlign: "center", fontSize: 250 * k, fontWeight: 700, letterSpacing: -6 * k, lineHeight: 1 }}>{heure}</div>
      {/* Widget : le mot du jour */}
      <div
        style={{
          position: "absolute", top: 560 * k * top, left: 92 * k, width: 600 * k, padding: `${24 * k}px ${30 * k}px`, borderRadius: 34 * k,
          background: "rgba(30,30,34,0.34)", backdropFilter: `blur(${30 * k}px) saturate(1.4)`, WebkitBackdropFilter: `blur(${30 * k}px) saturate(1.4)`, border: `${1.5 * k}px solid rgba(255,255,255,0.16)`,
          opacity: widgetIn, transform: `translateY(${(1 - widgetIn) * 14 * k}px)`,
        }}
      >
        <div style={{ ...ui, textShadow: "none", fontSize: 46 * k, fontWeight: 700, lineHeight: 1.1 }}>{mot}</div>
        <div style={{ ...ui, textShadow: "none", fontSize: 32 * k, fontWeight: 500, lineHeight: 1.28, marginTop: 8 * k, opacity: 0.95 }}>{def}</div>
      </div>
      {/* Lampe, appareil photo et barre du bas */}
      {height > 1500 && (
        <>
          {[{ left: 120 * k, el: <Torch size={46 * k} /> }, { right: 120 * k, el: <Camera size={46 * k} /> }].map((b, i) => (
            <div key={i} style={{ position: "absolute", bottom: 150 * k, ...(b.left ? { left: b.left } : { right: b.right }), width: 104 * k, height: 104 * k, borderRadius: 999, background: "rgba(40,40,40,0.38)", backdropFilter: `blur(${18 * k}px)`, display: "flex", alignItems: "center", justifyContent: "center" }}>{b.el}</div>
          ))}
          <div style={{ position: "absolute", bottom: 26 * k, left: "50%", width: 300 * k, height: 11 * k, marginLeft: -150 * k, borderRadius: 999, background: "#fff" }} />
        </>
      )}
    </AbsoluteFill>
  );
}
