"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bookmark, ChevronLeft, ChevronRight, ExternalLink, Music, Play, Plus, RefreshCw, Repeat, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useSigned } from "@/components/pubs/signed";
import { adsConcurrentsStore, adsCreasStore, adsFormatsStore, adsVeilleStore, appsStore, competitorsStore, genCreasStore } from "@/lib/data";
import { int } from "@/lib/format";
import { LANGUES, guessLang } from "@/lib/pubs/lang";
import { newId, useRows } from "@/lib/store";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AdsInfo } from "@/lib/competitors-types";
import type { AdsFormat, AdsVeille } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer, demander } from "@/lib/dialogue";

type LibAd = {
  id: string; page_id: string; page_name: string; debut: string; fin: string | null; active: boolean; jours: number;
  texte: string; titre: string | null; lien: string | null; plateformes: string[]; langues: string[]; portee: number | null; variantes: number; ids: string[];
  logo?: string | null; likes?: number | null; categorie?: string | null;
};
type Vis = { image: string | null; video: string | null };

const PAYS: Record<string, string> = { ALL: "Tous les pays", EU: "Europe", US: "États-Unis", GB: "Royaume-Uni", FR: "France", DE: "Allemagne", ES: "Espagne", IT: "Italie", NL: "Pays-Bas", BE: "Belgique", PT: "Portugal", PL: "Pologne", SE: "Suède" };
const TRI = { jours: "Plus longue diffusion", recent: "Plus récentes", variantes: "Plus de variantes", portee: "Plus d'impressions" } as const;
type Tri = keyof typeof TRI;
const STATUTS: Record<AdsVeille["statut"], [string, string]> = { nouveau: ["Nouvelle", "bg-muted text-muted-foreground"], a_recreer: ["À recréer", "bg-now-soft text-now"], inspiration: ["Idée", "bg-info-soft text-info"], recree: ["Recréée", "bg-good-soft text-good"] };
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const logoOf = (page_id: string, logo?: string | null) => logo || (/^\d+$/.test(page_id) ? `https://graph.facebook.com/${page_id}/picture?type=square&width=80&height=80` : "");
const langOf = (a: LibAd) => guessLang(`${a.titre ?? ""} ${a.texte}`, a.langues);
const isMeta = (id: string) => /^\d+$/.test(id);
const post = (body: object) => fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "réseau" }));

export function Logo({ page_id, logo, size = 20 }: { page_id: string; logo?: string | null; size?: number }) {
  const src = logoOf(page_id, logo);
  if (!src) return <span className="shrink-0 rounded-full bg-muted" style={{ width: size, height: size }} />;
  // eslint-disable-next-line @next/next/no-img-element -- logo de page Facebook externe
  return <img src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" className="shrink-0 rounded-full bg-muted object-cover" style={{ width: size, height: size }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />;
}

export function useFormats() {
  return useRows(adsFormatsStore).sort((a, b) => a.sort_order - b.sort_order || a.nom.localeCompare(b.nom));
}

/** Le choix d'un format, groupé Statiques / Vidéos. */
export function FormatSelect({ value, onChange, formats, media, className }: { value: string | null | undefined; onChange: (v: string | null) => void; formats: AdsFormat[]; media?: "image" | "video" | null; className?: string }) {
  const groups: [string, AdsFormat[]][] = [["Statiques", formats.filter((f) => f.type === "statique" && media !== "video")], ["Vidéos", formats.filter((f) => f.type === "video" && media !== "image")]];
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} aria-label="Format" className={cn("h-7 min-w-0 rounded-md border border-line bg-transparent px-1.5 text-[12px] outline-none", !value && "text-muted-foreground", className)}>
      <option value="">Format ?</option>
      {groups.filter(([, l]) => l.length).map(([g, l]) => <optgroup key={g} label={g}>{l.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}</optgroup>)}
    </select>
  );
}

export function Library({ slug }: { slug: string }) {
  const saved = useRows(adsVeilleStore).filter((s) => !s.app_slug || s.app_slug === slug);
  const [vue, setVue] = useState<"pubs" | "recherche">("pubs");
  return (
    <>
      <div className="flex gap-1">
        <button type="button" className={chip(vue === "pubs")} onClick={() => setVue("pubs")}>Bibliothèque <span className="font-mono opacity-70">{saved.length}</span></button>
        <button type="button" className={cn(chip(vue === "recherche"), "inline-flex items-center gap-1")} onClick={() => setVue("recherche")}><Search className="size-3" aria-hidden /> Recherche libre</button>
      </div>
      {vue === "pubs" ? <Pubs slug={slug} saved={saved} /> : <Recherche slug={slug} saved={saved} />}
    </>
  );
}

