"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { btn, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { DemosFilmees } from "@/components/pubs/generator";
import { FormatSelect, useFormats } from "@/components/pubs/library";
import { Recorder } from "@/components/pubs/recorder";
import { adsAssetsStore } from "@/lib/data";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsAsset } from "@/lib/types";
import { cn } from "@/lib/utils";

const BUCKET = "creas";
const TYPES: Record<AdsAsset["type"], string> = { image: "Images", video: "Vidéos", son: "Sons" };
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const kindOf = (f: File): AdsAsset["type"] | null => (f.type.startsWith("image/") ? "image" : f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "son" : null);
const size = (n: number | null) => (n == null ? "" : n > 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo` : `${Math.round(n / 1e3)} Ko`);

/** Les assets des pubs : images, vidéos et sons, pour l'app ou communs à toutes. */
export function Assets({ slug }: { slug: string }) {
  const me = useMe();
  const all = useRows(adsAssetsStore);
  const [portee, setPortee] = useState<"app" | "commun">("app");
  const [type, setType] = useState<AdsAsset["type"] | "">("");
  const [tag, setTag] = useState("");
  const [fmt, setFmt] = useState("");
  const formats = useFormats();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);

  const scope = all.filter((a) => (portee === "app" ? a.app_slug === slug : !a.app_slug));
  const tags = [...new Set(scope.flatMap((a) => a.tags))].sort();
  const list = scope
    .filter((a) => (!type || a.type === type) && (!tag || a.tags.includes(tag)) && (!fmt || (a.formats ?? []).includes(fmt)) && (!q.trim() || a.nom.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  useEffect(() => {
    const missing = list.filter((a) => !(a.id in urls)).slice(0, 60);
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().storage.from(BUCKET).createSignedUrls(missing.map((a) => a.fichier), 3600).then(({ data }) => {
      if (alive) setUrls((u) => ({ ...u, ...Object.fromEntries(missing.map((a, i) => [a.id, data?.[i]?.signedUrl ?? ""])) }));
    });
    return () => { alive = false; };
  }, [list, urls]);

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const kind = kindOf(file);
      if (!kind) { toast.error(`${file.name} : image, vidéo ou son uniquement`); continue; }
      setBusy((n) => n + 1);
      const id = newId();
      const path = `assets/${portee === "app" ? slug : "commun"}/${id}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const { error } = await supabaseBrowser().storage.from(BUCKET).upload(path, file, { contentType: file.type });
      if (error) toast.error(`${file.name} : ${error.message}`);
      else await adsAssetsStore.insert({ id, app_slug: portee === "app" ? slug : null, type: kind, nom: file.name.replace(/\.[^.]+$/, ""), fichier: path, taille: file.size, tags: tag ? [tag] : [], formats: fmt ? [fmt] : [], created_by: me.short, created_at: new Date().toISOString() });
      setBusy((n) => n - 1);
    }
  }
  async function remove(a: AdsAsset) {
    await supabaseBrowser().storage.from(BUCKET).remove([a.fichier]);
    void adsAssetsStore.remove(a.id);
  }
  const setTags = (a: AdsAsset, raw: string) => {
    const next = [...new Set(raw.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (next.join(",") !== a.tags.join(",")) void adsAssetsStore.update(a.id, { tags: next });
  };

  return (
    <>
      {portee === "app" && <Recorder slug={slug} />}
      <DemosFilmees slug={slug} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          <button type="button" className={chip(portee === "app")} onClick={() => { setPortee("app"); setTag(""); }}>Cette app</button>
          <button type="button" className={chip(portee === "commun")} onClick={() => { setPortee("commun"); setTag(""); }}>Toutes les apps</button>
        </div>
        <div className="flex gap-1">
          <button type="button" className={chip(!type)} onClick={() => setType("")}>Tout</button>
          {(Object.keys(TYPES) as AdsAsset["type"][]).map((t) => <button key={t} type="button" className={chip(type === t)} onClick={() => setType(t)}>{TYPES[t]} <span className="font-mono opacity-70">{scope.filter((a) => a.type === t).length}</span></button>)}
        </div>
        <select value={fmt} onChange={(e) => setFmt(e.target.value)} aria-label="Format" className={cn(field, "h-8 text-[12.5px]")}>
          <option value="">Tous formats</option>
          <optgroup label="Statiques">{formats.filter((f) => f.type === "statique").map((f) => <option key={f.id} value={f.id}>{f.nom} · {scope.filter((a) => (a.formats ?? []).includes(f.id)).length}</option>)}</optgroup>
          <optgroup label="Vidéos">{formats.filter((f) => f.type === "video").map((f) => <option key={f.id} value={f.id}>{f.nom} · {scope.filter((a) => (a.formats ?? []).includes(f.id)).length}</option>)}</optgroup>
        </select>
        <label className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher" aria-label="Chercher un asset" className={cn(field, "h-8 w-full pl-8")} />
        </label>
        <input ref={input} type="file" multiple accept="image/*,video/*,audio/*" className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        <button type="button" onClick={() => input.current?.click()} disabled={busy > 0} className={btn}><Upload className="size-3.5" aria-hidden /> {busy ? `Envoi… ${busy}` : "Ajouter"}</button>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          <button type="button" className={chip(!tag)} onClick={() => setTag("")}>Tous les tags</button>
          {tags.map((t) => <button key={t} type="button" className={chip(tag === t)} onClick={() => setTag(tag === t ? "" : t)}>{t}</button>)}
        </div>
      )}
      {!list.length && <p className="text-[13px] text-muted-foreground">Aucun asset.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {list.map((a) => {
          const url = urls[a.id];
          return (
            <article key={a.id} className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
              {a.type === "son" ? (
                <div className="flex aspect-[4/3] items-center bg-muted px-2">{url && <audio src={url} controls preload="none" className="w-full" />}</div>
              ) : a.type === "video" ? (
                url ? <video src={url} controls preload="metadata" className="aspect-[4/3] w-full bg-muted object-contain" /> : <div className="aspect-[4/3] bg-muted" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- fichier privé, URL signée
                url ? <img src={url} alt="" loading="lazy" className="aspect-[4/3] w-full bg-muted object-contain" /> : <div className="aspect-[4/3] bg-muted" />
              )}
              <div className="flex flex-col gap-1 p-2.5">
                <div className="flex items-center gap-1.5">
                  <input defaultValue={a.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== a.nom && void adsAssetsStore.update(a.id, { nom: e.target.value.trim() })} aria-label="Nom" className="min-w-0 flex-1 truncate bg-transparent text-[12.5px] font-medium outline-none" />
                  {url && <a href={url} download={a.nom} className="text-muted-foreground hover:text-foreground" aria-label="Télécharger"><Download className="size-3.5" /></a>}
                  <button type="button" onClick={() => void remove(a)} className="text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-bad" aria-label="Supprimer"><Trash2 className="size-3.5" /></button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(a.formats ?? []).map((f) => <button key={f} type="button" onClick={() => void adsAssetsStore.update(a.id, { formats: a.formats.filter((x) => x !== f) })} className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium hover:line-through" title="Retirer">{formats.find((x) => x.id === f)?.nom ?? f}</button>)}
                </div>
                <FormatSelect value={null} formats={formats.filter((f) => !(a.formats ?? []).includes(f.id))} onChange={(v) => v && void adsAssetsStore.update(a.id, { formats: [...(a.formats ?? []), v] })} className="w-full" />
                <input key={a.tags.join(",")} defaultValue={a.tags.join(", ")} onBlur={(e) => setTags(a, e.target.value)} aria-label="Tags" placeholder="tags" className="bg-transparent text-[11.5px] text-muted-foreground outline-none" />
                {a.type === "son" && <Morceau a={a} />}
                <span className="font-mono text-[10.5px] text-faint">{size(a.taille)}</span>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

/** Le morceau reconnu par l'IA dans un son, et l'original libre de droits s'il a été retrouvé. */
function Morceau({ a }: { a: AdsAsset }) {
  const [busy, setBusy] = useState(false);
  const meta = (a.meta ?? {}) as { morceau?: { reconnu: boolean; titre: string; compositeur: string; genre: string }; original_id?: string; original_raison?: string; morceau_erreur?: string; extrait_id?: string };
  async function identifier() {
    setBusy(true);
    const r = (await fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "identifier_son", id: a.id }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as { ok?: boolean; raison?: string; error?: string };
    setBusy(false);
    if (r.error) toast.error(r.error);
    else if (r.ok) toast.success("Original trouvé et ajouté aux sons");
    else if (r.raison) toast(r.raison);
    void adsAssetsStore.load();
  }
  if (meta.extrait_id) return <span className="text-[11px] text-good">Original entier, libre de droits</span>;
  const m = meta.morceau;
  return (
    <div className="flex flex-col gap-0.5 text-[11px]">
      {m && <span className="truncate" title={m.genre}>{m.reconnu ? `${m.titre} · ${m.compositeur}` : `Non reconnu · ${m.genre}`}</span>}
      {meta.original_id ? <span className="text-good">Remplacé par l&apos;original</span> : meta.original_raison ? <span className="text-muted-foreground">{meta.original_raison}</span> : null}
      {!meta.original_id && <button type="button" disabled={busy} onClick={() => void identifier()} className="self-start text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{busy ? "Écoute…" : m ? "Réécouter" : "Retrouver le morceau"}</button>}
    </div>
  );
}
