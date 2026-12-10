"use client";

import { useState } from "react";
import { Check, Copy, Download, ImageIcon, Paintbrush, RefreshCw, Sparkles, Star, Trash2, Wand2 } from "lucide-react";
import { zipSync } from "fflate";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { appsStore, devBrandStore, devIconsStore } from "@/lib/data";
import type { DevAppSettings, DevIcon } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const STYLES = [
  ["minimal", "Minimal"], ["doux", "3D doux"], ["glossy", "Glossy"], ["mascotte", "Mascotte"], ["lettre", "Monogramme"], ["illustre", "Illustré"],
] as const;
const field = "min-w-0 rounded-lg border border-line bg-glass px-3 text-[13.5px] outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong";
const squircle = (size: number) => ({ width: size, height: size, borderRadius: size * 0.2237 });

async function post<T>(body: unknown): Promise<T & { error?: string }> {
  return fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "Réseau indisponible." }));
}
const copy = (text: string, label = "Copié") => void navigator.clipboard.writeText(text).then(() => toast(label));

/** Redimensionne l'icône en PNG opaque (Apple refuse la transparence). */
async function png(img: HTMLImageElement, size: number, bg = "#ffffff") {
  const c = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, size, size);
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}
const ANDROID = [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]] as const;

async function downloadPack(app: AppRow, icon: DevIcon) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = icon.url;
  await img.decode();
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    "ios/AppIcon.appiconset/AppIcon-1024.png": await png(img, 1024),
    "ios/AppIcon.appiconset/Contents.json": enc.encode(JSON.stringify({ images: [{ filename: "AppIcon-1024.png", idiom: "universal", platform: "ios", size: "1024x1024" }], info: { author: "xcode", version: 1 } }, null, 2)),
    "android/play-store-512.png": await png(img, 512),
    "web/apple-touch-icon.png": await png(img, 180),
    "web/icon-512.png": await png(img, 512),
    "web/favicon-32.png": await png(img, 32),
  };
  for (const [d, s] of ANDROID) files[`android/mipmap-${d}/ic_launcher.png`] = await png(img, s);
  const url = URL.createObjectURL(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${app.slug}-icone.zip` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function Identity({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const brand = useRows(devBrandStore).find((b) => b.app_slug === app.slug);
  const icons = useRows(devIconsStore).filter((i) => i.app_slug === app.slug).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [brief, setBrief] = useState<string | null>(null);
  const [style, setStyle] = useState<string | null>(null);
  const [couleur, setCouleur] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const briefValue = brief ?? brand?.brief ?? settings?.pitch ?? "";
  const styleValue = style ?? brand?.style ?? "minimal";
  const couleurValue = couleur ?? brand?.couleur ?? "";
  const picked = icons.find((i) => i.id === pickedId) ?? icons.find((i) => i.chosen) ?? icons[0];

  async function generate() {
    if (!briefValue.trim()) return void toast.error("Décris l'app en une ou deux phrases.");
    setBusy(4);
    const res = await post<{ ok?: number }>({ action: "identite", app: app.slug, brief: briefValue, style: styleValue, couleur: couleurValue || undefined, n: 4 });
    setBusy(0);
    if (res.error) return void toast.error(res.error);
    void devBrandStore.load();
    void devIconsStore.load();
    setPickedId(null);
    toast(`${res.ok} icône${(res.ok ?? 0) > 1 ? "s" : ""} générée${(res.ok ?? 0) > 1 ? "s" : ""}`);
  }
  async function more(prompt: string, parent?: string) {
    setBusy(1);
    const res = await post<{ id?: string }>({ action: "icone", app: app.slug, prompt, parent });
    setBusy(0);
    if (res.error) return void toast.error(res.error);
    void devIconsStore.load();
    if (res.id) setPickedId(res.id);
  }
  async function choose(icon: DevIcon) {
    await Promise.all(icons.filter((i) => i.chosen && i.id !== icon.id).map((i) => devIconsStore.update(i.id, { chosen: false })));
    await devIconsStore.update(icon.id, { chosen: true });
    toast("Icône choisie");
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Panel title="Brief">
          <div className="flex flex-col gap-3">
            <textarea value={briefValue} onChange={(e) => setBrief(e.target.value)} rows={3} placeholder="Ce que fait l'app, pour qui, l'ambiance voulue…" aria-label="Brief de l'app" className={cn(field, "resize-y py-2")} />
            <div className="flex flex-wrap items-center gap-1.5">
              {STYLES.map(([k, label]) => (
                <button key={k} type="button" aria-pressed={styleValue === k} onClick={() => setStyle(k)} className={cn("h-8 rounded-lg border px-3 text-[12.5px] font-medium transition-colors duration-100", styleValue === k ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>{label}</button>
              ))}
              <label className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2 text-[12.5px] text-muted-foreground">
                <Paintbrush className="size-3.5" aria-hidden /> Couleur
                <input type="color" value={couleurValue || "#ff7a1a"} onChange={(e) => setCouleur(e.target.value)} aria-label="Couleur imposée" className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" />
                {couleurValue && <button type="button" onClick={() => setCouleur("")} className="text-[11px] hover:text-foreground">libre</button>}
              </label>
              <button type="button" onClick={() => void generate()} disabled={busy > 0} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[13px] font-semibold text-background disabled:opacity-50">
                <Sparkles className={cn("size-3.5", busy > 0 && "animate-pulse")} aria-hidden /> {busy ? "Génération…" : icons.length ? "Regénérer" : "Générer l'identité"}
              </button>
            </div>
          </div>
        </Panel>

        <Panel title={<span>Icônes <span className="font-mono text-muted-foreground">{icons.length || ""}</span></span>}>
          {!icons.length && !busy ? (
            <div className="flex flex-col items-center gap-2 py-10 text-[13px] text-muted-foreground"><ImageIcon className="size-6" aria-hidden /> Aucune icône pour l&apos;instant</div>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6">
              {Array.from({ length: busy }, (_, i) => <div key={`s${i}`} className="aspect-square animate-pulse bg-muted" style={{ borderRadius: "22.37%" }} />)}
              {icons.map((icon) => (
                <button key={icon.id} type="button" onClick={() => setPickedId(icon.id)} aria-label="Voir l'icône" aria-pressed={picked?.id === icon.id} className={cn("group/icon relative aspect-square overflow-hidden outline-none transition-transform duration-100 hover:scale-[1.03]", picked?.id === icon.id && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} style={{ borderRadius: "22.37%" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={icon.url} alt="" className="size-full object-cover" />
                  {icon.chosen && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-now text-white"><Star className="size-3 fill-current" aria-hidden /></span>}
                  {icon.parent_id && <span className="absolute bottom-1.5 left-1.5 rounded bg-background/85 px-1 text-[10px] font-semibold">retouche</span>}
                </button>
              ))}
            </div>
          )}
        </Panel>

        {brand && (
          <Panel title="Univers">
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-5 gap-2">
                {brand.palette.map((c) => (
                  <button key={c.hex} type="button" onClick={() => copy(c.hex, `${c.hex} copié`)} className="group/sw flex flex-col gap-1.5 text-left">
                    <span className="h-14 rounded-lg border border-line" style={{ background: c.hex }} />
                    <span className="truncate text-[12px] font-medium">{c.nom}</span>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">{c.hex}<Copy className="size-3 opacity-0 group-hover/sw:opacity-100" aria-hidden /></span>
                  </button>
                ))}
              </div>
              {brand.ton && <p className="text-[13px] text-muted-foreground">{brand.ton}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Chips title="Noms" items={brand.noms} />
                <Chips title="Sous-titres App Store" items={brand.slogans} mono />
              </div>
            </div>
          </Panel>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {picked ? <Detail key={picked.id} app={app} icon={picked} busy={busy > 0} onMore={more} onChoose={choose} onDelete={async () => { await devIconsStore.remove(picked.id); setPickedId(null); }} /> : null}
      </div>
    </div>
  );
}

function Chips({ title, items, mono }: { title: string; items: string[]; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-muted-foreground">{title}</span>
      <div className="flex flex-wrap gap-1.5">
        {items.map((n) => (
          <button key={n} type="button" onClick={() => copy(n)} className="rounded-md border border-line px-2 py-1 text-left text-[12.5px] hover:border-line-strong">
            {n}{mono && <span className="ml-1.5 font-mono text-[10.5px] text-faint">{n.length}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function Detail({ app, icon, busy, onMore, onChoose, onDelete }: { app: AppRow; icon: DevIcon; busy: boolean; onMore: (prompt: string, parent?: string) => Promise<void>; onChoose: (i: DevIcon) => Promise<void>; onDelete: () => Promise<void> }) {
  const [edit, setEdit] = useState("");
  const [dark, setDark] = useState(false);
  const isLogo = app.logo_url === icon.url;
  const btn = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] font-medium hover:border-line-strong disabled:opacity-50";
  return (
    <Panel title="Aperçu" action={<button type="button" onClick={() => setDark((d) => !d)} className="text-[12px] text-muted-foreground hover:text-foreground">{dark ? "Fond clair" : "Fond sombre"}</button>}>
      <div className="flex flex-col gap-4">
        <div className={cn("flex flex-col items-center gap-4 rounded-xl p-5", dark ? "bg-[#1c1c1e]" : "bg-[linear-gradient(160deg,#e9e4dc,#cfd8dc)]")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={icon.url} alt="" style={squircle(140)} className="object-cover shadow-lg" />
          <div className="flex items-end gap-4">
            {[60, 40, 29].map((s) => (
              <div key={s} className="flex flex-col items-center gap-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={icon.url} alt="" style={squircle(s)} className="object-cover" />
                {s === 60 && <span className={cn("text-[11px]", dark ? "text-white" : "text-black/80")}>{app.name}</span>}
              </div>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => void onChoose(icon)} disabled={icon.chosen} className={btn}>{icon.chosen ? <><Check className="size-3.5" aria-hidden /> Choisie</> : <><Star className="size-3.5" aria-hidden /> Choisir</>}</button>
          <button type="button" onClick={() => void appsStore.update(app.slug, { logo_url: icon.url }).then(() => toast("Logo de l'app mis à jour"))} disabled={isLogo} className={btn}>{isLogo ? <><Check className="size-3.5" aria-hidden /> Logo du QG</> : "Logo du QG"}</button>
          <button type="button" onClick={() => void downloadPack(app, icon).catch(() => toast.error("Export impossible."))} className={cn(btn, "col-span-2 border-foreground bg-foreground text-background")}><Download className="size-3.5" aria-hidden /> Pack Xcode + Play + web</button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (edit.trim()) void onMore(edit.trim(), icon.id).then(() => setEdit("")); }} className="flex flex-col gap-2">
          <textarea value={edit} onChange={(e) => setEdit(e.target.value)} rows={2} placeholder="Retoucher : fond plus sombre, symbole plus gros…" aria-label="Retouche" className={cn(field, "resize-none py-2")} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !edit.trim()} className={cn(btn, "flex-1")}><Wand2 className="size-3.5" aria-hidden /> Retoucher</button>
            {icon.prompt && <button type="button" disabled={busy} onClick={() => void onMore(icon.prompt!)} className={cn(btn, "flex-1")}><RefreshCw className="size-3.5" aria-hidden /> Variante</button>}
            <button type="button" aria-label="Supprimer l'icône" onClick={() => void onDelete()} className={cn(btn, "hover:text-bad")}><Trash2 className="size-3.5" aria-hidden /></button>
          </div>
        </form>
        {icon.prompt && <details className="text-[12px] text-muted-foreground"><summary className="cursor-pointer">Prompt</summary><p className="mt-1.5">{icon.prompt}</p></details>}
      </div>
    </Panel>
  );
}
