"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Download, ExternalLink, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { devIconsStore, devListingsStore, devProjectsStore } from "@/lib/data";
import type { DevAppSettings } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const copy = (text: string, label = "Copié") => void navigator.clipboard.writeText(text).then(() => toast(label));

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <button type="button" onClick={() => copy(value, `${label} copié`)} className="group/f flex min-w-0 items-baseline justify-between gap-3 rounded-md px-1.5 py-1 text-left hover:bg-accent">
      <span className="shrink-0 text-[12px] text-muted-foreground">{label}</span>
      <span className="num flex min-w-0 items-center gap-1 truncate text-[12.5px]">{value}<Copy className="size-3 shrink-0 opacity-0 group-hover/f:opacity-60" aria-hidden /></span>
    </button>
  );
}

function Step({ n, done, title, children, action }: { n: number; done: boolean | null; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex gap-3 border-b border-line py-3 last:border-0">
      <span className={cn("num mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold", done ? "bg-good text-white" : done === false ? "border border-line-strong text-muted-foreground" : "bg-muted text-muted-foreground")}>
        {done ? <Check className="size-3.5" aria-hidden /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13.5px] font-medium">{title}</p>
          {action}
        </div>
        {children && <div className="mt-1.5 text-[12.5px] text-muted-foreground">{children}</div>}
      </div>
    </li>
  );
}
const Locked = ({ label }: { label: string }) => (
  <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-muted-foreground"><Lock className="size-3" aria-hidden /> {label} <span className="rounded bg-muted px-1 text-[10.5px] font-semibold">désactivé</span></span>
);
// eslint-disable-next-line @next/next/no-img-element
const Thumb = ({ url }: { url: string }) => <img src={url} alt="" className="size-8 rounded-[7px]" />;
const linkBtn = "inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium hover:border-line-strong";

