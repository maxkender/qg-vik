"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUp, Check, Copy, ExternalLink, Plus, RefreshCw, Rocket, Sparkles, Undo2, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { SendToPlay } from "@/components/dev/play-send";
import { pointState, stateLabel, stateTone } from "@/components/dev/dev-view";
import { btn, btnMain, field, post, since } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { appTodosStore, devChangesStore, devChecksStore, devItemsStore, devProjectsStore, devRejectionsStore, devReleasesStore, topicsStore } from "@/lib/data";
import type { DevAppSettings, DevChange, DevRelease } from "@/lib/dev/types";
import { cmpVersion, nextVersion, VERSION_RE } from "@/lib/dev/versions";
import { shortDate } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

type Source = DevChange["source"];
type Candidate = { source: Source; source_id: string; titre: string; detail: string | null; nombre: number; exemples: string[]; tag?: string; row?: DevChange };
const SOURCE: Record<Source, [string, string]> = {
  rejet: ["Rejet Apple", "bg-bad-soft text-bad"],
  checklist: ["Validation Apple", "bg-warn-soft text-warn"],
  mail: ["Clients", "bg-muted"],
  avis: ["Avis", "bg-muted"],
  manuel: ["", ""],
};
const ORDER: Source[] = ["rejet", "checklist", "mail", "avis", "manuel"];

type Build = { id: string; version: string | null; numero: string; envoye_le: string; etat: string; expire: boolean };
type BuildState = { builds: Build[]; versions: { id: string; version: string; etat: string }[] };

/** Les builds TestFlight et les versions App Store, chargés une fois pour l'onglet. */
function useBuilds(slug: string) {
  const [state, setState] = useState<BuildState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const apply = (res: BuildState & { error?: string }) => {
    setLoading(false);
    if (res.error) return void setError(res.error);
    setError(null);
    setState(res);
  };
  useEffect(() => {
    let alive = true;
    void post<BuildState>({ action: "builds", app: slug }).then((res) => alive && apply(res));
    return () => {
      alive = false;
    };
  }, [slug]);
  const reload = async () => {
    setLoading(true);
    apply(await post<BuildState>({ action: "builds", app: slug }));
  };
  return { state, error, loading, reload };
}

/** Propositions : rejets Apple, points de validation qui manquent, retours clients — tant qu'ils ne sont dans aucune version. */
function useProposals(slug: string, settings: DevAppSettings | undefined, rows: DevChange[]) {
  const todos = useRows(appTodosStore).filter((t) => t.app_slug === slug && t.type === "dev" && (t.statut === "a_faire" || t.statut === "en_cours"));
  const topics = useRows(topicsStore).filter((t) => t.app_slug === slug);
  const rejections = useRows(devRejectionsStore).filter((r) => r.app_slug === slug && r.statut === "a_traiter" && r.categorie !== "bizarre");
  const items = useRows(devItemsStore).filter((i) => i.etape === "avant");
  const checks = useRows(devChecksStore).filter((c) => c.app_slug === slug);
  return useMemo(() => {
    const out: Candidate[] = [];
    for (const r of rejections) out.push({ source: "rejet", source_id: r.id, titre: r.resume ?? r.objet ?? "Rejet Apple", detail: [r.guideline && `Règle ${r.guideline}`, r.correction].filter(Boolean).join(" · ") || null, nombre: 1, exemples: [] });
    // Points de validation Apple vérifiés par l'analyse (App Store Connect, site) et trouvés manquants.
    for (const i of items) {
      if (pointState(i, checks.find((c) => c.item_id === i.id), settings) !== "ko") continue;
      out.push({ source: "checklist", source_id: i.id, titre: i.titre, detail: (i.auto_key && settings?.scan?.checks?.[i.auto_key]?.detail) || i.aide, nombre: 1, exemples: [] });
    }
    // Ce que l'agent a trouvé en lisant le code et les retours clients (mails et avis).
    for (const t of todos) {
      const standard = t.origine !== "retours";
      const linked = (t.sujets ?? []).map((id) => topics.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
      out.push({ source: "mail", source_id: t.id, titre: t.titre, detail: t.raison, nombre: t.nombre, exemples: linked.flatMap((x) => x.exemples.map((e) => e.citation)).slice(0, 3), tag: standard ? "Manque dans l'app" : "Retours clients" });
    }
    for (const c of out) c.row = rows.find((r) => r.source === c.source && r.source_id === c.source_id);
    return out.filter((c) => !c.row || (c.row.statut === "a_faire" && !c.row.version)).sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source));
  }, [rows, todos, topics, rejections, items, checks, settings]);
}

