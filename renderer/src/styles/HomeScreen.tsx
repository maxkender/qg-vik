import { AbsoluteFill, Easing, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { BookOpen, Calculator, Calendar, Camera, Clock, Cloud, Compass, Heart, Image as ImageIcon, Mail, Map as MapIcon, MessageCircle, Music, Phone, Podcast, Settings, ShoppingBag, StickyNote, Tv, Wallet, type LucideIcon } from "lucide-react";
import type { Fond, Oeuvre, Plaque } from "../../../src/lib/gen/recipe";
import { FPS } from "../../../src/lib/gen/recipe";

/**
 * Style « écran d'accueil iPhone » : une page d'icônes génériques, on glisse vers la page suivante
 * où se trouve le grand widget de l'app ; le widget change d'œuvre à chaque « jour ».
 * Couleurs et police du vrai widget Artura (Figtree, encre #2D2C2B, bleu #0061EF).
 */
const INK = "#2D2C2B", MUTED = "#5C5753", BLUE = "#0061EF";
type Icon = { I: LucideIcon; c: [string, string]; l: Record<string, string> };
const ic = (I: LucideIcon, a: string, b: string, fr: string, en: string): Icon => ({ I, c: [a, b], l: { fr, en } });
const PAGE1: Icon[] = [
  ic(Cloud, "#5AB0F6", "#2F7BE0", "Météo", "Weather"), ic(Calendar, "#FFFFFF", "#F2F2F2", "Agenda", "Calendar"), ic(ImageIcon, "#FDBA4D", "#F0722F", "Photos", "Photos"), ic(Camera, "#9AA0A6", "#5F6368", "Caméra", "Camera"),
  ic(Mail, "#4FA3FF", "#1D6CF0", "Mail", "Mail"), ic(Clock, "#2B2B2E", "#111113", "Horloge", "Clock"), ic(MapIcon, "#7ED37F", "#2FA45C", "Plans", "Maps"), ic(StickyNote, "#FFE27A", "#F7C843", "Notes", "Notes"),
  ic(Music, "#FF6B81", "#E8364F", "Musique", "Music"), ic(Podcast, "#C77DFF", "#8E44D9", "Podcasts", "Podcasts"), ic(Tv, "#3A3A3F", "#141416", "TV", "TV"), ic(Wallet, "#3B3B40", "#18181B", "Cartes", "Wallet"),
  ic(ShoppingBag, "#5CC8FF", "#1A8CF0", "Boutique", "Store"), ic(BookOpen, "#FFA552", "#F27B1C", "Livres", "Books"), ic(Heart, "#FFFFFF", "#F3F3F3", "Santé", "Health"), ic(Calculator, "#5A5A5F", "#2A2A2E", "Calculette", "Calculator"),
  ic(Compass, "#7FB5FF", "#3B7BEA", "Safari", "Safari"), ic(Settings, "#A6A9AE", "#6D7076", "Réglages", "Settings"),
];
const PAGE2: Icon[] = [PAGE1[4], PAGE1[2], PAGE1[7]];
const DOCK: Icon[] = [ic(Phone, "#6CE07A", "#2FBF4A", "", ""), PAGE1[16], ic(MessageCircle, "#6CE07A", "#2FBF4A", "", ""), PAGE1[8]];

function AppIcon({ icon, size, label, lang }: { icon: Icon; size: number; label?: boolean; lang: string }) {
  const light = icon.c[0] === "#FFFFFF";
  const glyph = icon.I === Heart ? "#FF3B5C" : icon.I === Calendar ? "#FF3B30" : light ? "#333" : "#fff";
  return (
    <div style={{ width: size, display: "flex", flexDirection: "column", alignItems: "center", gap: size * 0.1 }}>
      <div style={{ width: size, height: size, borderRadius: size * 0.225, background: `linear-gradient(160deg, ${icon.c[0]}, ${icon.c[1]})`, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 6px rgba(0,0,0,0.12)" }}>
        <icon.I size={size * 0.52} color={glyph} strokeWidth={2} />
      </div>
      {label && <span style={{ fontFamily: "Inter, sans-serif", fontSize: size * 0.17, fontWeight: 500, color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,0.4)", whiteSpace: "nowrap" }}>{icon.l[lang] ?? icon.l.en}</span>}
    </div>
  );
}

function StatusBar({ heure, k }: { heure: string; k: number }) {
  return (
    <div style={{ position: "absolute", top: 54 * k, left: 110 * k, right: 80 * k, display: "flex", justifyContent: "space-between", alignItems: "center", color: "#fff", fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: 44 * k }}>
      <span>{heure}</span>
      <span style={{ display: "flex", gap: 14 * k, alignItems: "center" }}>
        <svg width={44 * k} height={28 * k} viewBox="0 0 20 13"><rect x="0" y="9" width="3.4" height="4" rx="1" fill="#fff" /><rect x="5.3" y="6" width="3.4" height="7" rx="1" fill="#fff" /><rect x="10.6" y="3" width="3.4" height="10" rx="1" fill="#fff" /><rect x="15.9" y="0" width="3.4" height="13" rx="1" fill="#fff" /></svg>
        <svg width={62 * k} height={29 * k} viewBox="0 0 29 13"><rect x="0.5" y="0.5" width="24" height="12" rx="3.5" fill="none" stroke="#fff" strokeOpacity="0.6" /><rect x="2.2" y="2.2" width="16" height="8.6" rx="2" fill="#fff" /><rect x="26" y="4" width="2" height="5" rx="1" fill="#fff" fillOpacity="0.6" /></svg>
      </span>
    </div>
  );
}

/** Le grand widget « Œuvre du jour », comme dans l'app : le tableau en haut, puis le titre, l'artiste et l'accroche. */
function Widget({ o, label, w, h, k, zoom }: { o: Oeuvre; label: string; w: number; h: number; k: number; zoom: number }) {
  return (
    <div style={{ width: w, height: h, borderRadius: 62 * k, overflow: "hidden", background: "#fff", display: "flex", flexDirection: "column", boxShadow: "0 18px 50px rgba(0,0,0,0.28)" }}>
      <div style={{ flex: 1, overflow: "hidden" }}>
        <Img src={o.image} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
      </div>
      <div style={{ padding: `${40 * k}px ${46 * k}px ${44 * k}px`, fontFamily: "Figtree, Inter, sans-serif", display: "flex", flexDirection: "column", gap: 8 * k }}>
        <span style={{ color: BLUE, fontWeight: 700, fontSize: 27 * k, letterSpacing: 2.4 * k }}>{label}</span>
        <span style={{ color: INK, fontWeight: 700, fontSize: 56 * k, lineHeight: 1.08, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.titre}</span>
        <span style={{ color: MUTED, fontSize: 34 * k, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.sous_titre}</span>
        <span style={{ color: MUTED, fontSize: 34 * k, lineHeight: 1.3, marginTop: 4 * k, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{o.texte}</span>
      </div>
    </div>
  );
}

/**
 * Écran d'accueil réel : la capture d'un vrai iPhone (icônes, barre d'état, fond d'écran tels quels), calée en haut.
 * Seul l'intérieur du widget change : le tableau (fondu, léger zoom) et ses textes, dans la police du vrai widget.
 */
function HomeScreenReel({ plaque, frames, oeuvres, label }: { plaque: Plaque; frames: number; oeuvres: Oeuvre[]; label: string }) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const s = width / plaque.w;
  const [x0, y0, x1, y1] = plaque.widget;
  const w = (x1 - x0) * s, hImg = (plaque.coupe - y0) * s, hTxt = (y1 - plaque.coupe) * s, r = plaque.rayon * s;
  const per = Math.max(1, frames / Math.max(1, oeuvres.length));
  const idx = Math.min(oeuvres.length - 1, Math.floor(frame / per));
  const local = frame - idx * per;
  const FONDU = 8;
  const a = idx === 0 ? 1 : interpolate(local, [0, FONDU], [0, 1], { extrapolateRight: "clamp" });
  const zoomOf = (l: number) => interpolate(l, [0, per + FONDU], [1.0, 1.06], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const layer = (o: Oeuvre, l: number, opacity: number, key: string) => (
    <div key={key} style={{ position: "absolute", inset: 0, opacity }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: w, height: hImg, overflow: "hidden" }}>
        <Img src={o.image} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoomOf(l)})` }} />
      </div>
      <div style={{ position: "absolute", left: 0, top: hImg, width: w, height: hTxt, background: "#fff", padding: `${37 * s}px ${37 * s}px 0`, boxSizing: "border-box", fontFamily: "Figtree, Inter, sans-serif", display: "flex", flexDirection: "column" }}>
        <span style={{ color: BLUE, fontWeight: 700, fontSize: 23 * s, letterSpacing: 2.2 * s, lineHeight: 1.1 }}>{label}</span>
        <span style={{ color: "#1d1d1f", fontWeight: 700, fontSize: 45 * s, lineHeight: 1.18, marginTop: 9 * s, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.titre}</span>
        <span style={{ color: MUTED, fontSize: 28.5 * s, lineHeight: 1.25, marginTop: 6 * s, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.sous_titre}</span>
        <span style={{ color: MUTED, fontSize: 28.5 * s, lineHeight: 1.27, marginTop: 12 * s, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{o.texte}</span>
      </div>
    </div>
  );
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      <Img src={plaque.url} style={{ position: "absolute", left: 0, top: 0, width, height: plaque.h * s }} />
      <div style={{ position: "absolute", left: x0 * s, top: y0 * s, width: w, height: hImg + hTxt, borderRadius: r, overflow: "hidden", background: "#fff" }}>
        {idx > 0 && oeuvres[idx - 1] && layer(oeuvres[idx - 1], local + per, 1, "prev")}
        {oeuvres[idx] && layer(oeuvres[idx], local, a, "cur")}
      </div>
    </AbsoluteFill>
  );
}

export function HomeScreen({ fond, frames, heure, langue, oeuvres, jours, app, plaque }: { fond: Fond; frames: number; heure: string; langue: string; oeuvres: Oeuvre[]; jours: string[]; app: { nom: string; icone: string | null; widget: string }; plaque?: Plaque }) {
  if (plaque && oeuvres.length) return <HomeScreenReel plaque={plaque} frames={frames} oeuvres={oeuvres} label={app.widget} />;
  return <HomeScreenDessine fond={fond} frames={frames} heure={heure} langue={langue} oeuvres={oeuvres} jours={jours} app={app} />;
}

function HomeScreenDessine({ fond, frames, heure, langue, oeuvres, jours, app }: { fond: Fond; frames: number; heure: string; langue: string; oeuvres: Oeuvre[]; jours: string[]; app: { nom: string; icone: string | null; widget: string } }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const k = width / 1080;
  const lang = langue.slice(0, 2);
  // 0,6 s sur la première page, puis on glisse (0,5 s) vers la page du widget.
  const swipeStart = Math.round(0.6 * FPS), swipeEnd = swipeStart + Math.round(0.5 * FPS);
  const x = interpolate(frame, [swipeStart, swipeEnd], [0, -width], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.25, 0.9, 0.3, 1) });
  // Les jours : après le glissé, le temps restant se partage entre les œuvres, avec un fondu court entre deux.
  const list = oeuvres.length ? oeuvres : [];
  const per = Math.max(1, (frames - swipeEnd) / Math.max(1, list.length));
  const idx = Math.min(list.length - 1, Math.max(0, Math.floor((frame - swipeEnd) / per)));
  const local = frame - swipeEnd - idx * per;
  const fadeIn = idx === 0 ? 1 : interpolate(local, [0, 7], [0, 1], { extrapolateRight: "clamp" });
  const zoom = interpolate(local, [0, per], [1.02, 1.1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const gridLeft = 78 * k, icon = 178 * k, gapX = (width - 2 * gridLeft - 4 * icon) / 3, rowH = 268 * k, top = 210 * k;
  const wallpaper = fond.type === "image" ? fond.url : null;
  const widgetW = width - 2 * gridLeft, widgetH = 1000 * k;
  const pill = Math.min(1, Math.max(0, (frame - swipeEnd + 4) / 6));
  return (
    <AbsoluteFill style={{ backgroundColor: "#1c1c1e", overflow: "hidden" }}>
      {wallpaper && <Img src={wallpaper} style={{ position: "absolute", inset: -80 * k, width: width + 160 * k, height: height + 160 * k, objectFit: "cover", filter: `blur(${46 * k}px) saturate(1.2)` }} />}
      <AbsoluteFill style={{ background: "rgba(0,0,0,0.18)" }} />
      <StatusBar heure={heure} k={k} />
      <div style={{ position: "absolute", top: 0, left: 0, width: width * 2, height, transform: `translateX(${x}px)`, display: "flex" }}>
        {/* Page 1 : des icônes */}
        <div style={{ position: "relative", width, height }}>
          {PAGE1.map((it, i) => (
            <div key={i} style={{ position: "absolute", left: gridLeft + (i % 4) * (icon + gapX), top: top + Math.floor(i / 4) * rowH }}>
              <AppIcon icon={it} size={icon} label lang={lang} />
            </div>
          ))}
        </div>
        {/* Page 2 : le widget de l'app, puis une rangée d'icônes avec celle de l'app */}
        <div style={{ position: "relative", width, height }}>
          <div style={{ position: "absolute", left: gridLeft, top: top, opacity: fadeIn }}>
            {list[idx] && <Widget o={list[idx]} label={app.widget} w={widgetW} h={widgetH} k={k} zoom={zoom} />}
          </div>
          <div style={{ position: "absolute", left: gridLeft, top: top + widgetH + 58 * k, display: "flex", gap: gapX }}>
            <div style={{ width: icon, display: "flex", flexDirection: "column", alignItems: "center", gap: icon * 0.1 }}>
              {app.icone ? <Img src={app.icone} style={{ width: icon, height: icon, borderRadius: icon * 0.225, boxShadow: "0 2px 6px rgba(0,0,0,0.12)" }} /> : <div style={{ width: icon, height: icon, borderRadius: icon * 0.225, background: "#fff" }} />}
              <span style={{ fontFamily: "Inter, sans-serif", fontSize: icon * 0.17, fontWeight: 500, color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,0.4)" }}>{app.nom}</span>
            </div>
            {PAGE2.map((it, i) => <AppIcon key={i} icon={it} size={icon} label lang={lang} />)}
          </div>
        </div>
      </div>
      {/* Le jour, au-dessus du widget */}
      {list.length > 1 && jours[idx] && (
        <div style={{ position: "absolute", top: 128 * k, width: "100%", display: "flex", justifyContent: "center", opacity: pill }}>
          <span style={{ fontFamily: "Inter, sans-serif", fontWeight: 600, fontSize: 36 * k, color: "#fff", padding: `${10 * k}px ${30 * k}px`, borderRadius: 999, background: "rgba(255,255,255,0.22)", backdropFilter: `blur(${20 * k}px)` }}>{jours[idx]}</span>
        </div>
      )}
      {/* Points de page et dock */}
      <div style={{ position: "absolute", bottom: 300 * k, width: "100%", display: "flex", justifyContent: "center", gap: 18 * k }}>
        {[0, 1].map((p) => <span key={p} style={{ width: 16 * k, height: 16 * k, borderRadius: 99, background: "#fff", opacity: (p === 0 ? 1 - Math.abs(x) / width : Math.abs(x) / width) * 0.7 + 0.3 }} />)}
      </div>
      <div style={{ position: "absolute", bottom: 40 * k, left: 36 * k, right: 36 * k, height: 236 * k, borderRadius: 80 * k, background: "rgba(255,255,255,0.22)", backdropFilter: `blur(${30 * k}px)`, display: "flex", alignItems: "center", justifyContent: "space-around", padding: `0 ${30 * k}px` }}>
        {DOCK.map((it, i) => <AppIcon key={i} icon={it} size={icon} lang={lang} />)}
      </div>
    </AbsoluteFill>
  );
}
