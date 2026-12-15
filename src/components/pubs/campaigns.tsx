"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { useMe } from "@/components/session-provider";
import { useFormats } from "@/components/pubs/library";
import { money } from "@/components/pubs/pilotage";
import { adsAccountsStore, adsAdsStore, adsCreasStore, adsDailyStore, adsPlansStore, adsSetupStore, appsStore } from "@/lib/data";
import { int } from "@/lib/format";
import { newId, useRows } from "@/lib/store";
import type { AdsFormat, AdsPlan } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const PAYS = ["FR", "US", "GB", "DE", "ES", "IT", "BR", "CA", "AU", "BE", "NL"];
const OBJ: Record<AdsPlan["objectif"], string> = { installs: "Installations", essais: "Essais", achats: "Achats" };
const STATUT: Record<AdsPlan["statut"], [string, string]> = { brouillon: ["Brouillon", "bg-muted text-muted-foreground"], prete: ["Prête", "bg-info-soft text-info"], lancee: ["Lancée", "bg-now-soft text-now"], terminee: ["Terminée", "bg-good-soft text-good"] };
const ETAPES: [string, string][] = [
  ["mesure", "Mesure prête (SDK, événements, RevenueCat ↔ Meta)"],
  ["creas", "Créas exportées en 9:16 et 4:5, sous-titrées"],
  ["campagne", "Campagne « Promotion d'app » créée avec le nom ci-dessus"],
  ["ensembles", "Ensembles créés : ciblage large, placements Advantage+"],
  ["pubs", "Pubs ajoutées avec leurs noms"],
  ["budget", "Budget et événement d'optimisation réglés"],
  ["lance", "Publiée, rendez-vous dans 3 jours pour le verdict"],
];
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const code = (v: string) => v.toUpperCase().normalize("NFD").replace(/[^A-Z0-9]+/g, "").slice(0, 12);

/** La structure à créer dans le Gestionnaire de pubs : un ensemble par format, ses pubs, ses noms. */
function structure(plan: AdsPlan, appName: string, formats: AdsFormat[], creas: { id: string; titre: string; style?: string | null; langue?: string | null }[]) {
  const pays = plan.pays.length ? plan.pays.join("-") : "WW";
  const fmts = plan.formats.map((id) => formats.find((f) => f.id === id)).filter((f): f is AdsFormat => Boolean(f));
  const groups = (fmts.length ? fmts : [null]).map((f) => {
    const pubs = creas.filter((c) => plan.creas.includes(c.id) && (!f || c.style === f.nom || (!fmts.some((x) => x.nom === c.style) && f === fmts[0])));
    return {
      nom: `${code(appName)}_${pays}_${f ? code(f.nom) : "BROAD"}_V1`,
      format: f?.nom ?? "Toutes les créas",
      pubs: pubs.map((c, i) => `${f ? code(f.nom) : "CREA"}_${code(c.titre).slice(0, 10) || i + 1}_${(c.langue ?? "FR").toUpperCase()}_V1`),
    };
  });
  const perGroup = plan.budget_jour ? plan.budget_jour / groups.length : null;
  return { groups, perGroup };
}

export function Campaigns({ slug, onCoach }: { slug: string; onCoach: (q: string, plan: AdsPlan | null) => void }) {
  const me = useMe();
  const plans = useRows(adsPlansStore).filter((p) => p.app_slug === slug).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const app = useRows(appsStore).find((a) => a.slug === slug);
  const [open, setOpen] = useState<string | null>(null);
  function create() {
    const now = new Date().toISOString();
    const d = now.slice(2, 10).replace(/-/g, "");
    const id = newId();
    void adsPlansStore.insert({ id, app_slug: slug, nom: `${code(app?.name ?? slug)}_FR_TEST_INSTALLS_${d}`, objectif: "installs", phase: "test", pays: ["FR"], budget_jour: 30, formats: [], creas: [], etapes: {}, notes: null, statut: "brouillon", created_by: me.short, created_at: now, updated_at: now });
    setOpen(id);
  }
  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={create} className={btnMain}><Plus className="size-3.5" aria-hidden /> Nouvelle campagne</button>
        <button type="button" onClick={() => onCoach("Aide-moi à préparer la prochaine campagne pour cette app : phase, budget, formats et créas à tester.", null)} className={btn}><Sparkles className="size-3.5" aria-hidden /> Demander au coach</button>
      </div>
      {!plans.length && <p className="text-[13px] text-muted-foreground">Aucune campagne préparée.</p>}
      {plans.map((p) => <PlanCard key={p.id} plan={p} appName={app?.name ?? slug} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} onCoach={onCoach} />)}
    </>
  );
}

