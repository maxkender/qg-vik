"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, Copy, ExternalLink, Plus, RefreshCw, Rocket, Sparkles, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { pointState, stateLabel, stateTone } from "@/components/dev/dev-view";
import { btn, btnMain, field, Locked, post, since } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { appTodosStore, devChangesStore, devChecksStore, devItemsStore, devProjectsStore, devRejectionsStore, devReleasesStore, topicsStore } from "@/lib/data";
import type { DevAppSettings, DevChange } from "@/lib/dev/types";
import { shortDate } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";

type Source = DevChange["source"];
type Candidate = { source: Source; source_id: string; titre: string; detail: string | null; nombre: number; exemples: string[]; row?: DevChange };
const SOURCE: Record<Source, [string, string]> = {
  rejet: ["Rejet Apple", "bg-bad-soft text-bad"],
  checklist: ["Validation Apple", "bg-warn-soft text-warn"],
  mail: ["Retours clients", "bg-muted"],
  avis: ["Avis", "bg-muted"],
  manuel: ["Ajouté", "bg-muted"],
};
const ORDER: Source[] = ["rejet", "checklist", "mail", "avis", "manuel"];
const bump = (v: string | null | undefined) => {
  const p = (v ?? "1.0.0").split(".").map((x) => Number.parseInt(x, 10) || 0);
  while (p.length < 3) p.push(0);
  p[2] += 1;
  return p.join(".");
};

/** Tout ce qui pourrait entrer dans la prochaine version : rejets, points de validation qui manquent, retours clients, ajouts à la main. */
function useCandidates(slug: string, settings: DevAppSettings | undefined) {
  const rows = useRows(devChangesStore).filter((c) => c.app_slug === slug);
  const todos = useRows(appTodosStore).filter((t) => t.app_slug === slug && (t.statut === "a_faire" || t.statut === "en_cours"));
  const topics = useRows(topicsStore).filter((t) => t.app_slug === slug && (t.categorie === "probleme" || t.categorie === "feature") && t.nombre >= 2);
  const rejections = useRows(devRejectionsStore).filter((r) => r.app_slug === slug && r.statut === "a_traiter" && r.categorie !== "bizarre");
  const items = useRows(devItemsStore).filter((i) => i.etape === "avant");
  const checks = useRows(devChecksStore).filter((c) => c.app_slug === slug);
  return useMemo(() => {
    const out: Candidate[] = [];
    for (const r of rejections) out.push({ source: "rejet", source_id: r.id, titre: r.resume ?? r.objet ?? "Rejet Apple", detail: [r.guideline && `Règle ${r.guideline}`, r.correction].filter(Boolean).join(" · ") || null, nombre: 1, exemples: [] });
    for (const i of items) {
      const state = pointState(i, checks.find((c) => c.item_id === i.id), settings);
      if (state !== "ko") continue;
      out.push({ source: "checklist", source_id: i.id, titre: i.titre, detail: (i.auto_key && settings?.scan?.checks?.[i.auto_key]?.detail) || i.aide, nombre: 1, exemples: [] });
    }
    const linked = new Set(todos.map((t) => t.topic_id).filter(Boolean));
    for (const t of todos) {
      const topic = topics.find((x) => x.id === t.topic_id);
      out.push({ source: "mail", source_id: t.id, titre: t.titre, detail: t.raison, nombre: t.nombre, exemples: (topic?.exemples ?? []).map((e) => e.citation).slice(0, 3) });
    }
    for (const t of topics) if (!linked.has(t.id)) out.push({ source: "avis", source_id: t.id, titre: t.titre, detail: null, nombre: t.nombre, exemples: t.exemples.map((e) => e.citation).slice(0, 3) });
    for (const c of out) c.row = rows.find((r) => r.source === c.source && r.source_id === c.source_id);
    for (const r of rows) if (r.source === "manuel") out.push({ source: "manuel", source_id: r.source_id ?? r.id, titre: r.titre, detail: r.detail, nombre: 1, exemples: [], row: r });
    return out
      .filter((c) => !c.row || c.row.statut === "a_faire")
      .sort((a, b) => Number(Boolean(b.row?.dans_version)) - Number(Boolean(a.row?.dans_version)) || ORDER.indexOf(a.source) - ORDER.indexOf(b.source) || b.nombre - a.nombre);
  }, [rows, todos, topics, rejections, items, checks, settings]);
}

