"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronLeft, Copy, ExternalLink, Minus, Plus, RefreshCw, Rocket, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { AppLogo } from "@/components/apps/shared";
import { Panel } from "@/components/dashboard/charts";
import { StoresSetup } from "@/components/dev/setup";
import { pointState, stateLabel, stateTone } from "@/components/dev/dev-view";
import { CompetitorsView } from "@/components/competitors/competitors-view";
import { Identity } from "@/components/dev/identity";
import { Project } from "@/components/dev/project";
import { Reviews } from "@/components/dev/reviews";
import { Screens } from "@/components/dev/screens";
import { SitePages } from "@/components/dev/site";
import { Versions } from "@/components/dev/version";
import { useMe } from "@/components/session-provider";
import { btn, btnMain, ensureSettings, field, Locked, post, since } from "@/components/dev/ui";
import { appsStore, devProjectsStore, devChecksStore, devItemsStore, devListingsStore, devRejectionsStore, devSettingsStore } from "@/lib/data";
import { ETAPES, LIMITS, LOCALES, type DevAppSettings, type DevCheckItem, type DevListing } from "@/lib/dev/types";
import { shortDate } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import { cn } from "@/lib/utils";

const TABS = [["lancement", "Lancement"], ["version", "Versions"], ["validation", "Validation Apple"], ["stores", "Stores & site"], ["identite", "Identité"], ["avis", "Avis"], ["concurrents", "Concurrents"], ["reglages", "Réglages"]] as const;
type Tab = (typeof TABS)[number][0];
/** Les anciens noms d'onglets, pour les liens déjà partagés. */
const OLD: Record<string, Tab> = { projet: "lancement", checklist: "validation", rejets: "validation", fiche: "stores", captures: "stores" };
export function DevAppView() {
  const { slug } = useParams<{ slug: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const hasProject = useRows(devProjectsStore).some((p) => p.app_slug === slug);
  const tabs = TABS.filter(([k]) => k !== "lancement" || hasProject);
  const asked = params.get("onglet") ?? "";
  const tab = (tabs.find(([k]) => k === (OLD[asked] ?? asked))?.[0] ?? (hasProject ? "lancement" : "version")) as Tab;
  const app = useRows(appsStore).find((a) => a.slug === slug);
  const settings = useRows(devSettingsStore).find((s) => s.app_slug === slug);
  const rejections = useRows(devRejectionsStore).filter((r) => r.app_slug === slug);
  const [scanning, setScanning] = useState(false);

  async function scan() {
    setScanning(true);
    const res = await post<{ checks?: unknown }>({ action: "scan", app: slug });
    setScanning(false);
    if (res.error) return void toast.error(res.error);
    void devSettingsStore.load();
    toast("Analyse terminée");
  }
  if (!app) return <div className="p-6 text-[14px] text-muted-foreground">{appsStore.loaded ? "App introuvable." : ""}</div>;
  const asc = settings?.scan?.asc;
  const open = rejections.filter((r) => r.statut === "a_traiter" && r.categorie !== "bizarre").length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader
        eyebrow={<Link href="/developpement" className="inline-flex items-center gap-0.5 hover:text-foreground"><ChevronLeft className="size-3.5" aria-hidden /> Développement</Link>}
        title={<span className="flex items-center gap-3"><AppLogo app={app} size={36} /> {app.name}</span>}
      >
        {asc?.etat && <span className={cn("rounded-md px-2 py-1 text-[12px] font-semibold", stateTone(asc.etat))}>{asc.version && `v${asc.version} · `}{stateLabel(asc.etat)}</span>}
        <span className="text-[12px] text-muted-foreground">{settings?.scan_at ? `Analysée ${since(settings.scan_at)}` : "Jamais analysée"}</span>
        <button type="button" onClick={() => void scan()} disabled={scanning} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong disabled:opacity-50">
          <RefreshCw className={cn("size-3.5", scanning && "animate-spin")} aria-hidden /> {scanning ? "Analyse…" : "Analyser"}
        </button>
      </ViewHeader>
      <nav className="mb-3 flex gap-1 overflow-x-auto px-4 md:px-6" aria-label="Onglets">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => router.replace(`/developpement/${slug}?onglet=${k}`, { scroll: false })} className={cn("h-8 shrink-0 rounded-lg px-3 text-[13px] font-medium transition-colors duration-100", tab === k ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
            {label}{k === "validation" && open > 0 && <span className="num ml-1.5 rounded bg-bad px-1 text-[11px] text-white">{open}</span>}
          </button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-col gap-3 px-4 pb-24 md:px-6">
        {tab === "lancement" && <div className="flex flex-col gap-4"><StoresSetup slug={app.slug} /><Project app={app} settings={settings} /></div>}
        {tab === "version" && <Versions app={app} settings={settings} />}
        {tab === "validation" && <><Checklist slug={slug} settings={settings} /><Rejections slug={slug} /></>}
        {tab === "stores" && <><Listing slug={slug} name={app.name} settings={settings} /><SitePages app={app} settings={settings} /><Screens app={app} /></>}
        {tab === "avis" && <Reviews app={app} settings={settings} />}
        {tab === "concurrents" && <CompetitorsView appSlug={slug} />}
        {tab === "identite" && <Identity app={app} settings={settings} />}
        {tab === "reglages" && <Settings slug={slug} settings={settings} repoUrl={app.repo_url} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ checklist
function Checklist({ slug, settings }: { slug: string; settings: DevAppSettings | undefined }) {
  const me = useMe();
  const items = useRows(devItemsStore).sort((a, b) => a.sort_order - b.sort_order);
  const checks = useRows(devChecksStore).filter((c) => c.app_slug === slug);
  const scan = settings?.scan;
  const set = (item: DevCheckItem, statut: "a_faire" | "fait" | "na") => {
    const id = `${slug}:${item.id}`;
    const row = { id, app_slug: slug, item_id: item.id, statut, qui: me.short, updated_at: new Date().toISOString() };
    void (checks.some((c) => c.id === id) ? devChecksStore.update(id, row) : devChecksStore.insert(row));
  };
  function add(e: FormEvent<HTMLFormElement>, etape: DevCheckItem["etape"]) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    const titre = input.value.trim();
    if (!titre) return;
    void devItemsStore.insert({ id: newId(), titre, etape, auto_key: null, aide: null, sort_order: Math.max(0, ...items.map((i) => i.sort_order)) + 1, created_at: new Date().toISOString() });
    input.value = "";
  }
  const ascVersions = scan?.asc?.versions ?? [];
  return (
    <>
      {(scan?.code?.erreur || scan?.asc?.erreur) && <p className="rounded-xl border border-dashed border-line-strong px-4 py-2.5 text-[12.5px] text-muted-foreground">{[scan.code?.erreur, scan.asc?.erreur].filter(Boolean).join(" · ")}</p>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-3">
          {ETAPES.map((etape) => {
            const list = items.filter((i) => i.etape === etape.key);
            const states = list.map((i) => pointState(i, checks.find((c) => c.item_id === i.id), settings));
            return (
              <Panel key={etape.key} title={<>{etape.label} <span className="num ml-1 font-normal text-muted-foreground">{states.filter((s) => s === "ok").length}/{states.filter((s) => s !== "na").length}</span></>}>
                <ul className="divide-y divide-line">
                  {list.map((item, i) => {
                    const state = states[i];
                    const auto = item.auto_key ? scan?.checks?.[item.auto_key] : undefined;
                    const manual = checks.find((c) => c.item_id === item.id);
                    return (
                      <li key={item.id} className="group/check flex items-start gap-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => set(item, manual?.statut === "fait" ? "na" : manual?.statut === "na" ? "a_faire" : "fait")}
                          title="Fait → Pas concerné → À faire"
                          aria-label={`${item.titre} : ${state === "ok" ? "fait" : state === "na" ? "pas concerné" : "à faire"}`}
                          className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-100",
                            state === "ok" ? "border-good bg-good text-white" : state === "ko" ? "border-warn bg-warn-soft text-warn" : state === "na" ? "border-line bg-muted text-faint" : "border-line-strong hover:border-foreground")}
                        >
                          {state === "ok" ? <Check className="size-3" strokeWidth={3} aria-hidden /> : state === "ko" ? <X className="size-3" strokeWidth={3} aria-hidden /> : state === "na" ? <Minus className="size-3" aria-hidden /> : null}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className={cn("text-[13.5px]", state === "na" && "text-muted-foreground line-through")}>
                            {item.titre}
                            {item.auto_key && <span className="ml-2 rounded bg-muted px-1 py-px align-middle text-[10.5px] font-semibold text-muted-foreground">auto</span>}
                          </p>
                          {(auto?.detail || item.aide) && <p className={cn("num mt-0.5 truncate text-[11.5px]", auto?.ok === false ? "text-warn" : "text-muted-foreground")}>{auto?.detail ?? item.aide}</p>}
                        </div>
                        <button type="button" aria-label={`Retirer « ${item.titre} » de la checklist de toutes les apps`} onClick={() => window.confirm("Retirer ce point de la checklist de toutes les apps ?") && void devItemsStore.remove(item.id)} className="grid size-7 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-opacity duration-100 group-hover/check:opacity-100 hover:text-bad focus-visible:opacity-100"><Trash2 className="size-3.5" aria-hidden /></button>
                      </li>
                    );
                  })}
                </ul>
                <form onSubmit={(e) => add(e, etape.key)} className="mt-1 flex items-center gap-2 rounded-lg px-1 py-1.5 focus-within:bg-glass">
                  <Plus className="size-4 shrink-0 text-faint" aria-hidden />
                  <input name="t" placeholder="Ajouter un point (pour toutes les apps)" aria-label={`Nouveau point : ${etape.label}`} className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
                </form>
              </Panel>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title="App Store Connect">
            {ascVersions.length ? (
              <ul className="divide-y divide-line">
                {ascVersions.map((v) => (
                  <li key={v.version + v.date} className="flex items-center gap-2 py-2 text-[13px]">
                    <span className="num w-14 font-medium">v{v.version}</span>
                    <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", stateTone(v.etat))}>{stateLabel(v.etat)}</span>
                    <span className="num ml-auto text-[11.5px] text-muted-foreground">{shortDate(v.date.slice(0, 10))}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-muted-foreground">{settings?.scan_at ? "Aucune version trouvée." : "Lance une analyse."}</p>}
          </Panel>
          {scan?.asc?.locales?.length ? (
            <Panel title="Fiche en ligne, par langue">
              <ul className="divide-y divide-line">
                {scan.asc.locales.map((l) => (
                  <li key={l.locale} className="py-2 text-[12.5px]">
                    <p className="flex items-center gap-2"><span className="num w-12 font-semibold">{l.locale}</span><span className="truncate">{l.nom ?? <span className="text-warn">sans nom</span>}</span></p>
                    <p className="num mt-0.5 text-[11.5px] text-muted-foreground">
                      <span className={cn(!l.sous_titre && "text-warn")}>sous-titre {l.sous_titre ? "✓" : "✗"}</span> · <span className={cn(l.mots_cles < 20 && "text-warn")}>{l.mots_cles}/100 mots-clés</span> · <span className={cn(l.description < 100 && "text-warn")}>{l.description} car.</span> · <span className={cn(l.captures < 3 && "text-warn")}>{l.captures} captures</span>
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------ fiche App Store
function Listing({ slug, name, settings }: { slug: string; name: string; settings: DevAppSettings | undefined }) {
  const listings = useRows(devListingsStore).filter((l) => l.app_slug === slug).sort((a, b) => (a.locale === "en-US" ? -1 : b.locale === "en-US" ? 1 : a.locale.localeCompare(b.locale)));
  const live = settings?.scan?.asc?.locales.map((l) => l.locale) ?? [];
  const chosen = settings?.locales?.length ? settings.locales : live.length ? live : ["en-US", "fr-FR"];
  const [busy, setBusy] = useState<"" | "write" | "import">("");
  const [current, setCurrent] = useState<string | null>(null);
  const tried = useRef(false);
  const toggle = (l: string) => void ensureSettings(slug, settings, { locales: chosen.includes(l) ? chosen.filter((x) => x !== l) : [...chosen, l] });
  async function importAll(quiet = false) {
    setBusy("import");
    const res = await post<{ langues?: number; erreurs?: string[] }>({ action: "fiches_import", app: slug });
    setBusy("");
    void devListingsStore.load();
    if (res.error) return void toast.error(res.error);
    if (res.erreurs?.length) toast.warning("Lecture partielle", { description: res.erreurs.join(" · ").slice(0, 300) });
    else if (!quiet) toast(`Fiches lues : ${res.langues ?? 0} langue${(res.langues ?? 0) > 1 ? "s" : ""}`);
  }
  useEffect(() => {
    if (tried.current || listings.length) return;
    tried.current = true;
    queueMicrotask(() => void importAll(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings.length]);
  async function write() {
    setBusy("write");
    const res = await post<{ ok?: string[] }>({ action: "fiche", app: slug, locales: chosen });
    setBusy("");
    if (res.error) return void toast.error(res.error);
    void devListingsStore.load();
    toast(`Fiche réécrite en ${res.ok?.length ?? 0} langue${(res.ok?.length ?? 0) > 1 ? "s" : ""}`, { description: "Relis-la, puis envoie chaque langue." });
  }
  const shown = listings.find((l) => l.locale === current) ?? listings[0];
  return (
    <>
      <Panel
        title="Fiches App Store et Google Play"
        caption={listings[0]?.importe_le ? `Lues sur les stores ${since(listings.map((l) => l.importe_le ?? "").sort().at(-1) ?? "")}. Modifie ici, puis envoie langue par langue.` : "Le QG lit les fiches en ligne. Modifie ici, puis envoie langue par langue."}
        action={<button type="button" onClick={() => void importAll()} disabled={Boolean(busy)} className={btn}><RefreshCw className={cn("size-3.5", busy === "import" && "animate-spin")} aria-hidden /> {busy === "import" ? "Lecture…" : "Relire les stores"}</button>}
      >
        {listings.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {listings.map((l) => (
              <button key={l.locale} type="button" aria-pressed={shown?.locale === l.locale} onClick={() => setCurrent(l.locale)} className={cn("num h-7 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", shown?.locale === l.locale ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>
                {l.locale}{!l.description && !l.play_longue ? " ·" : ""}
              </button>
            ))}
          </div>
        ) : <p className="text-[13px] text-muted-foreground">{busy === "import" ? "Lecture d'App Store Connect et de Google Play…" : "Aucune fiche trouvée sur les stores."}</p>}
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] text-muted-foreground hover:text-foreground">Réécrire avec l&apos;IA, ou ajouter des langues</summary>
          <textarea key={settings?.updated_at ?? "new"} defaultValue={settings?.pitch ?? ""} rows={3} aria-label="Ce que fait l'app" placeholder={`${name} aide… Les fonctionnalités clés, à qui elle s'adresse, l'abonnement…`} onBlur={(e) => e.target.value !== (settings?.pitch ?? "") && void ensureSettings(slug, settings, { pitch: e.target.value })} className={cn(field, "mt-2 w-full py-2")} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[...new Set([...LOCALES, ...live])].map((l) => (
              <button key={l} type="button" aria-pressed={chosen.includes(l)} onClick={() => toggle(l)} className={cn("num h-7 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", chosen.includes(l) ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>{l}</button>
            ))}
          </div>
          <button type="button" onClick={() => void write()} disabled={Boolean(busy) || !chosen.length} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-[13px] font-semibold text-background disabled:opacity-40"><Sparkles className="size-3.5" aria-hidden /> {busy === "write" ? "Rédaction…" : `Réécrire en ${chosen.length} langue${chosen.length > 1 ? "s" : ""}`}</button>
        </details>
      </Panel>
      {shown && <ListingCard key={shown.id} listing={shown} others={listings.map((l) => l.locale).filter((l) => l !== shown.locale)} />}
    </>
  );
}

const ASC_FIELDS: [keyof typeof LIMITS, string, number][] = [["nom", "Nom", 1], ["sous_titre", "Sous-titre", 1], ["mots_cles", "Mots-clés", 2], ["promo", "Texte promotionnel", 3], ["description", "Description", 10], ["nouveautes", "Nouveautés de la version", 3]];
const PLAY_FIELDS: [keyof typeof LIMITS, string, number][] = [["play_titre", "Titre", 1], ["play_courte", "Description courte", 2], ["play_longue", "Description longue", 10]];

function ListingCard({ listing, others }: { listing: DevListing; others: string[] }) {
  const [sending, setSending] = useState<"" | "asc" | "play">("");
  const [ask, setAsk] = useState("");
  const [working, setWorking] = useState<"" | "ia" | "trad">("");
  async function rewrite(consigne?: string) {
    if (!consigne && !window.confirm(`Réécrire toute la fiche ${listing.locale} avec l'IA (à partir du code de l'app et de tes autres fiches) ?`)) return;
    setWorking("ia");
    const r = await post({ action: "fiche_generer", app: listing.app_slug, locale: listing.locale, texte: consigne });
    setWorking("");
    void devListingsStore.load();
    if (r.error) return void toast.error(r.error);
    setAsk("");
    toast(consigne ? "Fiche modifiée" : "Fiche réécrite", { description: "Relis, puis envoie quand c'est bon." });
  }
  async function translate() {
    if (!window.confirm(`Adapter cette fiche ${listing.locale} dans les ${others.length} autres langues ? Leurs fiches actuelles dans le QG seront remplacées (rien n'est envoyé aux stores).`)) return;
    setWorking("trad");
    const r = await post<{ faites?: string[]; erreurs?: string[] }>({ action: "fiche_traduire", app: listing.app_slug, locale: listing.locale, locales: others });
    setWorking("");
    void devListingsStore.load();
    if (r.error) return void toast.error(r.error);
    toast(`${r.faites?.length ?? 0} langues adaptées`, { description: r.erreurs?.length ? `Échecs : ${r.erreurs.join(" · ")}` : undefined });
  }
  async function send(store: "asc" | "play") {
    const label = store === "asc" ? "l'App Store" : "Google Play";
    if (!window.confirm(`Envoyer la fiche ${listing.locale} sur ${label} ?\n\nElle remplace ce qui est sur ${label} pour cette langue.`)) return;
    setSending(store);
    const r = await post<{ fait?: string[]; ignore?: string[]; langue?: string }>({ action: store === "asc" ? "fiche_asc" : "play_fiche", app: listing.app_slug, locale: listing.locale });
    setSending("");
    void devListingsStore.load();
    if (r.error) return void toast.error(`Fiche non envoyée sur ${label}`, { description: r.error });
    toast(`Fiche ${listing.locale} envoyée sur ${label}`, { description: [r.fait?.join(", "), r.ignore?.length ? `Pas envoyé : ${r.ignore.join(" · ")}` : null].filter(Boolean).join(" — ") || undefined, duration: r.ignore?.length ? 10000 : 4000 });
  }
  const box = (title: string, fields: typeof ASC_FIELDS, store: "asc" | "play", sent: string | null | undefined) => (
    <Panel title={<>{title} <span className="num ml-1 font-normal text-muted-foreground">{listing.locale}</span></>} caption={sent ? `Envoyée ${since(sent)}` : undefined}
      action={<button type="button" onClick={() => void send(store)} disabled={Boolean(sending)} className={btnMain}><Rocket className="size-3.5" aria-hidden /> {sending === store ? "Envoi…" : "Envoyer"}</button>}>
      <div className="grid gap-3">
        {fields.map(([k, label, rows]) => {
          const value = (listing[k as keyof DevListing] as string | null | undefined) ?? "";
          const over = value.length > LIMITS[k];
          return (
            <label key={k} className="grid gap-1">
              <span className="flex items-center justify-between text-[12px] text-muted-foreground">
                {label}
                <span className="flex items-center gap-2">
                  <span className={cn("num", over && "font-semibold text-bad")}>{value.length}/{LIMITS[k]}</span>
                  <button type="button" aria-label={`Copier ${label}`} onClick={(e) => { e.preventDefault(); void navigator.clipboard.writeText(value).then(() => toast(`${label} copié`)); }} className="grid size-6 place-items-center rounded-md hover:bg-accent hover:text-foreground"><Copy className="size-3.5" aria-hidden /></button>
                </span>
              </span>
              <textarea key={listing.updated_at} defaultValue={value} rows={rows} onBlur={(e) => e.target.value !== value && void devListingsStore.update(listing.id, { [k]: e.target.value, updated_at: new Date().toISOString() })} className={cn(field, "w-full resize-y py-1.5", over && "border-bad")} />
            </label>
          );
        })}
      </div>
    </Panel>
  );
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-glass p-2 xl:col-span-2">
        <Sparkles className="ml-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask.trim() && !working && void rewrite(ask.trim())} placeholder={`Demande une modif de la fiche ${listing.locale} (ex. : insiste sur les duels, mots-clés plus « quiz »)`} aria-label="Modification demandée" className="h-8 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
        <button type="button" onClick={() => void rewrite(ask.trim())} disabled={!ask.trim() || Boolean(working)} className={btnMain}>{working === "ia" ? "Réécriture…" : "Appliquer"}</button>
        <button type="button" onClick={() => void rewrite()} disabled={Boolean(working)} className={btn}>Tout régénérer</button>
        {others.length > 0 && <button type="button" onClick={() => void translate()} disabled={Boolean(working)} className={btn}>{working === "trad" ? "Adaptation…" : `Adapter dans les ${others.length} autres langues`}</button>}
      </div>
      {box("App Store", ASC_FIELDS, "asc", listing.envoye_asc_le)}
      {box("Google Play", PLAY_FIELDS, "play", listing.envoye_play_le)}
    </div>
  );
}

// --------------------------------------------------------------- rejets Apple
const CAT: Record<string, [string, string]> = {
  fiche: ["Fiche App Store", "bg-muted"], code: ["Code à modifier", "bg-warn-soft text-warn"], reponse: ["Réponse à Apple", "bg-muted"], bizarre: ["À regarder", "bg-bad-soft text-bad"],
};
function Rejections({ slug }: { slug: string }) {
  const all = useRows(devRejectionsStore);
  const list = all.filter((r) => r.app_slug === slug).sort((a, b) => b.recu_le.localeCompare(a.recu_le));
  const orphans = all.filter((r) => !r.app_slug && r.statut === "a_traiter").length;
  const [busy, setBusy] = useState(false);
  async function read() {
    setBusy(true);
    const res = await post<{ lus?: number; erreurs?: string[] }>({ action: "rejets" });
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    void devRejectionsStore.load();
    toast(`${res.lus ?? 0} nouveau${(res.lus ?? 0) > 1 ? "x" : ""} message${(res.lus ?? 0) > 1 ? "s" : ""} d'Apple`, res.erreurs?.length ? { description: res.erreurs[0] } : undefined);
  }
  return (
    <>
      <Panel title="Rejets Apple" caption="L'agent lit les messages d'App Review dans les boîtes branchées et propose la correction. Il ne modifie rien, ne répond pas à Apple et ne resoumet rien." action={<button type="button" onClick={() => void read()} disabled={busy} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden /> Lire les messages</button>}>
        <div className="flex flex-wrap gap-2">
          <Locked label="Corriger la fiche et resoumettre" />
          <Locked label="Corriger le code, rebuild et resoumettre" />
        </div>
        {orphans > 0 && <p className="mt-3 text-[12.5px] text-warn">{orphans} message{orphans > 1 ? "s" : ""} d&apos;Apple sans app reconnue.</p>}
      </Panel>
      {!list.length && <p className="px-1 text-[13px] text-muted-foreground">Aucun rejet pour cette app.</p>}
      {list.map((r) => (
        <Panel key={r.id} title={<span className="flex flex-wrap items-center gap-2">{r.guideline ? `Règle ${r.guideline}` : "Message d'Apple"}{r.version && <span className="num font-normal text-muted-foreground">v{r.version}</span>}{r.categorie && <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", CAT[r.categorie][1])}>{CAT[r.categorie][0]}</span>}</span>} caption={`${shortDate(r.recu_le.slice(0, 10))}${r.confiance !== null ? ` · confiance ${Math.round(r.confiance * 100)} %` : ""}`}
          action={<select value={r.statut} aria-label="Statut" onChange={(e) => void devRejectionsStore.update(r.id, { statut: e.target.value as typeof r.statut })} className="h-8 shrink-0 rounded-lg border border-line bg-transparent px-2 text-[12.5px] outline-none"><option value="a_traiter">À traiter</option><option value="corrige">Corrigé</option><option value="ignore">Ignoré</option></select>}>
          {r.resume && <p className="text-[13.5px]">{r.resume}</p>}
          {r.correction && <div className="mt-3 rounded-xl border border-line bg-glass p-3"><p className="mb-1 text-[11.5px] font-semibold text-muted-foreground uppercase">Correction proposée</p><p className="text-[13px] whitespace-pre-wrap">{r.correction}</p></div>}
          {r.reponse && <div className="mt-2 rounded-xl border border-line bg-glass p-3"><p className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-muted-foreground uppercase">Réponse à Apple <button type="button" onClick={() => void navigator.clipboard.writeText(r.reponse!).then(() => toast("Réponse copiée"))} className="inline-flex items-center gap-1 normal-case hover:text-foreground"><Copy className="size-3" aria-hidden /> Copier</button></p><p className="text-[13px] whitespace-pre-wrap">{r.reponse}</p></div>}
          {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground">Ouvrir le message <ExternalLink className="size-3" aria-hidden /></a>}
        </Panel>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ réglages
function Settings({ slug, settings, repoUrl }: { slug: string; settings: DevAppSettings | undefined; repoUrl: string | null }) {
  const [repos, setRepos] = useState<string[] | null>(null);
  return (
    <Panel title="Réglages" caption="Le dépôt sert à vérifier le code (lecture seule, avec GITHUB_TOKEN dans Vercel).">
      <label className="grid gap-1 text-[12.5px] text-muted-foreground">
        Dépôt GitHub
        <input key={settings?.updated_at ?? "new"} list="dev-repos" defaultValue={settings?.repo ?? repoUrl ?? ""} placeholder="propriétaire/dépôt" aria-label="Dépôt GitHub" onFocus={() => repos === null && void post<{ repos?: string[] }>({ action: "repos" }).then((r) => setRepos(r.repos ?? []))} onBlur={(e) => e.target.value.trim() !== (settings?.repo ?? "") && void ensureSettings(slug, settings, { repo: e.target.value.trim() || null })} className={cn(field, "h-9 max-w-md text-foreground")} />
        <datalist id="dev-repos">{repos?.map((r) => <option key={r} value={r} />)}</datalist>
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <Locked label="Fiche App Store automatique" />
        <Locked label="Rejets : correction et resoumission automatiques" />
      </div>
      <button type="button" onClick={() => void ensureSettings(slug, settings, { archived: !settings?.archived })} className="mt-4 inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12.5px] font-medium hover:border-line-strong">{settings?.archived ? "Désarchiver l'app" : "Archiver l'app"}</button>
    </Panel>
  );
}