type VersionRow = { version: string; release?: DevRelease; etat?: string; date?: string };
function status(v: VersionRow): [string, string] {
  if (v.etat) return [stateLabel(v.etat) ?? v.etat, stateTone(v.etat)];
  if (v.release?.statut === "envoye") return ["Envoyée", "bg-good-soft text-good"];
  if (v.release?.statut === "erreur") return ["Envoi bloqué", "bg-bad-soft text-bad"];
  return ["En préparation", "bg-now-soft text-now"];
}

export function Versions({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const me = useMe();
  const slug = app.slug;
  const router = useRouter();
  const params = useSearchParams();
  const rows = useRows(devChangesStore).filter((c) => c.app_slug === slug);
  const releases = useRows(devReleasesStore).filter((r) => r.app_slug === slug);
  const builds = useBuilds(slug);
  const proposals = useProposals(slug, settings, rows);

  // Les versions : celles du QG, puis celles connues d'Apple (en ligne, en review…).
  const versions = useMemo(() => {
    const map = new Map<string, VersionRow>();
    for (const v of settings?.scan?.asc?.versions ?? []) map.set(v.version, { version: v.version, etat: v.etat, date: v.date });
    for (const v of builds.state?.versions ?? []) map.set(v.version, { ...map.get(v.version), version: v.version, etat: v.etat });
    for (const r of releases) map.set(r.version, { ...map.get(r.version), version: r.version, release: r });
    return [...map.values()].sort((a, b) => cmpVersion(b.version, a.version)).slice(0, 8);
  }, [settings?.scan?.asc?.versions, builds.state?.versions, releases]);
  const suggested = useMemo(() => {
    const known = versions.map((v) => v.version);
    // Un build plus récent que tout ce qui est chez Apple : c'est la version en cours.
    const top = (builds.state?.builds ?? []).map((b) => b.version).filter((v): v is string => Boolean(v)).sort(cmpVersion).at(-1);
    return top && !known.includes(top) && known.every((k) => cmpVersion(top, k) > 0) ? top : nextVersion(known);
  }, [versions, builds.state?.builds]);

  const asked = params.get("v");
  const open = versions.find((v) => v.release && v.release.statut !== "envoye" && (!v.etat || v.etat === "PREPARE_FOR_SUBMISSION"));
  const selected = versions.find((v) => v.version === asked) ?? open;
  const select = (v: string) => router.replace(`/developpement/${slug}?onglet=version&v=${encodeURIComponent(v)}`, { scroll: false });

  const [creating, setCreating] = useState<string | null>(null);
  async function create(v: string) {
    if (!VERSION_RE.test(v)) return void toast.error("Numéro de version invalide (ex. 2.7).");
    if (!releases.some((r) => r.version === v)) await devReleasesStore.insert({ id: newId(), app_slug: slug, version: v, build_id: null, build_number: null, notes: {}, changes: [], statut: "brouillon", erreur: null, envoye_le: null, envoye_par: null, created_at: new Date().toISOString() });
    setCreating(null);
    select(v);
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <nav className="flex items-stretch gap-2 overflow-x-auto pb-1" aria-label="Versions">
        {creating === null ? (
          <button type="button" onClick={() => setCreating(suggested)} className="flex min-w-[132px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong px-3 py-2 text-[13px] font-medium text-muted-foreground hover:border-foreground hover:text-foreground">
            <Plus className="size-4" aria-hidden /> Nouvelle version
          </button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void create(creating.trim()); }} className="flex shrink-0 flex-col justify-center gap-1.5 rounded-xl border border-foreground px-3 py-2">
            <span className="text-[11px] text-muted-foreground">Numéro</span>
            <span className="flex items-center gap-1.5">
              <input autoFocus value={creating} onChange={(e) => setCreating(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setCreating(null)} aria-label="Numéro de la nouvelle version" className={cn(field, "num h-8 w-20")} />
              <button type="submit" className={cn(btnMain, "h-8 px-2.5")}>Créer</button>
            </span>
          </form>
        )}
        {versions.map((v) => {
          const list = rows.filter((r) => r.version === v.version && r.statut !== "refuse");
          const done = list.filter((r) => r.statut === "fait").length;
          const [label, tone] = status(v);
          const on = selected?.version === v.version;
          return (
            <button key={v.version} type="button" aria-pressed={on} onClick={() => select(v.version)} className={cn("flex min-w-[132px] shrink-0 flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left transition-colors duration-100", on ? "border-foreground bg-glass shadow-sm" : "border-line hover:border-line-strong")}>
              <span className="num text-[15px] font-semibold">v{v.version}</span>
              <span className={cn("rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold", tone)}>{label}</span>
              <span className="num text-[11px] text-muted-foreground">{list.length ? `${done}/${list.length} fait${done > 1 ? "s" : ""}` : v.date ? shortDate(v.date.slice(0, 10)) : "vide"}</span>
            </button>
          );
        })}
      </nav>

      {selected ? (
        <VersionDetail key={selected.version} app={app} settings={settings} version={selected} rows={rows} proposals={proposals} builds={builds} who={me.short} />
      ) : (
        <Panel title="Aucune version en préparation">
          <p className="text-[13px] text-muted-foreground">Crée la prochaine version pour y noter ce qu&apos;il faut changer{proposals.length ? ` (${proposals.length} propositions en attente)` : ""}.</p>
          <button type="button" onClick={() => void create(suggested)} disabled={builds.loading} className={cn(btnMain, "mt-3")}><Plus className="size-3.5" aria-hidden /> {builds.loading ? "…" : `Créer la v${suggested}`}</button>
        </Panel>
      )}
    </div>
  );
}