/** Crée la créa à faire dans l'onglet Créas, avec la pub d'origine en modèle. */
export async function recreerMain(s: AdsVeille, o: { slug: string; formats: AdsFormat[]; who: string }) {
  const { slug, formats } = o;
  const id = newId();
  let fichier: string | null = null;
  if (s.fichier) {
    const to = `${slug}/${id}-modele.${s.fichier.split(".").pop() ?? "jpg"}`;
    const { error } = await supabaseBrowser().storage.from("creas").copy(s.fichier, to);
    if (!error) fichier = to;
  }
  const now = new Date().toISOString();
  const f = formats.find((x) => x.id === s.format_id);
  await adsCreasStore.insert({ id, app_slug: slug, titre: `D'après ${s.page_name ?? "une pub"}`, fichier, type: s.media === "video" && s.source === "manuel" ? "video" : "image", accroche: s.titre, angle: null, format: null, style: f?.nom ?? null, statut: "idee", ad_id: null, notes: [s.notes, isMeta(s.id) ? `Modèle : https://www.facebook.com/ads/library/?id=${s.id}` : null].filter(Boolean).join("\n") || null, sort_order: 0, created_by: o.who, created_at: now, updated_at: now });
  void adsVeilleStore.update(s.id, { statut: "recree", updated_at: now });
  toast("Créa ajoutée dans Créas");
}
/** Garde le son d'une pub vidéo dans les sons. */
export async function garderSon(s: AdsVeille, slug: string) {
  const nom = (await demander("Nom du son", `Son · ${s.page_name ?? "pub"}`))?.trim();
  if (!nom) return;
  const categorie = (await demander("Catégorie de musique (ex. classique, tendance, calme)", "tendance"))?.trim().toLowerCase();
  if (!categorie) return;
  const t = toast.loading("Récupération du son…");
  const r = await fetch("/api/pubs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "son", id: s.id, nom, categorie, app: slug || null }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }));
  toast.dismiss(t);
  if (r.error) toast.error(r.error); else toast.success(`« ${nom} » ajouté aux sons (${categorie})`);
}
/** Retire une pub de la bibliothèque (et son visuel copié). */
export async function retirerPub(s: AdsVeille) {
  if (s.fichier) await supabaseBrowser().storage.from("creas").remove([s.fichier]);
  void adsVeilleStore.remove(s.id);
}

// ------------------------------------------------------------------ bibliothèque gardée
function Pubs({ slug, saved }: { slug: string; saved: AdsVeille[] }) {
  const me = useMe();
  const formats = useFormats();
  const [page, setPage] = useState("");
  const [format, setFormat] = useState("");
  const [media, setMedia] = useState<"" | "image" | "video">("");
  const [statut, setStatut] = useState<AdsVeille["statut"] | "">("");
  const [langue, setLangue] = useState("");
  const [tri, setTri] = useState<"jours" | "recent" | "portee" | "ajout">("jours");
  const [actives, setActives] = useState(false);
  const [q, setQ] = useState("");
  const [duree, setDuree] = useState<0 | 7 | 30 | 90>(0);
  const [nb, setNb] = useState(60);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [agir, setAgir] = useState<Agir>(null);
  const [busy, setBusy] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const mots = norm(q);
  const base = saved.filter((a) => (!page || a.page_id === page) && (!media || a.media === media) && (!statut || a.statut === statut) && (!langue || a.langue === langue) && (!actives || a.active) && (!duree || (a.jours ?? 0) >= duree) && (!mots || norm(`${a.page_name ?? ""} ${a.titre ?? ""} ${a.texte ?? ""} ${a.notes ?? ""}`).includes(mots)));
  const list = base.filter((a) => !format || (format === "?" ? !a.format_id : a.format_id === format)).sort((a, b) => {
    if (tri === "recent") return (b.debut ?? b.created_at).localeCompare(a.debut ?? a.created_at);
    if (tri === "ajout") return b.created_at.localeCompare(a.created_at);
    if (tri === "portee") return (b.portee ?? 0) - (a.portee ?? 0);
    return (b.jours ?? 0) - (a.jours ?? 0);
  });
  const urls = useSigned(list.slice(0, nb).map((a) => a.fichier));
  const count = (f: string) => base.filter((a) => (f === "?" ? !a.format_id : a.format_id === f)).length;
  const langs = [...new Set(saved.map((a) => a.langue).filter((l): l is string => Boolean(l)))];
  const set = (s: AdsVeille, patch: Partial<AdsVeille>) => void adsVeilleStore.update(s.id, { ...patch, updated_at: new Date().toISOString() });

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
      if (!kind) { toast.error(`${file.name} : image ou vidéo uniquement`); continue; }
      setBusy((n) => n + 1);
      const id = newId();
      const path = `veille/manuel-${id}.${file.name.split(".").pop()?.toLowerCase() || (kind === "video" ? "mp4" : "jpg")}`;
      const { error } = await supabaseBrowser().storage.from("creas").upload(path, file, { contentType: file.type });
      if (error) toast.error(`${file.name} : ${error.message}`);
      else {
        const now = new Date().toISOString();
        await adsVeilleStore.insert({
          id, page_id: null, page_name: "Ajout manuel", texte: null, titre: file.name.replace(/\.[^.]+$/, ""), debut: null, fin: null, jours: null, active: null, plateformes: null, langues: null, portee: null, variantes: null,
          fichier: path, video_url: null, statut: "inspiration", app_slug: slug || null, notes: null, created_by: me.short, created_at: now, updated_at: now, media: kind, format_id: format && format !== "?" ? format : null, source: "manuel", langue: null, logo: null,
        });
      }
      setBusy((n) => n - 1);
    }
  }
  const recreate = (s: AdsVeille) => recreerMain(s, { slug, formats, who: me.short });
  const grabSound = (s: AdsVeille) => garderSon(s, slug);
  const remove = retirerPub;

  const statiques = formats.filter((f) => f.type === "statique");
  const videos = formats.filter((f) => f.type === "video");
  const fchip = (f: { id: string; nom: string }) => (
    <button key={f.id} type="button" className={chip(format === f.id)} onClick={() => setFormat(format === f.id ? "" : f.id)}>{f.nom} <span className="font-mono opacity-60">{count(f.id)}</span></button>
  );
  const filtres = [page, format, media, statut, langue, q.trim(), duree ? "d" : "", actives ? "a" : ""].filter(Boolean).length;
  const reset = () => { setPage(""); setFormat(""); setMedia(""); setStatut(""); setLangue(""); setQ(""); setDuree(0); setActives(false); };
  const idx = ouvert ? list.findIndex((x) => x.id === ouvert) : -1;

  return (
    <>
      <Concurrents slug={slug} active={page} onPick={(id) => setPage(page === id ? "" : id)} />

      <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher dans les textes, accroches, concurrents…" aria-label="Chercher" className={cn(field, "h-8 w-full pl-8 text-[13px]")} />
          </label>
          <select value={tri} onChange={(e) => setTri(e.target.value as typeof tri)} aria-label="Tri" className={cn(field, "h-8 text-[12.5px]")}>
            <option value="jours">Plus longue diffusion</option><option value="recent">Plus récentes</option><option value="portee">Plus d&apos;impressions</option><option value="ajout">Ajoutées récemment</option>
          </select>
          <input ref={input} type="file" multiple accept="image/*,video/*" className="sr-only" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          <button type="button" onClick={() => input.current?.click()} disabled={busy > 0} className={cn(btn, "h-8 px-2 text-[12px]")}><Upload className="size-3" aria-hidden /> {busy ? `Envoi… ${busy}` : "Ajouter"}</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-[62px] shrink-0 text-[11.5px] font-medium text-muted-foreground">Format</span>
          <button type="button" className={chip(!format)} onClick={() => setFormat("")}>Tous <span className="font-mono opacity-60">{base.length}</span></button>
          <span className="mx-1 h-4 w-px bg-line" />
          {statiques.map(fchip)}
          <span className="mx-1 h-4 w-px bg-line" />
          {videos.map(fchip)}
          {count("?") > 0 && fchip({ id: "?", nom: "Sans format" })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-[62px] shrink-0 text-[11.5px] font-medium text-muted-foreground">Filtres</span>
          {(["", "video", "image"] as const).map((m) => <button key={m || "tous"} type="button" className={chip(media === m)} onClick={() => setMedia(m)}>{m === "" ? "Tout" : m === "image" ? "Images" : "Vidéos"}</button>)}
          <span className="mx-1 h-4 w-px bg-line" />
          {([0, 7, 30, 90] as const).map((d) => <button key={d} type="button" className={chip(duree === d)} onClick={() => setDuree(d)} title={d ? `Diffusées depuis ${d} jours ou plus : elles marchent` : undefined}>{d ? `${d} j +` : "Toute durée"}</button>)}
          <button type="button" className={chip(actives)} onClick={() => setActives((v) => !v)}>Actives</button>
          <span className="mx-1 h-4 w-px bg-line" />
          <select value={statut} onChange={(e) => setStatut(e.target.value as AdsVeille["statut"] | "")} aria-label="Statut" className={cn(field, "h-7 text-[12px]")}>
            <option value="">Tous statuts</option>
            {(Object.keys(STATUTS) as AdsVeille["statut"][]).map((k) => <option key={k} value={k}>{STATUTS[k][0]} · {saved.filter((s) => s.statut === k).length}</option>)}
          </select>
          {langs.length > 0 && (
            <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-7 text-[12px]")}>
              <option value="">Toutes langues</option>
              {langs.map((l) => <option key={l} value={l}>{LANGUES[l] ?? l.toUpperCase()} · {saved.filter((s) => s.langue === l).length}</option>)}
            </select>
          )}
          <span className="ml-auto font-mono text-[12px] text-muted-foreground">{list.length} pub{list.length > 1 ? "s" : ""}</span>
          {filtres > 0 && <button type="button" onClick={reset} className="text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Effacer les filtres</button>}
        </div>
      </div>

      {!list.length && <p className="text-[13px] text-muted-foreground">{saved.length ? "Aucune pub avec ces filtres." : "Ajoute un concurrent : ses pubs arrivent ici."}</p>}
      <div className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {list.slice(0, nb).map((s) => {
          const file = s.fichier ? urls[s.fichier] : undefined;
          const own = s.source === "manuel" && s.media === "video";
          const video = s.video_url ?? (own ? file : undefined);
          const poster = own ? undefined : file;
          return (
            <article key={s.id} className="group flex flex-col overflow-hidden rounded-xl border border-line bg-card">
              <button type="button" onClick={() => setOuvert(s.id)} className="relative block text-left" aria-label="Ouvrir en grand">
                {video ? (
                  <video src={video} poster={poster} muted loop playsInline preload="none" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} className="aspect-[4/5] w-full bg-muted object-contain" />
                ) : file ? (
                  // eslint-disable-next-line @next/next/no-img-element -- visuel privé, URL signée
                  <img src={file} alt="" loading="lazy" className="aspect-[4/5] w-full bg-muted object-contain" />
                ) : (
                  <div className="grid aspect-[4/5] w-full place-items-center bg-muted text-faint">{s.media === "video" ? <Play className="size-5" /> : null}</div>
                )}
                <span className={cn("absolute top-1.5 left-1.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold", STATUTS[s.statut][1])}>{STATUTS[s.statut][0]}</span>
                {s.media === "video" && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-black/55 text-white"><Play className="size-2.5" aria-hidden /></span>}
              </button>
              <div className="flex flex-col gap-1 p-2.5">
                <div className="flex items-center gap-1.5">
                  {s.jours != null && <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold", s.active ? "bg-good-soft text-good" : "bg-muted text-muted-foreground")}>{s.jours} j</span>}
                  {s.portee ? <span className="font-mono text-[11px] text-muted-foreground">{int(s.portee)} vus</span> : null}
                  {s.langue && <span className="font-mono text-[10.5px] text-faint uppercase">{s.langue}</span>}
                </div>
                <button type="button" onClick={() => s.page_id && setPage(page === s.page_id ? "" : s.page_id)} className="flex min-w-0 items-center gap-1.5 text-left text-[12.5px] font-semibold">
                  {s.page_id && <Logo page_id={s.page_id} logo={s.logo} size={16} />}<span className="truncate">{s.page_name}</span>
                </button>
                {(s.titre || s.texte) && <p className="line-clamp-2 text-[12px] text-muted-foreground">{s.titre || s.texte}</p>}
                <div className="flex gap-1 pt-0.5">
                  <button type="button" onClick={() => { setOuvert(s.id); setAgir("fidele"); }} className={cn(btnMain, "h-7 flex-1 px-1.5 text-[11.5px]")} title="Même squelette, nos textes et nos images"><Repeat className="size-3" aria-hidden /> Recréer</button>
                  <button type="button" onClick={() => setOuvert(s.id)} className={cn(btn, "h-7 px-1.5 text-[11.5px]")} aria-label="Plus d'actions">…</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {list.length > nb && <button type="button" onClick={() => setNb((n) => n + 60)} className={cn(btn, "mx-auto")}>Voir plus · {list.length - nb} restantes</button>}
      {idx >= 0 && (
        <Visionneuse key={list[idx].id}
          ad={list[idx]} slug={slug} formats={formats} url={list[idx].fichier ? urls[list[idx].fichier!] : undefined}
          agir={agir} setAgir={setAgir}
          precedente={idx > 0 ? () => { setOuvert(list[idx - 1].id); setAgir(null); } : undefined}
          suivante={idx < list.length - 1 ? () => { setOuvert(list[idx + 1].id); setAgir(null); } : undefined}
          onClose={() => { setOuvert(null); setAgir(null); }}
          onSet={(patch) => set(list[idx], patch)} onSound={() => void grabSound(list[idx])} onManual={() => void recreate(list[idx])} onRemove={() => { const a = list[idx]; setOuvert(null); void remove(a); }}
        />
      )}
    </>
  );
}

export type Agir = "fidele" | "exemple" | null;

/** Une pub en grand : vidéo, tous ses textes, et ce qu'on peut en faire. ← → pour passer à la voisine, Échap pour fermer. */
export function Visionneuse({ ad, slug, formats, url, agir, setAgir, precedente, suivante, onClose, onSet, onSound, onManual, onRemove }: {
  ad: AdsVeille; slug: string; formats: AdsFormat[]; url?: string; agir: Agir; setAgir: (a: Agir) => void; precedente?: () => void; suivante?: () => void; onClose: () => void;
  onSet: (patch: Partial<AdsVeille>) => void; onSound: () => void; onManual: () => void; onRemove: () => void;
}) {
  const own = ad.source === "manuel" && ad.media === "video";
  const video = ad.video_url ?? (own ? url : undefined);
  const [casse, setCasse] = useState(false);
  const [notes, setNotes] = useState(ad.notes ?? "");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") precedente?.();
      if (e.key === "ArrowRight") suivante?.();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, precedente, suivante]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-6" onClick={onClose} role="dialog" aria-modal aria-label="Pub en grand">
      <div className="grid max-h-full w-full max-w-[1000px] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-2xl border border-line bg-background shadow-2xl sm:grid-cols-[minmax(0,1fr)_380px] sm:grid-rows-1" onClick={(e) => e.stopPropagation()}>
        <div className="relative flex min-h-0 items-center justify-center bg-black">
          {video && !casse ? (
            <video key={ad.id} src={video} poster={own ? undefined : url} controls autoPlay playsInline onError={() => setCasse(true)} className="max-h-[45vh] w-full object-contain sm:max-h-[86vh]" />
          ) : url ? (
            // eslint-disable-next-line @next/next/no-img-element -- visuel privé, URL signée
            <img src={url} alt="" className="max-h-[45vh] w-full object-contain sm:max-h-[86vh]" />
          ) : <div className="aspect-[4/5] w-full" />}
          {casse && <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-3 py-2 text-[12px] text-white">Le lien vidéo de Meta a expiré. Clique sur ↻ à côté du concurrent pour mettre ses pubs à jour.</p>}
          {precedente && <button type="button" onClick={precedente} aria-label="Pub précédente" className="absolute top-1/2 left-2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70"><ChevronLeft className="size-5" /></button>}
          {suivante && <button type="button" onClick={suivante} aria-label="Pub suivante" className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70"><ChevronRight className="size-5" /></button>}
        </div>
        <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto p-4">
          <div className="flex items-center gap-2">
            {ad.page_id && <Logo page_id={ad.page_id} logo={ad.logo} size={28} />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold">{ad.page_name}</p>
              <p className="font-mono text-[11.5px] text-muted-foreground">{[ad.jours != null ? `${ad.jours} j${ad.active ? " · active" : ""}` : null, ad.portee ? `${int(ad.portee)} vus` : null, ad.langue?.toUpperCase(), ad.debut ? `depuis le ${new Date(ad.debut).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : null].filter(Boolean).join(" · ")}</p>
            </div>
            {isMeta(ad.id) && <a href={`https://www.facebook.com/ads/library/?id=${ad.id}`} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground" aria-label="Voir chez Meta"><ExternalLink className="size-4" /></a>}
            <button type="button" onClick={onClose} aria-label="Fermer" className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
          </div>
          {ad.titre && <p className="text-[13.5px] font-semibold">{ad.titre}</p>}
          {ad.texte && <p className="max-h-40 overflow-y-auto text-[13px] whitespace-pre-line text-muted-foreground">{ad.texte}</p>}

          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => setAgir(agir === "fidele" ? null : "fidele")} className={cn(agir === "fidele" ? btnMain : btn, "h-9 px-2 text-[12.5px]")} title="Même plans, durées, musique et timings ; nos textes et nos images"><Repeat className="size-3.5" aria-hidden /> Recréer fidèlement</button>
            <button type="button" onClick={() => setAgir(agir === "exemple" ? null : "exemple")} className={cn(agir === "exemple" ? btnMain : btn, "h-9 px-2 text-[12.5px]")} title="S'en inspirer : même style et rythme, contenu neuf"><Sparkles className="size-3.5" aria-hidden /> Nouvelle, avec en exemple</button>
          </div>
          {agir && <Recreer key={`${ad.id}-${agir}`} ad={ad} slug={slug} mode={agir} onDone={() => { setAgir(null); onSet({ statut: "recree" }); }} onManual={onManual} />}

          <div className="flex flex-wrap gap-1">
            {(Object.keys(STATUTS) as AdsVeille["statut"][]).map((k) => <button key={k} type="button" className={chip(ad.statut === k)} onClick={() => onSet({ statut: k })}>{STATUTS[k][0]}</button>)}
          </div>
          <FormatSelect value={ad.format_id} formats={formats} media={ad.media} onChange={(v) => onSet({ format_id: v })} className="h-8 w-full" />
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (ad.notes ?? "") && onSet({ notes: notes || null })} rows={2} placeholder="Notes : ce qui marche dans cette pub (hook, rythme, musique…)" aria-label="Notes" className={cn(field, "h-auto py-1.5 text-[12.5px]")} />
          <div className="mt-auto flex gap-1.5 pt-1">
            {ad.media === "video" && ad.video_url && <button type="button" onClick={onSound} className={cn(btn, "h-8 px-2 text-[12px]")}><Music className="size-3.5" aria-hidden /> Garder le son</button>}
            <button type="button" onClick={() => { void confirmer("Retirer cette pub de la bibliothèque ?").then((ok) => { if (ok) onRemove(); }); }} className={cn(btn, "ml-auto h-8 px-2 text-[12px] hover:text-bad")}><Trash2 className="size-3.5" aria-hidden /> Retirer</button>
          </div>
          <p className="text-[11px] text-faint">← → pour passer d&apos;une pub à l&apos;autre · Échap pour fermer</p>
        </div>
      </div>
    </div>
  );
}

type Cand = { page_id: string; nom: string; pubs: number; actives: number; logo: string; likes: number | null; categorie: string | null; exemple: string | null };

/** Les concurrents suivis pour l'app. On en ajoute un par son nom : on choisit sa page, ses pubs sont importées. */
/** Recréer une pub de la veille pour l'app choisie : l'IA reprend sa mécanique et génère les créas dans le Générateur. */
function Recreer({ ad, slug, mode, onDone, onManual }: { ad: AdsVeille; slug: string; mode: "fidele" | "exemple"; onDone: () => void; onManual: () => void }) {
  const apps = useRows(appsStore).filter((a) => a.active).sort((a, b) => a.sort_order - b.sort_order);
  const [app, setApp] = useState(slug || apps[0]?.slug || "");
  const [consigne, setConsigne] = useState("");
  const [langue, setLangue] = useState("fr");
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!app) return;
    setBusy(true);
    const r = (await fetch("/api/pubs/gen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: mode === "fidele" ? "recreer_fidele" : "recreer", veille: ad.id, app, langue, texte: consigne }) }).then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as { error?: string; reponse?: string; creas?: unknown[]; rendu?: string | null };
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    toast.success(`${r.reponse ?? "C'est parti."} · dans le Générateur, rendue en priorité`);
    if (r.rendu) toast.error(`Rendu pas lancé : ${r.rendu}`);
    void genCreasStore.load(); void adsVeilleStore.load();
    onDone();
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-background/60 p-2">
      <select value={app} onChange={(e) => setApp(e.target.value)} aria-label="App" className={cn(field, "h-7 text-[12px]")}>
        {apps.map((a) => <option key={a.slug} value={a.slug}>Pour {a.name}</option>)}
      </select>
      <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-7 text-[12px]")}>
        {["fr", "en", "es", "de", "it", "pt", "nl"].map((l) => <option key={l} value={l}>En {(LANGUES[l] ?? l).toLowerCase()}</option>)}
      </select>
      <textarea value={consigne} onChange={(e) => setConsigne(e.target.value)} rows={3} placeholder="Changements (facultatif) : accroche, plans, démo IRL après l'accroche, juste du screen recording, musique, durées…" aria-label="Changements" className={cn(field, "h-auto py-1 text-[12px]")} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void go(); }} />
      <div className="flex gap-1">
        <button type="button" disabled={busy || !app} onClick={() => void go()} className={cn(btnMain, "h-7 flex-1 px-2 text-[12px]")}>{busy ? "L'IA prépare…" : "Générer"}</button>
        <button type="button" onClick={onManual} className={cn(btn, "h-7 px-2 text-[12px]")} title="Juste l'ajouter dans Créas, à faire à la main">À la main</button>
      </div>
    </div>
  );
}

/** Les pages concurrentes suivies pour l'app : ajoutées à la main ou trouvées dans les fiches concurrents. */
function useConcurrents(slug: string) {
  const mine = useRows(adsConcurrentsStore).filter((c) => c.app_slug === slug);
  const fromComp = useRows(competitorsStore)
    .filter((c) => c.app_slug === slug)
    .map((c) => (c as unknown as { ads?: AdsInfo | null; name: string }))
    .filter((c) => c.ads?.page)
    .map((c) => ({ id: `c-${c.ads!.page!.id}`, page_id: c.ads!.page!.id, nom: c.name.split(/\s[-–:|]\s|:\s/)[0], logo: null as string | null, manuel: false }));
  return [...mine.map((c) => ({ id: c.id, page_id: c.page_id, nom: c.nom, logo: c.logo, manuel: true })), ...fromComp].filter((c, i, all) => all.findIndex((x) => x.page_id === c.page_id) === i);
}

function Concurrents({ slug, active, onPick }: { slug: string; active: string; onPick: (page_id: string) => void }) {
  const me = useMe();
  const mine = useRows(adsConcurrentsStore).filter((c) => c.app_slug === slug);
  const fromComp = useRows(competitorsStore)
    .filter((c) => c.app_slug === slug)
    .map((c) => (c as unknown as { ads?: AdsInfo | null; name: string }))
    .filter((c) => c.ads?.page)
    .map((c) => ({ id: `c-${c.ads!.page!.id}`, page_id: c.ads!.page!.id, nom: c.name.split(/\s[-–:|]\s|:\s/)[0], logo: null as string | null, manuel: false }));
  const list = [...mine.map((c) => ({ id: c.id, page_id: c.page_id, nom: c.nom, logo: c.logo, manuel: true })), ...fromComp].filter((c, i, all) => all.findIndex((x) => x.page_id === c.page_id) === i);
  const saved = useRows(adsVeilleStore);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);

  async function find(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    // Un lien de la bibliothèque publicitaire (view_all_page_id=…), ou l'identifiant de la page : on l'ajoute directement.
    const id = /view_all_page_id=(\d+)/.exec(name)?.[1] ?? /facebook\.com\/(?:profile\.php\?id=)?(\d{6,})/.exec(name)?.[1] ?? (/^\d{6,}$/.test(name.trim()) ? name.trim() : null);
    if (id) return void add({ page_id: id, nom: `Page ${id}`, pubs: 0, actives: 0, logo: "", likes: null, categorie: null, exemple: null });
    setBusy(true);
    setCands(null);
    const res = (await post({ action: "pages", terms: name })) as { pages?: Cand[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setCands(res.pages ?? []);
  }
  async function importer(c: { page_id: string; nom: string; logo?: string | null }, rowId?: string) {
    setImporting(c.page_id);
    const t = toast.loading(`Import des pubs de ${c.nom}…`);
    const res = (await post({ action: "importer", page_id: c.page_id, page_name: c.nom, logo: c.logo, app: slug || null })) as { ajoutees?: number; maj?: number; page_name?: string | null; error?: string };
    setImporting(null);
    toast.dismiss(t);
    if (res.error) return void toast.error(res.error);
    // Ajouté par son lien : on prend le vrai nom de la page dans ses pubs.
    if (rowId && res.page_name && c.nom.startsWith("Page ")) void adsConcurrentsStore.update(rowId, { nom: res.page_name.split(/\s[-–:|]\s|:\s/)[0] });
    void adsVeilleStore.load();
    const n = res.ajoutees ?? 0;
    toast(`${c.nom} : ${n} nouvelle${n > 1 ? "s" : ""} pub${n > 1 ? "s" : ""}`);
  }
  async function detect(c: { page_id: string; nom: string }) {
    if (!slug) return void toast.error("Choisis d'abord une app.");
    setImporting(c.page_id);
    const t = toast.loading(`Analyse des formats de ${c.nom}…`);
    const res = (await post({ action: "formats", page_id: c.page_id, app: slug })) as { nouveaux?: string[]; existants?: string[]; analysees?: number; error?: string };
    setImporting(null);
    toast.dismiss(t);
    if (res.error) return void toast.error(res.error);
    void adsFormatsStore.load(); void adsVeilleStore.load();
    toast.success(res.nouveaux?.length ? `${res.nouveaux.length} nouveau${res.nouveaux.length > 1 ? "x" : ""} format${res.nouveaux.length > 1 ? "s" : ""} dans le Générateur : ${res.nouveaux.join(", ")}` : `${res.analysees ?? 0} pubs analysées, aucun format nouveau`);
  }
  function add(c: Cand) {
    const rowId = newId();
    const neuf = !list.some((x) => x.page_id === c.page_id);
    if (neuf) void adsConcurrentsStore.insert({ id: rowId, app_slug: slug, nom: c.nom, page_id: c.page_id, logo: c.logo, likes: c.likes, created_by: me.short, created_at: new Date().toISOString() });
    setAdding(false); setName(""); setCands(null);
    onPick(c.page_id);
    void importer(c, neuf ? rowId : undefined);
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {list.map((c) => {
          const n = saved.filter((s) => s.page_id === c.page_id && (!s.app_slug || s.app_slug === slug)).length;
          return (
            <span key={c.id} className={cn(chip(active === c.page_id), "group inline-flex h-8 items-center gap-1.5 pr-1 pl-1")}>
              <button type="button" onClick={() => onPick(c.page_id)} className="inline-flex items-center gap-1.5"><Logo page_id={c.page_id} logo={c.logo} size={20} />{c.nom} <span className="font-mono opacity-60">{n}</span></button>
              <button type="button" aria-label={`Mettre à jour les pubs de ${c.nom}`} title="Mettre à jour ses pubs" disabled={importing === c.page_id} onClick={() => void importer(c)} className="opacity-50 hover:opacity-100"><RefreshCw className={cn("size-3", importing === c.page_id && "animate-spin")} /></button>
              <button type="button" aria-label={`Détecter les formats de ${c.nom}`} title="Détecter ses formats et les ajouter au Générateur" disabled={importing === c.page_id} onClick={() => void detect(c)} className="opacity-50 hover:opacity-100"><Sparkles className="size-3" /></button>
              {c.manuel && <button type="button" aria-label={`Retirer ${c.nom}`} onClick={() => void adsConcurrentsStore.remove(c.id)} className="opacity-0 transition-opacity duration-100 group-hover:opacity-60 hover:opacity-100"><X className="size-3" /></button>}
            </span>
          );
        })}
        <button type="button" onClick={() => setAdding((v) => !v)} className={cn(chip(adding), "inline-flex h-8 items-center gap-1")}><Plus className="size-3" aria-hidden /> Concurrent</button>
      </div>
      {adding && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
          <form onSubmit={find} className="flex gap-2">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du concurrent, ou lien de sa page dans la bibliothèque pub" aria-label="Nom ou lien du concurrent" className={cn(field, "h-9 flex-1")} />
            <button type="submit" disabled={busy || !name.trim()} className={btnMain}>{busy ? "…" : "Trouver"}</button>
          </form>
          {busy && <p className="text-[12.5px] text-muted-foreground">Recherche des pages… (environ 1 min)</p>}
          {cands && !cands.length && <p className="text-[12.5px] text-muted-foreground">Aucune page à ce nom avec des pubs.</p>}
          {cands && cands.length > 0 && (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {cands.map((c) => (
                <div key={c.page_id} className="flex items-center gap-2.5 rounded-lg border border-line p-2">
                  <Logo page_id={c.page_id} logo={c.logo} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{c.nom}</p>
                    <p className="truncate text-[11.5px] text-muted-foreground">{[c.categorie, c.likes ? `${int(c.likes)} fans` : null, `${c.pubs} pubs`].filter(Boolean).join(" · ")}</p>
                    {c.exemple && <p className="truncate text-[11.5px] text-faint">{c.exemple}</p>}
                  </div>
                  <a href={`https://www.facebook.com/${c.page_id}`} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground" aria-label="Voir la page"><ExternalLink className="size-3.5" /></a>
                  <button type="button" onClick={() => add(c)} className={cn(btnMain, "h-7 px-2.5 text-[12px]")}>Choisir</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ recherche libre
function Recherche({ slug, saved }: { slug: string; saved: AdsVeille[] }) {
  const [q, setQ] = useState("");
  const [pays, setPays] = useState("ALL");
  const [actives, setActives] = useState(true);
  const [tri, setTri] = useState<Tri>("jours");
  const [page, setPage] = useState<string>("");
  const [ads, setAds] = useState<LibAd[] | null>(null);
  const [vis, setVis] = useState<Record<string, Vis> | null>(null);
  const [visBusy, setVisBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [scope, setScope] = useState<{ page_id: string; name: string } | null>(null);
  const [format, setFormat] = useState<"" | "image" | "video">("");
  const [longues, setLongues] = useState(false);
  const [langue, setLangue] = useState("");
  const savedIds = new Set(saved.map((s) => s.id));
  const concurrents = useConcurrents(slug);
  const [tous, setTous] = useState(false);
  const [nb, setNb] = useState(120);

  /** Toutes les pubs de tous les concurrents suivis, d'un coup (Meta d'abord, puis les visuels par Apify). */
  async function runAll() {
    if (!concurrents.length) return void toast.error("Aucun concurrent suivi pour cette app.");
    setFormat(""); setLangue(""); setPage(""); setScope(null); setTous(true); setNb(120);
    setBusy(true); setAds([]); setVis(null);
    const groupes = await Promise.all(concurrents.map((c) => post({ action: "biblio", terms: "", page_id: c.page_id, pays, actives }) as Promise<{ ads?: LibAd[] }>));
    const all = groupes.flatMap((g) => g.ads ?? []);
    setAds(all);
    setBusy(false);
    setVisBusy(true);
    const vs = await Promise.all(concurrents.map((c) => post({ action: "visuels", terms: "", page_id: c.page_id, pays, actives }) as Promise<{ pret?: boolean; visuels?: Record<string, Vis>; ads?: LibAd[] }>));
    setVisBusy(false);
    if (!vs.some((v) => v.pret)) return;
    setVis(Object.assign({}, ...vs.map((v) => v.visuels ?? {})));
    setAds((cur) => {
      const list = [...(cur ?? [])];
      const known = new Set(list.flatMap((a) => a.ids));
      for (const a of vs.flatMap((v) => v.ads ?? [])) { if (known.has(a.id) || (actives && !a.active)) continue; known.add(a.id); list.push(a); }
      return list;
    });
  }

  async function run(extra: { page_id?: string; name?: string } = {}) {
    if (!extra.page_id && !q.trim()) return;
    setTous(false); setNb(120);
    setFormat("");
    setLangue("");
    setBusy(true);
    setPage("");
    setScope(extra.page_id ? { page_id: extra.page_id, name: extra.name ?? "" } : null);
    const res = (await post({ action: "biblio", terms: q, page_id: extra.page_id, pays, actives })) as { ads?: LibAd[]; error?: string };
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    setAds(res.ads ?? []);
    // Les visuels arrivent après, par Apify (plus lent).
    setVis(null);
    setVisBusy(true);
    const v = (await post({ action: "visuels", terms: q, page_id: extra.page_id, pays, actives })) as { pret?: boolean; visuels?: Record<string, Vis>; ads?: LibAd[]; error?: string };
    setVisBusy(false);
    if (v.error) return void toast.error(v.error);
    if (!v.pret) return;
    setVis(v.visuels ?? {});
    // Apify voit aussi les pubs hors d'Europe : on ajoute celles que Meta n'a pas données.
    setAds((cur) => {
      const list = [...(cur ?? [])];
      const known = new Set(list.flatMap((a) => a.ids));
      const byKey = new Map(list.map((a) => [`${a.page_id}|${norm(a.texte).slice(0, 160)}`, a]));
      for (const a of v.ads ?? []) {
        if (known.has(a.id)) continue;
        if (actives && !a.active) continue;
        const g = byKey.get(`${a.page_id}|${norm(a.texte).slice(0, 160)}`);
        if (g) { g.ids.push(a.id); continue; }
        list.push(a);
        byKey.set(`${a.page_id}|${norm(a.texte).slice(0, 160)}`, a);
      }
      return list;
    });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void run();
  }

  const pages = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number; logo?: string | null }>();
    (ads ?? []).forEach((a) => { const p = m.get(a.page_id) ?? { id: a.page_id, name: a.page_name, n: 0, logo: a.logo }; p.n++; p.logo ||= a.logo; m.set(a.page_id, p); });
    const hit = (name: string) => norm(name).includes(norm(q)) ? 1 : 0;
    return [...m.values()].sort((a, b) => hit(b.name) - hit(a.name) || b.n - a.n).slice(0, 14);
  }, [ads, q]);
  const langues = useMemo(() => {
    const m = new Map<string, number>();
    (ads ?? []).forEach((a) => { const l = langOf(a); if (l) m.set(l, (m.get(l) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [ads]);
  const shown = useMemo(() => {
    const fmt = (a: LibAd) => { const m = vis ? a.ids.map((id) => vis[id]).find(Boolean) : null; return m?.video ? "video" : m?.image ? "image" : ""; };
    const list = (ads ?? []).filter((a) => (!page || a.page_id === page) && (!format || fmt(a) === format) && (!longues || a.jours >= 30) && (!langue || langOf(a) === langue));
    const k: Record<Tri, (a: LibAd) => number> = { jours: (a) => a.jours, recent: (a) => new Date(a.debut).getTime(), variantes: (a) => a.variantes, portee: (a) => a.portee ?? 0 };
    // Les pubs de l'annonceur cherché passent devant.
    const hit = (a: LibAd) => (!tous && q.trim() && norm(a.page_name).includes(norm(q)) ? 1 : 0);
    const seen = (a: LibAd) => (vis && a.ids.some((id) => vis[id]) ? 1 : 0);
    return [...list].sort((a, b) => hit(b) - hit(a) || seen(b) - seen(a) || k[tri](b) - k[tri](a));
  }, [ads, page, tri, q, vis, format, longues, langue, tous]);

  const visible = shown.slice(0, nb);

  const visOf = (a: LibAd) => (vis ? a.ids.map((id) => vis[id]).find(Boolean) ?? null : null);

  async function keep(a: LibAd, statut: AdsVeille["statut"]) {
    setSaving(a.id);
    const m = visOf(a);
    const res = (await post({ action: "garder", ad: a, statut, app: slug || null, image: m?.image, video: m?.video })) as { error?: string };
    setSaving(null);
    if (res.error) return void toast.error(res.error);
    void adsVeilleStore.load();
    toast(STATUTS[statut][0]);
  }

  return (
    <>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Annonceur ou mots-clés" aria-label="Recherche" className={cn(field, "h-9 w-full pl-8")} />
        </label>
        <select value={pays} onChange={(e) => setPays(e.target.value)} aria-label="Pays" className={cn(field, "h-9")}>
          {Object.entries(PAYS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" className={chip(actives)} onClick={() => setActives((v) => !v)}>Actives</button>
        <button type="submit" disabled={busy || !q.trim()} className={btnMain}>{busy && !tous ? "Recherche…" : "Chercher"}</button>
        <button type="button" disabled={busy} onClick={() => void runAll()} className={btn}>{busy && tous ? "Chargement…" : `Tous mes concurrents (${concurrents.length})`}</button>
      </form>

      {ads && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={tri} onChange={(e) => setTri(e.target.value as Tri)} aria-label="Tri" className={cn(field, "h-8 text-[12.5px]")}>
            {Object.entries(TRI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {vis && (["", "image", "video"] as const).map((f) => <button key={f || "tous"} type="button" className={chip(format === f)} onClick={() => setFormat(f)}>{f === "" ? "Tous formats" : f === "image" ? "Images" : "Vidéos"}</button>)}
          {langues.length > 0 && (
            <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-8 text-[12.5px]")}>
              <option value="">Toutes langues</option>
              {langues.map(([l, n]) => <option key={l} value={l}>{LANGUES[l] ?? l.toUpperCase()} · {n}</option>)}
            </select>
          )}
          <button type="button" className={chip(longues)} onClick={() => setLongues((v) => !v)}>30 j et +</button>
          <span className="font-mono text-[12px] text-muted-foreground">{shown.length}</span>
          {scope ? (
            <button type="button" className={cn(chip(true), "inline-flex items-center gap-1.5")} onClick={() => { setScope(null); void run(); }}><Logo page_id={scope.page_id} size={16} />{scope.name} ×</button>
          ) : (
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {pages.length > 1 && <button type="button" className={chip(!page)} onClick={() => setPage("")}>Tous</button>}
              {pages.length > 1 && pages.map((p) => <button key={p.id} type="button" className={cn(chip(page === p.id), "inline-flex items-center gap-1.5")} onClick={() => setPage(page === p.id ? "" : p.id)}><Logo page_id={p.id} logo={p.logo} size={16} />{p.name} <span className="font-mono opacity-70">{p.n}</span></button>)}
            </div>
          )}
        </div>
      )}
      {ads && !shown.length && <p className="text-[13px] text-muted-foreground">{visBusy ? "Recherche dans tous les pays…" : "Aucune pub."}</p>}

      <div className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {visible.map((a) => {
          const done = savedIds.has(a.id);
          const m = visOf(a);
          const l = langOf(a);
          return (
            <article key={a.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-card">
              {(m || visBusy) && <Media m={m} loading={visBusy} />}
              <div className="flex flex-1 flex-col gap-1 p-2.5">
                <div className="flex items-center gap-1.5">
                  <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold", a.active ? "bg-good-soft text-good" : "bg-muted text-muted-foreground")}>{a.jours} j</span>
                  {a.variantes > 1 && <span className="font-mono text-[11px] text-muted-foreground">×{a.variantes}</span>}
                  {a.portee ? <span className="font-mono text-[11px] text-muted-foreground">{int(a.portee)} vus</span> : null}
                  {l && <span className="font-mono text-[10.5px] text-faint uppercase">{l}</span>}
                  <a href={`https://www.facebook.com/ads/library/?id=${a.id}`} target="_blank" rel="noreferrer" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Voir chez Meta"><ExternalLink className="size-3.5" /></a>
                </div>
                <button type="button" onClick={() => void run({ page_id: a.page_id, name: a.page_name })} className="flex min-w-0 items-center gap-1.5 text-left text-[12.5px] font-semibold hover:underline"><Logo page_id={a.page_id} logo={a.logo} size={16} /><span className="truncate">{a.page_name}</span></button>
                {a.titre && <p className="line-clamp-1 text-[12px] font-medium">{a.titre}</p>}
                <p className="line-clamp-2 text-[12px] whitespace-pre-line text-muted-foreground">{a.texte}</p>
                <div className="mt-auto flex gap-1.5 pt-1.5">
                  {done ? (
                    <span className="text-[12px] text-muted-foreground">Gardée</span>
                  ) : (
                    <>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "a_recreer")} className={cn(btn, "h-7 flex-1 px-1.5 text-[11.5px]")}><Repeat className="size-3" aria-hidden /> À recréer</button>
                      <button type="button" disabled={saving === a.id} onClick={() => void keep(a, "inspiration")} className={cn(btn, "h-7 flex-1 px-1.5 text-[11.5px]")} aria-label="Inspiration"><Bookmark className="size-3" aria-hidden /> Idée</button>
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {shown.length > nb && <button type="button" onClick={() => setNb((n) => n + 120)} className={cn(btn, "mx-auto")}>Voir plus · {shown.length - nb} restantes</button>}
    </>
  );
}

function Media({ m, loading }: { m: Vis | null; loading: boolean }) {
  if (m?.video) return <video src={m.video} poster={m.image ?? undefined} controls preload="none" className="aspect-[4/5] w-full bg-muted object-contain" />;
  // eslint-disable-next-line @next/next/no-img-element -- visuel Meta externe
  if (m?.image) return <img src={m.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/5] w-full bg-muted object-contain" />;
  return <div className={cn("aspect-[4/5] w-full bg-muted", loading && "animate-pulse")} />;
}