export function NextVersion({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const me = useMe();
  const slug = app.slug;
  const candidates = useCandidates(slug, settings);
  const chosen = candidates.filter((c) => c.row?.dans_version);
  const project = useRows(devProjectsStore).find((p) => p.app_slug === slug);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? candidates : candidates.slice(0, Math.max(12, chosen.length));
  const live = settings?.scan?.asc?.versions?.find((v) => v.etat === "READY_FOR_SALE" || v.etat === "READY_FOR_DISTRIBUTION")?.version ?? settings?.scan?.asc?.version ?? null;
  const next = bump(live);

  async function set(c: Candidate, patch: Partial<DevChange>) {
    const now = new Date().toISOString();
    if (c.row) return void devChangesStore.update(c.row.id, { ...patch, updated_at: now });
    await devChangesStore.insert({ id: newId(), app_slug: slug, titre: c.titre.slice(0, 300), detail: c.detail?.slice(0, 2000) ?? null, source: c.source, source_id: c.source_id, nombre: c.nombre, prioritaire: false, dans_version: false, statut: "a_faire", created_by: me.short, created_at: now, updated_at: now, ...patch });
  }
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    const titre = input.value.trim();
    if (!titre) return;
    const id = newId();
    const now = new Date().toISOString();
    void devChangesStore.insert({ id, app_slug: slug, titre, detail: null, source: "manuel", source_id: id, nombre: 1, prioritaire: false, dans_version: true, statut: "a_faire", created_by: me.short, created_at: now, updated_at: now });
    input.value = "";
  }

  const repo = settings?.repo ?? app.repo_url;
  const prompt = useMemo(() => {
    const lines = [
      `Tu travailles sur l'app iOS ${app.name} de Vik Studios${repo ? ` (dépôt ${repo})` : ""}${project?.stack ? `, stack ${project.stack === "swift" ? "Swift / SwiftUI" : "Expo / React Native"}` : ""}.`,
      "Prépare la prochaine version.",
      "",
      "## À faire dans cette version",
      ...chosen.map((c, i) => [
        `${i + 1}. ${c.titre}${c.source === "rejet" ? " (rejet Apple, prioritaire)" : c.nombre > 1 ? ` (${c.nombre} utilisateurs)` : ""}`,
        c.detail ? `   ${c.detail.replace(/\n+/g, " ")}` : null,
        ...c.exemples.map((x) => `   > « ${x} »`),
      ].filter(Boolean).join("\n")),
      "",
      "## Règles Vik à respecter",
      "- Paywall : prix, durée et renouvellement visibles ; bouton « Restaurer les achats » ; liens CGU et confidentialité (vikstudios.com).",
      "- Achats uniquement via Apple (RevenueCat), aucun lien de paiement externe.",
      "- Suppression du compte dans l'app si l'app crée un compte ; Sign in with Apple si Google ou Facebook est proposé.",
      "- Aucun placeholder, aucun écran vide, aucun crash ; textes des demandes d'autorisation clairs.",
      "",
      "## Quand tu as fini",
      "- Augmente le numéro de version (ex. 2.6 → 2.7) et le numéro de build.",
      project?.stack === "swift"
        ? "- Compile, puis Product > Archive et envoie sur App Store Connect (TestFlight)."
        : "- Lance `eas build --platform ios --profile production --auto-submit` pour envoyer le build sur TestFlight.",
      "- Donne-moi la liste des changements, une ligne chacun, pour les notes de version.",
    ];
    return lines.join("\n");
  }, [app.name, repo, project?.stack, next, chosen]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
      <Panel title={<>Changements <span className="num ml-1 font-normal text-muted-foreground">{chosen.length} coché{chosen.length > 1 ? "s" : ""}</span></>} caption="Coche ce qui entre dans la prochaine version. Les rejets et la validation Apple d'abord, puis ce que demandent les clients.">
        {!candidates.length && <p className="py-2 text-[13px] text-muted-foreground">Rien en attente. Ajoute un changement à la main.</p>}
        <ul className="divide-y divide-line">
          {shown.map((c) => {
            const on = Boolean(c.row?.dans_version);
            return (
              <li key={c.source + c.source_id} className="group/ch flex items-start gap-3 py-2.5">
                <button type="button" aria-pressed={on} aria-label={`${c.titre} : ${on ? "dans la version" : "pas dans la version"}`} onClick={() => void set(c, { dans_version: !on })} className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-md border-[1.5px] transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line-strong hover:border-foreground")}>
                  {on && <Check className="size-3" strokeWidth={3} aria-hidden />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px]">
                    {c.titre}
                    <span className={cn("ml-2 rounded px-1.5 py-px align-middle text-[10.5px] font-semibold", SOURCE[c.source][1])}>{SOURCE[c.source][0]}</span>
                    {c.nombre > 1 && <span className="num ml-1.5 align-middle text-[11.5px] text-muted-foreground">×{c.nombre}</span>}
                  </p>
                  {c.detail && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{c.detail}</p>}
                  {c.exemples[0] && <p className="mt-0.5 truncate text-[12px] text-faint italic">« {c.exemples[0]} »</p>}
                </div>
                <button type="button" title="Pas maintenant" aria-label={`Écarter « ${c.titre} »`} onClick={() => void set(c, { statut: "refuse", dans_version: false })} className="grid size-7 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-opacity duration-100 group-hover/ch:opacity-100 hover:text-bad focus-visible:opacity-100"><X className="size-3.5" aria-hidden /></button>
              </li>
            );
          })}
        </ul>
        {candidates.length > shown.length && <button type="button" onClick={() => setShowAll(true)} className="mt-1 text-[12.5px] text-muted-foreground hover:text-foreground">Voir les {candidates.length - shown.length} autres</button>}
        <form onSubmit={add} className="mt-1 flex items-center gap-2 rounded-lg px-1 py-1.5 focus-within:bg-glass">
          <Plus className="size-4 shrink-0 text-faint" aria-hidden />
          <input name="t" placeholder="Ajouter un changement" aria-label="Nouveau changement" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
        </form>
      </Panel>

      <div className="flex min-w-0 flex-col gap-3">
        <Panel title="1. Coder avec Claude" caption="Le prompt contient les changements cochés, les règles Vik et la marche à suivre jusqu'à TestFlight.">
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!chosen.length} onClick={() => void navigator.clipboard.writeText(prompt).then(() => toast("Prompt copié", { description: "Colle-le dans Claude Code, dans le dépôt de l'app." }))} className={btnMain}><Copy className="size-3.5" aria-hidden /> Copier le prompt</button>
            <details className="w-full">
              <summary className="cursor-pointer text-[12.5px] text-muted-foreground hover:text-foreground">Voir le prompt</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-xl border border-line bg-glass p-3 text-[11.5px] whitespace-pre-wrap">{prompt}</pre>
            </details>
          </div>
        </Panel>
        <SendToApple key={next} app={app} settings={settings} next={next} chosen={chosen.map((c) => c.row!.id)} />
      </div>
    </div>
  );
}