function VersionDetail({ app, settings, version, rows, proposals, builds, who }: { app: AppRow; settings: DevAppSettings | undefined; version: VersionRow; rows: DevChange[]; proposals: Candidate[]; builds: ReturnType<typeof useBuilds>; who: string }) {
  const slug = app.slug;
  const v = version.version;
  const project = useRows(devProjectsStore).find((p) => p.app_slug === slug);
  const list = rows.filter((r) => r.version === v && r.statut !== "refuse").sort((a, b) => Number(a.statut === "fait") - Number(b.statut === "fait") || ORDER.indexOf(a.source) - ORDER.indexOf(b.source) || a.created_at.localeCompare(b.created_at));
  const todo = list.filter((r) => r.statut === "a_faire");
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [allProposals, setAllProposals] = useState(false);
  const live = version.etat === "READY_FOR_SALE" || version.etat === "READY_FOR_DISTRIBUTION";

  async function add() {
    const t = text.trim();
    if (!t) return;
    setAdding(true);
    const res = await post<{ titres?: string[] }>({ action: "ajouter", app: slug, texte: t, version: v });
    setAdding(false);
    if (res.error) return void toast.error(res.error);
    setText("");
    void devChangesStore.load();
    if ((res.titres?.length ?? 0) > 1) toast(`${res.titres!.length} changements ajoutés à la v${v}`);
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void add();
    }
  };
  async function attach(c: Candidate) {
    const now = new Date().toISOString();
    if (c.row) return void devChangesStore.update(c.row.id, { version: v, statut: "a_faire", updated_at: now });
    await devChangesStore.insert({ id: newId(), app_slug: slug, titre: c.titre.slice(0, 300), detail: c.detail?.slice(0, 2000) ?? null, source: c.source, source_id: c.source_id, nombre: c.nombre, prioritaire: false, dans_version: false, version: v, statut: "a_faire", created_by: who, created_at: now, updated_at: now });
  }
  async function dismiss(c: Candidate) {
    const now = new Date().toISOString();
    if (c.source === "mail") void appTodosStore.update(c.source_id, { statut: "refuse", updated_at: now });
    const row = c.row;
    if (row) await devChangesStore.update(row.id, { statut: "refuse", updated_at: now });
    const id = row?.id ?? newId();
    if (!row) await devChangesStore.insert({ id, app_slug: slug, titre: c.titre.slice(0, 300), detail: c.detail?.slice(0, 2000) ?? null, source: c.source, source_id: c.source_id, nombre: c.nombre, prioritaire: false, dans_version: false, version: null, statut: "refuse", created_by: who, created_at: now, updated_at: now });
    toast("Proposition retirée", { description: c.titre.slice(0, 80), action: { label: "Annuler", onClick: () => void (row ? devChangesStore.update(id, { statut: row.statut, updated_at: new Date().toISOString() }) : devChangesStore.remove(id)) } });
  }
  const remove = (r: DevChange) => void (r.source === "manuel" ? devChangesStore.remove(r.id) : devChangesStore.update(r.id, { version: null, updated_at: new Date().toISOString() }));

  const always = useRows(devItemsStore).filter((i) => i.etape === "toujours").sort((a, b) => a.sort_order - b.sort_order);
  const siteSlug = ({ unswap: "unswipe", nutria: "calyra" } as Record<string, string>)[app.slug] ?? app.slug;
  const repo = settings?.repo ?? app.repo_url;
  const prompt = [
    `Tu travailles sur l'app iOS ${app.name} de Vik Studios${repo ? ` (dépôt ${repo})` : ""}${project?.stack ? `, stack ${project.stack === "swift" ? "Swift / SwiftUI" : "Expo / React Native"}` : ""}.`,
    `Prépare la version ${v}.`,
    "",
    "## À faire dans cette version",
    ...todo.map((c, i) => {
      const proposal = proposals.find((p) => p.row?.id === c.id);
      return [`${i + 1}. ${c.titre}${c.source === "rejet" ? " (rejet Apple, prioritaire)" : c.nombre > 1 ? ` (${c.nombre} utilisateurs)` : ""}`, c.detail ? `   ${c.detail.replace(/\n+/g, " ")}` : null, ...(proposal?.exemples ?? []).map((x) => `   > « ${x} »`)].filter(Boolean).join("\n");
    }),
    "",
    "## Règles Vik à respecter",
    ...always.map((i) => `- ${i.titre}${i.aide ? ` (${i.aide.replace("<app>", siteSlug)})` : ""}`),
    "- Achats uniquement via Apple (RevenueCat), aucun lien de paiement externe.",
    "- Suppression du compte dans l'app si l'app crée un compte ; Sign in with Apple si Google ou Facebook est proposé.",
    "- Aucun placeholder, aucun écran vide, aucun crash ; textes des demandes d'autorisation clairs.",
    "",
    "## Quand tu as fini",
    project?.stack === "swift" ? "- Avant de builder : compile sans erreur, lance les tests s'il y en a, puis lance l'app sur le simulateur et parcours onboarding, paywall et les écrans modifiés." : "- Avant de builder : `npx tsc --noEmit`, le lint et les tests s'il y en a, puis lance l'app (`npx expo start`) et parcours onboarding, paywall et les écrans modifiés. Corrige tout ce qui casse.",
    `- Mets la version à ${v} et augmente le numéro de build.`,
    project?.stack === "swift" ? "- Compile, puis Product > Archive et envoie sur App Store Connect (TestFlight)." : "- Lance `eas build --platform ios --profile production --auto-submit` pour envoyer le build sur TestFlight, puis `eas build --platform android --profile production --auto-submit` pour envoyer le build Android sur le test interne Google Play (même numéro de version, versionCode augmenté).",
    "- Donne-moi la liste des changements, une ligne chacun.",
  ].join("\n");
  const [analysing, setAnalysing] = useState(false);
  async function analyse() {
    setAnalysing(true);
    const res = await post<{ propositions?: number; code?: string }>({ action: "dev_propositions", app: slug });
    setAnalysing(false);
    if (res.error) return void toast.error(res.error);
    void appTodosStore.load();
    toast(`${res.propositions ?? 0} proposition${(res.propositions ?? 0) > 1 ? "s" : ""}`, { description: res.code });
  }
  const analysed = useRows(appTodosStore).some((t) => t.app_slug === slug && t.type === "dev");
  const autoRan = useRef(false);
  useEffect(() => {
    if (live || analysed || autoRan.current || !appTodosStore.loaded) return;
    autoRan.current = true;
    queueMicrotask(() => void analyse());
  });
  const shownProposals = allProposals ? proposals : proposals.slice(0, 6);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-3">
        <Panel title={<>Version {v} <span className="num ml-1 font-normal text-muted-foreground">{list.length - todo.length}/{list.length}</span></>}>
          {!live && (
            <div className="mb-2 flex items-end gap-2 rounded-xl border border-line bg-glass p-2 focus-within:border-line-strong">
              <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={text.length > 80 ? 3 : 1} disabled={adding} aria-label={`Ajouter à la version ${v}`} placeholder="Qu'est-ce qui manque ? Écris comme tu parles, plusieurs choses d'un coup si tu veux" className="min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13.5px] outline-none placeholder:text-faint" />
              <button type="button" onClick={() => void add()} disabled={!text.trim() || adding} aria-label="Ajouter" className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground text-background disabled:opacity-30">
                {adding ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
              </button>
            </div>
          )}
          {!list.length && <p className="py-2 text-[13px] text-muted-foreground">{live ? "Aucun changement noté pour cette version." : "Rien pour l'instant. Écris ce qui manque, ou pioche dans les propositions."}</p>}
          <ul className="divide-y divide-line">
            {list.map((r) => {
              const done = r.statut === "fait";
              return (
                <li key={r.id} className="group/ch flex items-start gap-3 py-2">
                  <button type="button" aria-pressed={done} aria-label={`${r.titre} : ${done ? "fait" : "à faire"}`} onClick={() => void devChangesStore.update(r.id, { statut: done ? "a_faire" : "fait", updated_at: new Date().toISOString() })} className={cn("mt-1 grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-100", done ? "border-good bg-good text-white" : "border-line-strong hover:border-foreground")}>
                    {done && <Check className="size-3" strokeWidth={3} aria-hidden />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <input key={r.updated_at} defaultValue={r.titre} aria-label="Titre" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== r.titre && void devChangesStore.update(r.id, { titre: e.target.value.trim(), updated_at: new Date().toISOString() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className={cn("min-w-0 flex-1 bg-transparent py-0.5 text-[13.5px] outline-none", done && "text-muted-foreground line-through")} />
                      {r.source !== "manuel" && <span className={cn("shrink-0 rounded px-1.5 py-px text-[10.5px] font-semibold", SOURCE[r.source][1])}>{SOURCE[r.source][0]}{r.nombre > 1 ? ` ×${r.nombre}` : ""}</span>}
                    </div>
                    {r.detail && <p className="line-clamp-2 text-[12px] text-muted-foreground">{r.detail}</p>}
                  </div>
                  <button type="button" title={r.source === "manuel" ? "Supprimer" : "Retirer de la version"} aria-label={`Retirer « ${r.titre} »`} onClick={() => remove(r)} className="grid size-7 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-opacity duration-100 group-hover/ch:opacity-100 hover:text-bad focus-visible:opacity-100">
                    {r.source === "manuel" ? <X className="size-3.5" aria-hidden /> : <Undo2 className="size-3.5" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>

        {!live && (
          <Panel title={<>Propositions <span className="num ml-1 font-normal text-muted-foreground">{proposals.length}</span></>} caption="L'agent lit le code de l'app et les mails et avis des clients, et ne garde que ce qui manque vraiment."
            action={<button type="button" onClick={() => void analyse()} disabled={analysing} className={btn}><RefreshCw className={cn("size-3.5", analysing && "animate-spin")} aria-hidden /> {analysing ? "Lecture du code…" : "Réanalyser"}</button>}>
            {!proposals.length && <p className="py-2 text-[13px] text-muted-foreground">{analysing ? "L'agent lit le code et les retours (une minute environ)." : "Rien à proposer."}</p>}
            <ul className="divide-y divide-line">
              {shownProposals.map((c) => (
                <li key={c.source + c.source_id} className="group/pr flex items-start gap-3 py-2">
                  <button type="button" onClick={() => void attach(c)} aria-label={`Ajouter « ${c.titre} » à la v${v}`} className="mt-0.5 inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-1.5 text-[11.5px] font-medium text-muted-foreground hover:border-foreground hover:text-foreground"><Plus className="size-3" aria-hidden />v{v}</button>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px]">
                      {c.titre}
                      <span className={cn("ml-2 rounded px-1.5 py-px align-middle text-[10.5px] font-semibold", SOURCE[c.source][1])}>{c.tag ?? SOURCE[c.source][0]}{c.nombre > 1 ? ` ×${c.nombre}` : ""}</span>
                    </p>
                    {c.detail && <p className="line-clamp-3 text-[12px] whitespace-pre-line text-muted-foreground">{c.detail}</p>}
                    {c.exemples[0] && <p className="truncate text-[12px] text-faint italic">« {c.exemples[0]} »</p>}
                  </div>
                  <button type="button" title="Retirer cette proposition" aria-label={`Retirer « ${c.titre} »`} onClick={() => void dismiss(c)} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-muted-foreground hover:bg-bad-soft hover:text-bad"><X className="size-3" aria-hidden />Retirer</button>
                </li>
              ))}
            </ul>
            {proposals.length > shownProposals.length && <button type="button" onClick={() => setAllProposals(true)} className="mt-1 text-[12.5px] text-muted-foreground hover:text-foreground">Voir les {proposals.length - shownProposals.length} autres</button>}
          </Panel>
        )}
      </div>

      {!live && (
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title="1. Coder avec Claude" caption="Les changements à faire, les règles Vik et la marche à suivre jusqu'à TestFlight.">
            <button type="button" disabled={!todo.length} onClick={() => void navigator.clipboard.writeText(prompt).then(() => toast("Prompt copié", { description: "Colle-le dans Claude Code, dans le dépôt de l'app." }))} className={btnMain}><Copy className="size-3.5" aria-hidden /> Copier le prompt ({todo.length})</button>
            <details className="mt-2">
              <summary className="cursor-pointer text-[12.5px] text-muted-foreground hover:text-foreground">Voir le prompt</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-xl border border-line bg-glass p-3 text-[11.5px] whitespace-pre-wrap">{prompt}</pre>
            </details>
          </Panel>
          <SendToApple app={app} settings={settings} version={v} release={version.release} changes={list.map((r) => r.id)} builds={builds} />
          <SendToPlay appName={app.name} slug={app.slug} version={v} release={version.release} />
        </div>
      )}
    </div>
  );
}

function SendToApple({ app, settings, version, release, changes, builds }: { app: AppRow; settings: DevAppSettings | undefined; version: string; release?: DevRelease; changes: string[]; builds: ReturnType<typeof useBuilds> }) {
  const slug = app.slug;
  const matching = (builds.state?.builds ?? []).filter((b) => b.version === version);
  const others = (builds.state?.builds ?? []).filter((b) => b.version !== version).slice(0, 2);
  const [picked, setPicked] = useState<string | null>(null);
  const build = picked ?? matching.find((b) => b.etat === "VALID" && !b.expire)?.id ?? "";
  const [notes, setNotes] = useState<Record<string, string>>(release?.notes ?? {});
  const [busy, setBusy] = useState<"" | "notes" | "send">("");
  const locales = settings?.locales?.length ? settings.locales : settings?.scan?.asc?.locales?.map((l) => l.locale) ?? ["en-US", "fr-FR"];

  async function writeNotes() {
    setBusy("notes");
    const res = await post<{ notes?: Record<string, string> }>({ action: "notes", app: slug, changes, locales });
    setBusy("");
    if (res.error) return void toast.error(res.error);
    setNotes(res.notes ?? {});
    if (release) void devReleasesStore.update(release.id, { notes: res.notes ?? {} });
  }
  async function send() {
    const b = matching.find((x) => x.id === build);
    if (!b) return;
    if (!(await confirmer(`Envoyer ${app.name} v${version} (build ${b.numero}) en review chez Apple ?\n\nLe QG crée ou reprend la version, pose les notes, attache le build et soumet.`))) return;
    setBusy("send");
    const res = await post<{ steps?: string[] }>({ action: "envoyer", app: slug, version, build, notes, changes });
    setBusy("");
    void devReleasesStore.load();
    if (res.error) return void toast.error("Envoi bloqué", { description: res.error });
    toast("Envoyée en review", { description: res.steps?.join(" · ") });
    void builds.reload();
  }
  const chosen = matching.find((b) => b.id === build);
  const reason = `${app.name} ${version} fixes issues reported by our users that affect paying subscribers. We would be grateful for an expedited review so they can get the fix quickly.`;
  const row = (b: Build, usable: boolean) => (
    <li key={b.id}>
      <label className={cn("flex items-center gap-2.5 px-3 py-2 text-[13px]", usable ? "cursor-pointer" : "opacity-50")}>
        <input type="radio" name="build" checked={build === b.id} disabled={!usable} onChange={() => setPicked(b.id)} />
        <span className="num font-medium">{b.version ?? "?"} ({b.numero})</span>
        <span className="text-[11.5px] text-muted-foreground">{b.version !== version ? "autre version" : b.etat === "PROCESSING" ? "en traitement chez Apple" : b.expire ? "expiré" : b.etat === "VALID" ? "prêt" : b.etat.toLowerCase()}</span>
        <span className="num ml-auto text-[11.5px] text-muted-foreground">{since(b.envoye_le)}</span>
      </label>
    </li>
  );

  return (
    <Panel title="2. Envoyer à Apple" caption={`Quand un build ${version} arrive sur TestFlight, il apparaît ici : le QG fait le reste chez Apple, sur ton clic.`} action={<button type="button" onClick={() => void builds.reload()} disabled={builds.loading} aria-label="Recharger les builds" className="grid size-8 place-items-center rounded-lg border border-line hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3.5", builds.loading && "animate-spin")} aria-hidden /></button>}>
      {builds.error && <p className="text-[12.5px] text-warn">{builds.error}</p>}
      {builds.state && !matching.length && <p className="mb-2 text-[13px] text-muted-foreground">Pas encore de build {version} sur TestFlight.</p>}
      {matching.length + others.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {matching.slice(0, 4).map((b) => row(b, b.etat === "VALID" && !b.expire))}
          {!matching.length && others.map((b) => row(b, false))}
        </ul>
      )}
      <div className="mt-3 grid gap-2">
        <button type="button" onClick={() => void writeNotes()} disabled={busy === "notes"} className={cn(btn, "w-fit")}><Sparkles className="size-3.5" aria-hidden /> {busy === "notes" ? "Rédaction…" : Object.keys(notes).length ? "Réécrire les notes de version" : "Rédiger les notes de version"}</button>
        {Object.entries(notes).map(([l, t]) => (
          <label key={l} className="grid gap-1 text-[11.5px] text-muted-foreground">
            <span className="num">{l}</span>
            <textarea value={t} rows={3} onChange={(e) => setNotes((n) => ({ ...n, [l]: e.target.value }))} onBlur={() => release && void devReleasesStore.update(release.id, { notes })} className={cn(field, "w-full py-1.5 text-foreground")} />
          </label>
        ))}
        <button type="button" onClick={() => void send()} disabled={!chosen || busy === "send"} className={cn(btnMain, "justify-center")}>
          <Rocket className="size-3.5" aria-hidden /> {busy === "send" ? "Envoi chez Apple…" : chosen ? `Envoyer v${version} en review` : `En attente du build ${version}`}
        </button>
        {release?.statut === "erreur" && release.erreur && <p className="text-[12px] text-bad">{release.erreur}</p>}
        {release?.statut === "envoye" && release.envoye_le && <p className="text-[12px] text-good">Envoyée le {shortDate(release.envoye_le.slice(0, 10))} par {release.envoye_par}.</p>}
      </div>
      <div className="mt-4 rounded-xl border border-line bg-glass p-3">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold"><Zap className="size-3.5" aria-hidden /> Review accélérée</p>
        <p className="mt-1 text-[12px] text-muted-foreground">Pour un bug grave ou un rejet à corriger vite. Apple en accorde peu.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a href="https://developer.apple.com/contact/app-store/?topic=expedite" target="_blank" rel="noreferrer" className={cn(btn, "h-8 text-[12.5px]")}>Formulaire Apple <ExternalLink className="size-3" aria-hidden /></a>
          <button type="button" onClick={() => void navigator.clipboard.writeText(reason).then(() => toast("Motif copié"))} className={cn(btn, "h-8 text-[12.5px]")}><Copy className="size-3" aria-hidden /> Copier le motif</button>
        </div>
      </div>
    </Panel>
  );
}

