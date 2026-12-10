"use client";

import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { Download, ImagePlus, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { toBitmap } from "@/lib/heic";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Les tailles d'écran demandées par Apple pour l'iPhone. */
const SIZES = [
  { key: "6.9", label: "6,9 pouces", w: 1320, h: 2868 },
  { key: "6.5", label: "6,5 pouces", w: 1242, h: 2688 },
] as const;
type Shot = { id: string; name: string; bitmap: ImageBitmap; caption: string };

/** Dessine une capture au format Vik : fond de la couleur de l'app, titre en haut, écran arrondi avec une ombre. */
function draw(canvas: HTMLCanvasElement, shot: Shot, w: number, h: number, color: string, text: string) {
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  // Le titre : jusqu'à 3 lignes, centré.
  const size = Math.round(w * 0.072);
  g.font = `700 ${size}px Geist, -apple-system, "SF Pro Display", Helvetica, Arial, sans-serif`;
  g.fillStyle = text;
  g.textAlign = "center";
  g.textBaseline = "top";
  const words = shot.caption.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && g.measureText(`${last} ${word}`).width <= w * 0.84) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const top = Math.round(h * 0.06);
  lines.slice(0, 3).forEach((line, i) => g.fillText(line, w / 2, top + i * size * 1.15));
  // L'écran.
  const textBottom = top + Math.max(1, Math.min(3, lines.length)) * size * 1.15 + h * 0.035;
  const maxW = w * 0.82, maxH = h - textBottom - h * 0.04;
  const scale = Math.min(maxW / shot.bitmap.width, maxH / shot.bitmap.height);
  const sw = shot.bitmap.width * scale, sh = shot.bitmap.height * scale;
  const x = (w - sw) / 2, y = textBottom;
  const r = sw * 0.09;
  g.save();
  g.shadowColor = "rgba(0,0,0,0.28)";
  g.shadowBlur = w * 0.04;
  g.shadowOffsetY = w * 0.015;
  g.beginPath();
  g.roundRect(x, y, sw, sh, r);
  g.fillStyle = "#000";
  g.fill();
  g.restore();
  g.save();
  g.beginPath();
  g.roundRect(x, y, sw, sh, r);
  g.clip();
  g.drawImage(shot.bitmap, x, y, sw, sh);
  g.restore();
}

const luminance = (hex: string) => {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

function Preview({ shot, color, text }: { shot: Shot; color: string; text: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) draw(ref.current, shot, 330, 717, color, text); }, [shot, color, text]);
  return <canvas ref={ref} className="h-auto w-full rounded-xl border border-line" aria-label={`Aperçu : ${shot.caption || shot.name}`} />;
}

/**
 * Captures d'écran : on dépose les captures brutes du simulateur (PNG, JPEG ou HEIC), on écrit un titre par capture,
 * et le QG les met au format Vik aux tailles d'Apple. Le ZIP se télécharge ; l'envoi vers App Store Connect est désactivé.
 */
export function Screens({ app }: { app: AppRow }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [color, setColor] = useState(app.color ?? "#111111");
  const [dropping, setDropping] = useState(false);
  const text = luminance(color) > 0.6 ? "#111111" : "#ffffff";

  async function add(files: Iterable<File>) {
    const next: Shot[] = [];
    for (const file of files) {
      try {
        next.push({ id: crypto.randomUUID(), name: file.name, bitmap: await toBitmap(file), caption: "" });
      } catch {
        toast.error(`Impossible de lire « ${file.name} »`);
      }
    }
    setShots((s) => [...s, ...next].slice(0, 10));
  }
  async function download() {
    const files: Record<string, Uint8Array> = {};
    const canvas = document.createElement("canvas");
    for (const size of SIZES) {
      for (const [i, shot] of shots.entries()) {
        draw(canvas, shot, size.w, size.h, color, text);
        const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/png"));
        files[`${app.slug}-${size.key}/${String(i + 1).padStart(2, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
      }
    }
    const url = URL.createObjectURL(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${app.slug}-captures.zip` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return (
    <Panel
      title="Captures d'écran"
      caption="Dépose les captures du simulateur, écris un titre par capture. Export en 6,9 et 6,5 pouces."
      action={
        <div className="flex shrink-0 items-center gap-2">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2 text-[12.5px]">
            Couleur <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Couleur de fond" className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" />
          </label>
          <button type="button" disabled={!shots.length} onClick={() => void download()} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[12.5px] font-semibold text-background disabled:opacity-40"><Download className="size-3.5" aria-hidden /> Télécharger le ZIP</button>
        </div>
      }
    >
      <div
        onDragOver={(e) => { e.preventDefault(); setDropping(true); }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => { e.preventDefault(); setDropping(false); void add([...e.dataTransfer.files]); }}
        className={cn("grid grid-cols-2 gap-3 rounded-xl sm:grid-cols-3 lg:grid-cols-5", dropping && "ring-2 ring-now")}
      >
        {shots.map((shot, i) => (
          <div key={shot.id} className="group/shot relative flex flex-col gap-2">
            <Preview shot={shot} color={color} text={text} />
            <textarea value={shot.caption} rows={2} placeholder={`Titre ${i + 1}`} aria-label={`Titre de la capture ${i + 1}`} onChange={(e) => setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, caption: e.target.value } : x)))} className="resize-none rounded-lg border border-line bg-glass px-2 py-1.5 text-[12.5px] outline-none focus:border-line-strong" />
            <button type="button" aria-label={`Retirer la capture ${i + 1}`} onClick={() => setShots((s) => s.filter((x) => x.id !== shot.id))} className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-md bg-background/80 text-muted-foreground opacity-0 transition-opacity duration-100 group-hover/shot:opacity-100 hover:text-bad focus-visible:opacity-100"><Trash2 className="size-3.5" aria-hidden /></button>
          </div>
        ))}
        {shots.length < 10 && (
          <label className="flex aspect-[330/717] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-[12.5px] text-muted-foreground hover:text-foreground">
            <ImagePlus className="size-5" aria-hidden />
            Ajouter des captures
            <input type="file" accept="image/*,.heic,.heif" multiple className="sr-only" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
          </label>
        )}
      </div>
      <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><Lock className="size-3.5" aria-hidden /> Envoi vers App Store Connect : désactivé</p>
    </Panel>
  );
}