function PlanCard({ plan, appName, open, onToggle, onCoach }: { plan: AdsPlan; appName: string; open: boolean; onToggle: () => void; onCoach: (q: string, plan: AdsPlan) => void }) {
  const formats = useFormats();
  const creas = useRows(adsCreasStore).filter((c) => c.app_slug === plan.app_slug && c.statut !== "coupee" && !c.parent_id);
  const account = useRows(adsAccountsStore).find((a) => a.app_slug === plan.app_slug);
  const setup = useRows(adsSetupStore).filter((s) => s.app_slug === plan.app_slug);
  const ads = useRows(adsAdsStore).filter((a) => a.app_slug === plan.app_slug && a.campagne === plan.nom);
  const daily = useRows(adsDailyStore);
  const set = (patch: Partial<AdsPlan>) => void adsPlansStore.update(plan.id, { ...patch, updated_at: new Date().toISOString() });
  const { groups, perGroup } = useMemo(() => structure(plan, appName, formats, creas), [plan, appName, formats, creas]);
  const res = useMemo(() => {
    const ids = new Set(ads.map((a) => a.id));
    return daily.filter((d) => ids.has(d.ad_id)).reduce((s, d) => ({ spend: s.spend + Number(d.spend), installs: s.installs + d.installs, essais: s.essais + d.essais, revenus: s.revenus + Number(d.revenus) }), { spend: 0, installs: 0, essais: 0, revenus: 0 });
  }, [ads, daily]);
  const devise = account?.devise ?? "EUR";
  const mesureOk = setup.filter((s) => s.ok).length;
  const done = ETAPES.filter(([k]) => plan.etapes[k]).length;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const names = [plan.nom, ...groups.flatMap((g) => [g.nom, ...g.pubs.map((p) => `  ${p}`)])].join("\n");

  return (
    <article className="flex flex-col rounded-xl border border-line bg-card">
      <button type="button" onClick={onToggle} className="flex items-center gap-2.5 px-3.5 py-3 text-left">
        <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", STATUT[plan.statut][1])}>{STATUT[plan.statut][0]}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold">{plan.nom}</span>
        {ads.length > 0 && <span className="font-mono text-[12px] text-muted-foreground">{money(res.spend, devise)} · {int(res.installs)} installs · ROAS {res.spend ? (res.revenus / res.spend).toFixed(2) : "–"}</span>}
        <span className="font-mono text-[11.5px] text-muted-foreground">{done}/{ETAPES.length}</span>
      </button>
      {open && (
        <div className="grid gap-4 border-t border-line p-3.5 lg:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-[11.5px] font-medium text-muted-foreground">Nom de la campagne
              <input key={plan.nom} defaultValue={plan.nom} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== plan.nom && set({ nom: e.target.value.trim() })} className={cn(field, "h-8 font-mono text-[12.5px] text-foreground")} />
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[72px] text-[11.5px] font-medium text-muted-foreground">Phase</span>
              {(["test", "scale"] as const).map((v) => <button key={v} type="button" className={chip(plan.phase === v)} onClick={() => set({ phase: v })}>{v === "test" ? "Test" : "Scale"}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[72px] text-[11.5px] font-medium text-muted-foreground">Optimiser</span>
              {(Object.keys(OBJ) as AdsPlan["objectif"][]).map((v) => <button key={v} type="button" className={chip(plan.objectif === v)} onClick={() => set({ objectif: v })}>{OBJ[v]}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[72px] text-[11.5px] font-medium text-muted-foreground">Pays</span>
              {PAYS.map((v) => <button key={v} type="button" className={chip(plan.pays.includes(v))} onClick={() => set({ pays: toggle(plan.pays, v) })}>{v}</button>)}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-[72px] text-[11.5px] font-medium text-muted-foreground">Budget / j</span>
              <input type="number" min={1} key={String(plan.budget_jour)} defaultValue={plan.budget_jour ?? ""} onBlur={(e) => set({ budget_jour: Number(e.target.value) || null })} className={cn(field, "h-8 w-24 font-mono")} />
              <span className="text-[12px] text-muted-foreground">{devise === "USD" ? "$" : "€"}{perGroup ? ` · ${money(perGroup, devise)} par ensemble` : ""}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[72px] text-[11.5px] font-medium text-muted-foreground">Formats</span>
              {formats.map((f) => <button key={f.id} type="button" className={chip(plan.formats.includes(f.id))} onClick={() => set({ formats: toggle(plan.formats, f.id) })}>{f.nom}</button>)}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11.5px] font-medium text-muted-foreground">Créas ({plan.creas.length})</span>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {creas.map((c) => <button key={c.id} type="button" className={chip(plan.creas.includes(c.id))} onClick={() => set({ creas: toggle(plan.creas, c.id) })}>{c.titre}{c.style ? <span className="opacity-60"> · {c.style}</span> : null}</button>)}
                {!creas.length && <span className="text-[12px] text-muted-foreground">Aucune créa dans l&apos;onglet Créas.</span>}
              </div>
            </div>
            <textarea defaultValue={plan.notes ?? ""} onBlur={(e) => e.target.value !== (plan.notes ?? "") && set({ notes: e.target.value || null })} rows={2} placeholder="Notes" aria-label="Notes" className={cn(field, "h-auto resize-none py-1.5 text-[12.5px]")} />
          </div>

          <div className="flex flex-col gap-3">
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="flex-1 text-[12px] font-semibold">À créer dans le Gestionnaire</span>
                <button type="button" onClick={() => void navigator.clipboard.writeText(names).then(() => toast("Noms copiés"))} className={cn(btn, "h-7 px-2 text-[12px]")}><Copy className="size-3" aria-hidden /> Copier les noms</button>
              </div>
              <p className="font-mono text-[12px] font-semibold">{plan.nom}</p>
              <p className="mb-1.5 text-[11.5px] text-muted-foreground">Promotion d&apos;app · optimisation {OBJ[plan.objectif].toLowerCase()} · {plan.phase === "test" ? "budget par ensemble" : "Advantage+, budget de campagne, +20 % / 48 h max"}</p>
              {groups.map((g) => (
                <div key={g.nom} className="mt-1.5 border-l-2 border-line-strong pl-2.5">
                  <p className="font-mono text-[12px]">{g.nom} <span className="font-sans text-muted-foreground">· {g.format}{perGroup ? ` · ${money(perGroup, devise)}/j` : ""} · large</span></p>
                  {g.pubs.length ? g.pubs.map((p) => <p key={p} className="pl-3 font-mono text-[11.5px] text-muted-foreground">{p}</p>) : <p className="pl-3 text-[11.5px] text-warn">Ajoute 3 à 5 créas de ce format</p>}
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-1">
              {ETAPES.map(([k, label]) => (
                <button key={k} type="button" onClick={() => set({ etapes: { ...plan.etapes, [k]: !plan.etapes[k] } })} className="flex items-center gap-2 rounded-md px-1 py-1 text-left text-[12.5px] hover:bg-accent">
                  <span className={cn("grid size-4 shrink-0 place-items-center rounded border", plan.etapes[k] ? "border-good bg-good text-background" : "border-line-strong")}>{plan.etapes[k] && <Check className="size-3" />}</span>
                  <span className={cn(plan.etapes[k] && "text-muted-foreground line-through")}>{label}{k === "mesure" ? <span className="font-mono text-muted-foreground"> · {mesureOk}/5 dans Pilotage</span> : null}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <select value={plan.statut} onChange={(e) => set({ statut: e.target.value as AdsPlan["statut"] })} aria-label="Statut" className={cn(field, "h-8 text-[12.5px]")}>
                {(Object.keys(STATUT) as AdsPlan["statut"][]).map((k) => <option key={k} value={k}>{STATUT[k][0]}</option>)}
              </select>
              {account && <a href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${account.account_id.replace(/^act_/, "")}`} target="_blank" rel="noreferrer" className={cn(btn, "h-8")}><ExternalLink className="size-3.5" aria-hidden /> Gestionnaire de pubs</a>}
              <button type="button" onClick={() => onCoach("Vérifie ce plan de campagne et dis-moi ce que tu changerais avant que je le lance.", plan)} className={cn(btn, "h-8")}><Sparkles className="size-3.5" aria-hidden /> Vérifier avec le coach</button>
              <button type="button" onClick={() => { void confirmer("Supprimer ce plan ?").then((ok) => { if (ok) void adsPlansStore.remove(plan.id); }); }} className="ml-auto text-muted-foreground hover:text-bad" aria-label="Supprimer"><Trash2 className="size-4" /></button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