type Build = { id: string; version: string | null; numero: string; envoye_le: string; etat: string; expire: boolean };
type State = { builds: Build[]; versions: { id: string; version: string; etat: string }[] };

function SendToApple({ app, settings, next, chosen }: { app: AppRow; settings: DevAppSettings | undefined; next: string; chosen: string[] }) {
  const slug = app.slug;
  const releases = useRows(devReleasesStore).filter((r) => r.app_slug === slug).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [build, setBuild] = useState<string>("");
  const [version, setVersion] = useState(next);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "builds" | "notes" | "send">("builds");
  const locales = settings?.locales?.length ? settings.locales : settings?.scan?.asc?.locales?.map((l) => l.locale) ?? ["en-US", "fr-FR"];

  function apply(res: State & { error?: string }) {
    setBusy("");
    if (res.error) return void setLoadError(res.error);
    setLoadError(null);
    setState(res);
    const ok = res.builds.find((b) => b.etat === "VALID" && !b.expire);
    if (ok) {
      setBuild(ok.id);
      if (ok.version) setVersion(ok.version);
    }
  }
  async function load() {
    setBusy("builds");
    apply(await post<State>({ action: "builds", app: slug }));
  }
  useEffect(() => {
    let alive = true;
    void post<State>({ action: "builds", app: slug }).then((res) => alive && apply(res));
    return () => {
      alive = false;
    };
  }, [slug]);

  async function writeNotes() {
    setBusy("notes");
    const res = await post<{ notes?: Record<string, string> }>({ action: "notes", app: slug, changes: chosen, locales });
    setBusy("");
    if (res.error) return void toast.error(res.error);
    setNotes(res.notes ?? {});
  }
  async function send() {
    const b = state?.builds.find((x) => x.id === build);
    if (!b) return;
    if (!window.confirm(`Envoyer ${app.name} v${version} (build ${b.numero}) en review chez Apple ?\n\nLe QG crée ou reprend la version, pose les notes, attache le build et soumet.`)) return;
    setBusy("send");
    const res = await post<{ steps?: string[] }>({ action: "envoyer", app: slug, version, build, notes, changes: chosen });
    setBusy("");
    void devReleasesStore.load();
    if (res.error) return void toast.error("Envoi bloqué", { description: res.error });
    toast("Envoyée en review", { description: res.steps?.join(" · ") });
    void load();
  }
  const current = state?.versions[0];
  const chosenBuild = state?.builds.find((b) => b.id === build);
  const reason = `${app.name} ${version} fixes ${chosen.length ? "issues reported by our users" : "a critical issue"} affecting paying subscribers. We would be grateful for an expedited review so they can get the fix quickly.`;

  return (
    <Panel title="2. Envoyer à Apple" caption="Quand le build arrive sur TestFlight, choisis-le ici : le QG fait le reste chez Apple, sur ton clic." action={<button type="button" onClick={() => void load()} disabled={busy === "builds"} aria-label="Recharger les builds" className="grid size-8 place-items-center rounded-lg border border-line hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3.5", busy === "builds" && "animate-spin")} aria-hidden /></button>}>
      {loadError && <p className="text-[12.5px] text-warn">{loadError}</p>}
      {current && <p className="mb-2 flex items-center gap-2 text-[12.5px]">Sur l&apos;App Store : <span className="num font-medium">v{current.version}</span><span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", stateTone(current.etat))}>{stateLabel(current.etat)}</span></p>}
      {state && !state.builds.length && <p className="text-[13px] text-muted-foreground">Aucun build sur TestFlight pour l&apos;instant.</p>}
      {state?.builds.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {state.builds.slice(0, 5).map((b) => {
            const usable = b.etat === "VALID" && !b.expire;
            return (
              <li key={b.id}>
                <label className={cn("flex items-center gap-2.5 px-3 py-2 text-[13px]", usable ? "cursor-pointer" : "opacity-50")}>
                  <input type="radio" name="build" checked={build === b.id} disabled={!usable} onChange={() => { setBuild(b.id); if (b.version) setVersion(b.version); }} />
                  <span className="num font-medium">{b.version ?? "?"} ({b.numero})</span>
                  <span className="text-[11.5px] text-muted-foreground">{b.etat === "PROCESSING" ? "en traitement chez Apple" : b.expire ? "expiré" : b.etat === "VALID" ? "prêt" : b.etat.toLowerCase()}</span>
                  <span className="num ml-auto text-[11.5px] text-muted-foreground">{since(b.envoye_le)}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-3 grid gap-2">
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">Version <input value={version} onChange={(e) => setVersion(e.target.value.trim())} aria-label="Numéro de version" className={cn(field, "num h-8 w-24 text-foreground")} /></label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void writeNotes()} disabled={busy === "notes"} className={btn}><Sparkles className="size-3.5" aria-hidden /> {busy === "notes" ? "Rédaction…" : Object.keys(notes).length ? "Réécrire les notes" : "Rédiger les notes de version"}</button>
        </div>
        {Object.entries(notes).map(([l, t]) => (
          <label key={l} className="grid gap-1 text-[11.5px] text-muted-foreground">
            <span className="num">{l}</span>
            <textarea value={t} rows={3} onChange={(e) => setNotes((n) => ({ ...n, [l]: e.target.value }))} className={cn(field, "w-full py-1.5 text-foreground")} />
          </label>
        ))}
        <button type="button" onClick={() => void send()} disabled={!chosenBuild || !/^\d+(\.\d+){0,2}$/.test(version) || busy === "send"} className={cn(btnMain, "justify-center")}>
          <Rocket className="size-3.5" aria-hidden /> {busy === "send" ? "Envoi chez Apple…" : chosenBuild ? `Envoyer v${version} en review` : "Choisis un build"}
        </button>
        <Locked label="Envoi automatique dès qu'un build arrive" />
      </div>

      <div className="mt-4 rounded-xl border border-line bg-glass p-3">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold"><Zap className="size-3.5" aria-hidden /> Review accélérée</p>
        <p className="mt-1 text-[12px] text-muted-foreground">Pour un bug grave ou un rejet à corriger vite. Apple en accorde peu : garde-la pour l&apos;urgent.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a href="https://developer.apple.com/contact/app-store/?topic=expedite" target="_blank" rel="noreferrer" className={cn(btn, "h-8 text-[12.5px]")}>Formulaire Apple <ExternalLink className="size-3" aria-hidden /></a>
          <button type="button" onClick={() => void navigator.clipboard.writeText(reason).then(() => toast("Motif copié"))} className={cn(btn, "h-8 text-[12.5px]")}><Copy className="size-3" aria-hidden /> Copier le motif</button>
        </div>
      </div>

      {releases.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {releases.slice(0, 5).map((r) => (
            <li key={r.id} className="py-2 text-[12.5px]">
              <p className="flex items-center gap-2"><span className="num font-medium">v{r.version}</span><span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", r.statut === "envoye" ? "bg-good-soft text-good" : r.statut === "erreur" ? "bg-bad-soft text-bad" : "bg-muted")}>{r.statut === "envoye" ? "Envoyée" : r.statut === "erreur" ? "Bloquée" : "Brouillon"}</span><span className="num ml-auto text-[11.5px] text-muted-foreground">{r.envoye_le ? `${shortDate(r.envoye_le.slice(0, 10))} · ${r.envoye_par}` : since(r.created_at)}</span></p>
              {r.erreur && <p className="mt-0.5 text-[11.5px] text-bad">{r.erreur}</p>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