export function Project({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const project = useRows(devProjectsStore).find((p) => p.app_slug === app.slug);
  const icons = useRows(devIconsStore).filter((i) => i.app_slug === app.slug);
  const listings = useRows(devListingsStore).filter((l) => l.app_slug === app.slug);
  const [busy, setBusy] = useState(false);

  async function regenerate() {
    setBusy(true);
    await devProjectsStore.update(app.slug, { statut: "generation", erreur: null });
    const r = await fetch("/api/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "projet", app: app.slug }) }).then((x) => x.json()).catch(() => ({ error: "Réseau indisponible." }));
    setBusy(false);
    void devProjectsStore.load();
    void devListingsStore.load();
    void devIconsStore.load();
    if (r.error) toast.error(r.error);
    else toast("Projet régénéré");
  }

  if (!project) {
    return (
      <Panel title="Projet">
        <p className="text-[13px] text-muted-foreground">Cette app n&apos;a pas été créée avec l&apos;assistant. <Link href="/developpement/nouvelle" className="font-medium text-foreground underline underline-offset-2">Lancer une nouvelle app</Link></p>
      </Panel>
    );
  }
  const spec = project.spec;
  const generating = project.statut === "generation" || busy;
  const checks = settings?.scan?.checks;
  const chosen = icons.find((i) => i.chosen) ?? icons[0];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-4">
        {generating && (
          <div className="glass flex items-center gap-3 rounded-2xl p-4 text-[13.5px]">
            <RefreshCw className="size-4 animate-spin text-now" aria-hidden />
            <span><span className="font-medium">Génération en cours.</span> <span className="text-muted-foreground">Spec, fiche App Store dans {project.locales.length || 1} langue{project.locales.length > 1 ? "s" : ""} et 4 icônes. Une à deux minutes.</span></span>
          </div>
        )}
        {project.statut === "erreur" && (
          <div className="flex items-center gap-3 rounded-2xl bg-bad-soft p-4 text-[13px] text-bad">
            <AlertTriangle className="size-4 shrink-0" aria-hidden /> <span className="flex-1">{project.erreur}</span>
            <button type="button" onClick={() => void regenerate()} className="font-semibold underline underline-offset-2">Relancer</button>
          </div>
        )}
        {spec && (
          <>
            <Panel title="L'app" action={<button type="button" disabled={generating} onClick={() => { if (window.confirm("Régénérer la spec, la fiche et des icônes ?")) void regenerate(); }} className={linkBtn}><RefreshCw className="size-3" aria-hidden /> Régénérer</button>}>
              <p className="text-[15px] font-medium">{spec.promesse}</p>
              <p className="mt-2 text-[13px] text-muted-foreground">{spec.resume}</p>
              <p className="mt-2 text-[12.5px]"><span className="text-muted-foreground">Cible · </span>{spec.cible}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">{project.fonctionnalites.map((f) => <span key={f} className="rounded-md bg-muted px-2 py-0.5 text-[12px]">{f}</span>)}</div>
            </Panel>
            <Panel title={<span>Onboarding <span className="num text-muted-foreground">{spec.onboarding.length}</span></span>}>
              <div className="flex snap-x gap-2.5 overflow-x-auto pb-1">
                {[...spec.onboarding.map((o) => ({ ...o, paywall: false })), { titre: spec.paywall.titre, contenu: spec.paywall.sous_titre, but: "conversion", paywall: true }].map((o, i) => (
                  <div key={i} className={cn("flex w-[170px] shrink-0 snap-start flex-col gap-1.5 rounded-[22px] border p-3", o.paywall ? "border-now bg-now/5" : "border-line bg-glass")} style={{ aspectRatio: "9 / 17" }}>
                    <span className="num text-[10.5px] text-muted-foreground">{o.paywall ? "Paywall" : `${i + 1}`}</span>
                    <p className="text-[13px] leading-snug font-semibold">{o.titre}</p>
                    <p className="line-clamp-6 text-[11.5px] text-muted-foreground">{o.contenu}</p>
                    {o.paywall ? (
                      <div className="mt-auto flex flex-col gap-1">
                        {spec.paywall.avantages.slice(0, 3).map((a) => <span key={a} className="flex gap-1 text-[10.5px]"><Check className="size-3 shrink-0 text-good" aria-hidden />{a}</span>)}
                        <span className="mt-1 rounded-lg bg-foreground py-1.5 text-center text-[11px] font-semibold text-background">{spec.paywall.cta}</span>
                        <span className="text-center text-[9.5px] text-muted-foreground">{spec.paywall.essai}</span>
                      </div>
                    ) : <p className="mt-auto text-[10.5px] text-faint">{o.but}</p>}
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title={<span>Écrans <span className="num text-muted-foreground">{spec.ecrans.length}</span></span>}>
              <ol className="grid gap-2 sm:grid-cols-2">
                {spec.ecrans.map((e, i) => (
                  <li key={i} className="rounded-xl border border-line p-3">
                    <p className="text-[13px] font-semibold"><span className="num mr-1.5 text-muted-foreground">{i + 1}</span>{e.nom}</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">{e.role}</p>
                    <p className="mt-1.5 text-[12px]">{e.contenu}</p>
                  </li>
                ))}
              </ol>
            </Panel>
            <div className="grid gap-4 md:grid-cols-2">
              <Panel title="Risques de rejet Apple"><ul className="flex flex-col gap-1.5 text-[12.5px]">{spec.risques_review.map((r) => <li key={r} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />{r}</li>)}</ul></Panel>
              <Panel title="Événements à suivre"><div className="flex flex-wrap gap-1.5">{spec.evenements.map((e) => <span key={e} className="num rounded-md bg-muted px-1.5 py-0.5 text-[11.5px]">{e}</span>)}</div></Panel>
            </div>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Panel title="Lancement">
          <ol>
            <Step n={1} done={Boolean(spec)} title="Spec et brief de build" action={spec && (
              <span className="flex gap-1.5">
                <button type="button" onClick={() => copy(spec.build_prompt, "Brief copié : colle-le dans Rork ou Claude Code")} className={linkBtn}><Copy className="size-3" aria-hidden /> Copier</button>
                <button type="button" onClick={() => { const url = URL.createObjectURL(new Blob([spec.build_prompt], { type: "text/markdown" })); Object.assign(document.createElement("a"), { href: url, download: `${app.slug}-BUILD.md` }).click(); setTimeout(() => URL.revokeObjectURL(url), 3000); }} className={linkBtn}><Download className="size-3" aria-hidden /> BUILD.md</button>
              </span>
            )}>Tout ce qu&apos;il faut pour coder l&apos;app, standards Vik compris.</Step>
            <Step n={2} done={icons.length > 0} title="Identité visuelle" action={<Link href={`/developpement/${app.slug}?onglet=identite`} className={linkBtn}>{chosen ? "Voir" : "Générer"}</Link>}>
              {chosen ? <span className="flex items-center gap-2"><Thumb url={chosen.url} />{icons.length} icône{icons.length > 1 ? "s" : ""}</span> : "Icône, palette, noms."}
            </Step>
            <Step n={3} done={listings.length > 0} title="Fiches App Store et Google Play" action={<Link href={`/developpement/${app.slug}?onglet=stores`} className={linkBtn}>Voir</Link>}>
              {listings.length ? `${listings.length} langue${listings.length > 1 ? "s" : ""} : ${listings.map((l) => l.locale).join(", ")}` : "Pas encore écrite."}
            </Step>
            <Step n={4} done={Boolean(settings?.repo)} title="Dépôt du code" action={settings?.repo ? <a href={`https://github.com/${settings.repo}`} target="_blank" rel="noreferrer" className={linkBtn}>{settings.repo.split("/")[1]} <ExternalLink className="size-3" aria-hidden /></a> : <Locked label="Créer depuis le modèle" />}>
              {settings?.repo ? "Relié : la checklist lit le code." : <>Crée le dépôt, puis renseigne-le dans <Link href={`/developpement/${app.slug}?onglet=reglages`} className="underline underline-offset-2">Réglages</Link>.</>}
            </Step>
            {spec && (
              <Step n={5} done={settings?.scan?.asc ? true : false} title="App Store Connect" action={<a href="https://appstoreconnect.apple.com/apps" target="_blank" rel="noreferrer" className={linkBtn}>Ouvrir <ExternalLink className="size-3" aria-hidden /></a>}>
                <p className="mb-1">Apple ne permet pas de créer une app par API : 2 minutes à la main avec ces valeurs (un clic copie).</p>
                <div className="grid">
                  <Field label="Nom" value={spec.asc.nom} />
                  <Field label="Sous-titre" value={spec.asc.sous_titre} />
                  <Field label="Bundle ID" value={spec.asc.bundle_id} />
                  <Field label="SKU" value={spec.asc.sku} />
                  <Field label="Catégorie" value={[spec.asc.categorie, spec.asc.categorie_2].filter(Boolean).join(" · ")} />
                  <Field label="Âge" value={spec.asc.age} />
                  <Field label="Mots-clés" value={spec.asc.mots_cles} />
                </div>
              </Step>
            )}
            {spec && (
              <Step n={6} done={checks?.qg_revenuecat?.ok ?? null} title="RevenueCat" action={<Locked label="Créer les produits" />}>
                <div className="grid">
                  <Field label="Entitlement" value={spec.revenuecat.entitlement} />
                  <Field label="Offering" value={spec.revenuecat.offering} />
                  {spec.revenuecat.produits.map((p) => <Field key={p.id} label={`${p.type === "weekly" ? "Semaine" : p.type === "monthly" ? "Mois" : "An"} · ${p.prix} ${project.monetisation.devise}${p.essai_jours ? ` · essai ${p.essai_jours} j` : ""}`} value={p.id} />)}
                </div>
                <p className="mt-1">Puis la clé dans Vercel : <button type="button" onClick={() => copy(`REVENUECAT_KEY_${app.slug.toUpperCase()}`)} className="num text-foreground underline underline-offset-2">REVENUECAT_KEY_{app.slug.toUpperCase()}</button></p>
              </Step>
            )}
            <Step n={7} done={null} title="Validation Apple" action={<Link href={`/developpement/${app.slug}?onglet=validation`} className={linkBtn}>Voir</Link>}>Le QG vérifie le code et App Store Connect.</Step>
          </ol>
        </Panel>
      </div>
    </div>
  );
}
