"use client";

import { useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useFormats } from "@/components/pubs/library";
import { useSigned } from "@/components/pubs/signed";
import { adsAssetsStore, adsFormatsStore, adsVeilleStore } from "@/lib/data";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsFormat } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const slugify = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Les formats de pubs : statiques et vidéos. Description et exemples servent à l'IA pour ranger les pubs. */
export function Formats() {
  const formats = useFormats();
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Column type="statique" title="Statiques" formats={formats.filter((f) => f.type === "statique")} />
      <Column type="video" title="Vidéos" formats={formats.filter((f) => f.type === "video")} />
    </div>
  );
}

function Column({ type, title, formats }: { type: AdsFormat["type"]; title: string; formats: AdsFormat[] }) {
  const me = useMe();
  const [nom, setNom] = useState("");
  function add() {
    const n = nom.trim();
    if (!n) return;
    const id = `${slugify(n)}-${newId().slice(0, 4)}`;
    void adsFormatsStore.insert({ id, type, nom: n, description: null, exemples: [], sort_order: (formats.at(-1)?.sort_order ?? 0) + 1, created_by: me.short, created_at: new Date().toISOString() });
    setNom("");
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-[13px] font-semibold">{title} <span className="font-mono font-normal text-muted-foreground">{formats.length}</span></h2>
      {formats.map((f) => <FormatCard key={f.id} f={f} />)}
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
        <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder={type === "statique" ? "Nouveau format statique" : "Nouveau format vidéo"} aria-label="Nouveau format" className={cn(field, "h-9 flex-1")} />
        <button type="submit" disabled={!nom.trim()} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong disabled:opacity-50"><Plus className="size-3.5" aria-hidden /> Ajouter</button>
      </form>
    </section>
  );
}

function FormatCard({ f }: { f: AdsFormat }) {
  const urls = useSigned(f.exemples);
  const used = useRows(adsVeilleStore).filter((a) => a.format_id === f.id).length;
  const assets = useRows(adsAssetsStore).filter((a) => (a.formats ?? []).includes(f.id)).length;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(files: FileList | null) {
    const list = Array.from(files ?? []).filter((x) => x.type.startsWith("image/"));
    if (!list.length) return;
    setBusy(true);
    const added: string[] = [];
    for (const file of list) {
      const path = `formats/${f.id}/${newId()}.${file.type.includes("png") ? "png" : "jpg"}`;
      const { error } = await supabaseBrowser().storage.from("creas").upload(path, file, { contentType: file.type });
      if (error) toast.error(error.message);
      else added.push(path);
    }
    setBusy(false);
    if (added.length) void adsFormatsStore.update(f.id, { exemples: [...f.exemples, ...added] });
  }
  async function dropExample(path: string) {
    await supabaseBrowser().storage.from("creas").remove([path]);
    void adsFormatsStore.update(f.id, { exemples: f.exemples.filter((x) => x !== path) });
  }
  return (
    <article className="group flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
      <div className="flex items-center gap-2">
        <input defaultValue={f.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== f.nom && void adsFormatsStore.update(f.id, { nom: e.target.value.trim() })} aria-label="Nom du format" className="min-w-0 flex-1 bg-transparent text-[13.5px] font-semibold outline-none" />
        <span className="font-mono text-[11px] text-muted-foreground">{used} pubs · {assets} assets</span>
        <button type="button" onClick={() => { void confirmer(`Supprimer le format « ${f.nom} » ?`).then((ok) => { if (ok) void adsFormatsStore.remove(f.id); }); }} className="text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad" aria-label="Supprimer le format"><Trash2 className="size-3.5" /></button>
      </div>
      <textarea defaultValue={f.description ?? ""} onBlur={(e) => e.target.value !== (f.description ?? "") && void adsFormatsStore.update(f.id, { description: e.target.value || null })} rows={2} placeholder="À quoi on le reconnaît (pour l'IA)" aria-label="Description" className={cn(field, "h-auto resize-none py-1.5 text-[12.5px]")} />
      <div className="flex flex-wrap gap-1.5">
        {f.exemples.map((p) => (
          <span key={p} className="group/ex relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- exemple privé, URL signée */}
            {urls[p] ? <img src={urls[p]} alt="" className="h-20 w-16 rounded-md bg-muted object-cover" /> : <span className="block h-20 w-16 rounded-md bg-muted" />}
            <button type="button" onClick={() => void dropExample(p)} className="absolute -top-1 -right-1 hidden rounded-full bg-foreground p-0.5 text-background group-hover/ex:block" aria-label="Retirer l'exemple"><X className="size-3" /></button>
          </span>
        ))}
        <input ref={input} type="file" multiple accept="image/*" className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="grid h-20 w-16 place-items-center rounded-md border border-dashed border-line-strong text-muted-foreground hover:text-foreground" aria-label="Ajouter des exemples"><ImagePlus className={cn("size-4", busy && "animate-pulse")} /></button>
      </div>
    </article>
  );
}
