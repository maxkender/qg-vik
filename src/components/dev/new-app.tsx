"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { useMe } from "@/components/session-provider";
import { NEW_APP_CHECKLIST } from "@/lib/apps/checklist";
import { appsStore, devProjectsStore } from "@/lib/data";
import { LOCALES, type Monetisation } from "@/lib/dev/types";
import { createItem } from "@/lib/items";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";

const field = "min-w-0 rounded-lg border border-line bg-glass px-3 text-[13.5px] outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong";
const slugOf = (name: string) => name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const price = (v: string) => (v.trim() ? Number(v.replace(",", ".")) || null : null);

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="glass grid gap-3 rounded-2xl p-5 md:grid-cols-[180px_minmax(0,1fr)]">
      <h2 className="flex items-baseline gap-2 text-[14px] font-semibold"><span className="num text-[12px] text-muted-foreground">{n}</span>{title}</h2>
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </section>
  );
}
function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex w-fit rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn("h-[28px] rounded-[7px] px-3 text-[12.5px] font-medium transition-colors duration-100", value === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}
    </div>
  );
}

/** Nouvelle app : l'idée, les fonctionnalités et le modèle économique. Le QG génère le reste. */
export function NewApp() {
  const me = useMe();
  const router = useRouter();
  const apps = useRows(appsStore);
  const [name, setName] = useState("");
  const [idee, setIdee] = useState("");
  const [features, setFeatures] = useState("");
  const [cible, setCible] = useState("");
  const [pays, setPays] = useState("US, GB, FR, DE");
  const [stack, setStack] = useState<"expo" | "swift">("expo");
  const [essai, setEssai] = useState(3);
  const [paywall, setPaywall] = useState<"dur" | "souple">("dur");
  const [devise, setDevise] = useState("USD");
  const [hebdo, setHebdo] = useState("6.99");
  const [mensuel, setMensuel] = useState("");
  const [annuel, setAnnuel] = useState("39.99");
  const [locales, setLocales] = useState<string[]>(["en-US", "fr-FR", "es-ES", "de-DE"]);
  const [busy, setBusy] = useState(false);
  const slug = slugOf(name);
  const taken = apps.some((a) => a.slug === slug);
  const list = features.split("\n").map((f) => f.replace(/^[-•*\d.)\s]+/, "").trim()).filter(Boolean);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !slug || taken) return;
    if (idee.trim().length < 20) return void toast.error("Décris l'idée en une ou deux phrases.");
    if (!list.length) return void toast.error("Ajoute au moins une fonctionnalité.");
    const m: Monetisation = { essai_jours: essai, hebdo: price(hebdo), mensuel: price(mensuel), annuel: price(annuel), paywall, devise };
    if (!m.hebdo && !m.mensuel && !m.annuel) return void toast.error("Mets au moins un prix.");
    setBusy(true);
    const ok = await appsStore.insert({
      slug, name: name.trim(), color: null, sort_order: Math.max(0, ...apps.map((a) => a.sort_order)) + 1, active: true, phase: "preparation",
      bundle_id: null, revenuecat_project_id: null, store_url: null, repo_url: null, notion_url: null, slack_channel: null, os_application_id: null, launch_date: null,
      pays_cibles: pays.toUpperCase().split(/[\s,;]+/).filter((c) => /^[A-Z]{2}$/.test(c)), owner: "both", logo_url: null,
    });
    if (!ok) { setBusy(false); return void toast.error("App non créée"); }
    await devProjectsStore.insert({
      app_slug: slug, idee: idee.trim(), fonctionnalites: list, cible: cible.trim() || null, pays: pays.toUpperCase().split(/[\s,;]+/).filter((c) => /^[A-Z]{2}$/.test(c)),
      stack, monetisation: m, locales, spec: null, statut: "generation", erreur: null, generated_at: null, created_by: me.short, updated_at: new Date().toISOString(),
    });
    NEW_APP_CHECKLIST.forEach((t, i) => createItem({ title: t.title(name.trim()), owner: t.owner, category: t.category, bucket: "inbox", app_slug: slug, created_by: me.id, sort_order: Date.now() + i }));
    // La génération tourne côté serveur (1 à 2 minutes) ; la page du projet suit son avancement en temps réel.
    void fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "projet", app: slug }) })
      .then((r) => r.json()).then((r: { error?: string; echecs?: number }) => {
        if (r.error) toast.error(`${name.trim()} : génération échouée`, { description: r.error });
        else toast(`${name.trim()} est prête`, { description: r.echecs ? `${r.echecs} élément(s) à relancer.` : "Spec, fiche App Store et identité générées." });
        void devProjectsStore.load();
      }).catch(() => toast.error("Réseau indisponible."));
    router.push(`/developpement/${slug}?onglet=lancement`);
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ViewHeader eyebrow={<Link href="/developpement" className="inline-flex items-center gap-0.5 hover:text-foreground"><ChevronLeft className="size-3.5" aria-hidden /> Développement</Link>} title="Nouvelle app" />
      <form onSubmit={(e) => void submit(e)} className="mx-auto flex max-w-4xl flex-col gap-3 px-4 pb-24 md:px-6">
        <Section n={1} title="L'app">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom" aria-label="Nom" className={cn(field, "h-10 text-[15px] font-semibold")} />
            <input value={slug} readOnly aria-label="Identifiant" className={cn(field, "num h-10 text-muted-foreground", taken && "border-bad text-bad")} />
          </div>
          {taken && <p className="text-[12.5px] text-bad">Cette app existe déjà.</p>}
          <textarea required value={idee} onChange={(e) => setIdee(e.target.value)} rows={3} placeholder="L'idée : ce que fait l'app, le problème qu'elle règle, ce qui la rend addictive." aria-label="Idée" className={cn(field, "resize-y py-2")} />
          <input value={cible} onChange={(e) => setCible(e.target.value)} placeholder="Cible (ex. étudiants 18-25 ans qui veulent se cultiver)" aria-label="Cible" className={cn(field, "h-9")} />
        </Section>
        <Section n={2} title="Fonctionnalités">
          <textarea value={features} onChange={(e) => setFeatures(e.target.value)} rows={6} placeholder={"Une par ligne\nQuiz quotidien de 5 minutes\nSérie de jours (streak)\nWidget écran d'accueil"} aria-label="Fonctionnalités" className={cn(field, "resize-y py-2")} />
          <p className="num text-[12px] text-muted-foreground">{list.length} fonctionnalité{list.length > 1 ? "s" : ""}</p>
        </Section>
        <Section n={3} title="Argent">
          <div className="flex flex-wrap items-center gap-3">
            <Seg label="Essai gratuit" value={essai} onChange={setEssai} options={[[0, "Sans essai"], [3, "Essai 3 j"], [7, "Essai 7 j"]]} />
            <Seg label="Paywall" value={paywall} onChange={setPaywall} options={[["dur", "Paywall dur"], ["souple", "Paywall souple"]]} />
            <Seg label="Devise" value={devise} onChange={setDevise} options={[["USD", "$"], ["EUR", "€"]]} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([["Semaine", hebdo, setHebdo], ["Mois", mensuel, setMensuel], ["An", annuel, setAnnuel]] as const).map(([l, v, set]) => (
              <label key={l} className="grid gap-1 text-[12px] text-muted-foreground">{l}<input value={v} onChange={(e) => set(e.target.value)} inputMode="decimal" placeholder="—" className={cn(field, "num h-9 text-foreground")} /></label>
            ))}
          </div>
        </Section>
        <Section n={4} title="Lancement">
          <Seg label="Stack" value={stack} onChange={setStack} options={[["expo", "Expo / Rork"], ["swift", "Swift"]]} />
          <input value={pays} onChange={(e) => setPays(e.target.value)} placeholder="Pays (US, FR…)" aria-label="Pays" className={cn(field, "num h-9")} />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Langues">
            {LOCALES.map((l) => (
              <button key={l} type="button" aria-pressed={locales.includes(l)} onClick={() => setLocales((x) => (x.includes(l) ? x.filter((y) => y !== l) : [...x, l]))} className={cn("num h-7 rounded-md border px-2 text-[12px] transition-colors duration-100", locales.includes(l) ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>{l}</button>
            ))}
          </div>
        </Section>
        <div className="flex items-center justify-end gap-3 pt-1">
          <p className="text-[12.5px] text-muted-foreground">Spec, onboarding, paywall, RevenueCat, App Store, fiche et icônes</p>
          <button type="submit" disabled={busy || !name.trim() || taken} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-foreground px-4 text-[14px] font-semibold text-background disabled:opacity-50">
            <Sparkles className="size-4" aria-hidden /> {busy ? "Création…" : "Tout générer"}
          </button>
        </div>
      </form>
    </div>
  );
}
