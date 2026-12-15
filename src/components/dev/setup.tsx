"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { btn, btnMain, post } from "@/components/dev/ui";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

type State = {
  nom: string; bundle: string | null; sku: string; langue: string; categorie: string | null; confidentialite: string;
  produits: { id: string; type: string; prix: number; essai_jours: number }[];
  bundle_cree: boolean | null; asc: { id: string; account: string } | null; abonnements: string[]; play: boolean | null; erreurs: string[];
};

const Copyable = ({ label, value }: { label: string; value: string | null }) => (
  <div className="flex items-center gap-2 text-[12.5px]">
    <span className="w-36 shrink-0 text-muted-foreground">{label}</span>
    <span className="num min-w-0 flex-1 truncate">{value ?? "—"}</span>
    {value && <button type="button" aria-label={`Copier ${label}`} onClick={() => void navigator.clipboard.writeText(value).then(() => toast(`${label} copié`))} className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><Copy className="size-3.5" aria-hidden /></button>}
  </div>
);

function Step({ n, done, title, children }: { n: number; done: boolean | null; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3 py-3">
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold", done ? "bg-good text-white" : "border border-line-strong text-muted-foreground")}>{done ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : n}</span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13.5px] font-medium", done && "text-muted-foreground")}>{title}</p>
        {!done && children && <div className="mt-2 flex flex-col gap-1.5">{children}</div>}
      </div>
    </li>
  );
}

/** Mise en place d'une nouvelle app chez Apple et Google : ce que l'API permet sur un clic, le reste prérempli à copier. */
export function StoresSetup({ slug }: { slug: string }) {
  const [s, setS] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<"" | "load" | "bundle" | "asc">("load");
  useEffect(() => {
    let alive = true;
    void post<State>({ action: "setup_etat", app: slug }).then((r) => {
      if (!alive) return;
      setBusy("");
      if (r.error) setError(r.error);
      else { setError(null); setS(r); }
    });
    return () => { alive = false; };
  }, [slug, tick]);
  const reload = () => { setBusy("load"); setTick((t) => t + 1); };

  async function run(action: "setup_bundle" | "setup_asc", label: string, confirm: string) {
    if (!(await confirmer(confirm))) return;
    setBusy(action === "setup_bundle" ? "bundle" : "asc");
    const r = await post<{ fait?: string[]; erreurs?: string[] }>({ action, app: slug });
    setBusy("");
    if (r.error) toast.error(`${label} : bloqué`, { description: r.error });
    else if (r.erreurs?.length) toast.warning(`${label} : en partie`, { description: [r.fait?.length ? `Fait : ${r.fait.join(", ")}` : null, ...r.erreurs].filter(Boolean).join(" · "), duration: 15000 });
    else toast(label, { description: r.fait?.join(", ") });
    reload();
  }

  const subsDone = Boolean(s && s.produits.length && s.produits.every((p) => s.abonnements.includes(p.id)));
  return (
    <Panel title="Mise en place des stores" caption="Ce que les API permettent se fait ici sur ton clic ; le reste est prérempli, à copier." action={<button type="button" onClick={reload} disabled={Boolean(busy)} aria-label="Revérifier" className="grid size-8 place-items-center rounded-lg border border-line hover:border-line-strong disabled:opacity-50"><RefreshCw className={cn("size-3.5", busy === "load" && "animate-spin")} aria-hidden /></button>}>
      {error && <p className="text-[12.5px] text-warn">{error}</p>}
      {s && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">Apple</p>
            <ol className="divide-y divide-line">
              <Step n={1} done={s.bundle_cree} title={`Identifiant ${s.bundle ?? ""}`}>
                <button type="button" onClick={() => void run("setup_bundle", "Bundle ID créé", `Créer le Bundle ID ${s.bundle} chez Apple ?`)} disabled={Boolean(busy) || !s.bundle} className={cn(btnMain, "w-fit")}>{busy === "bundle" ? "Création…" : "Créer le Bundle ID"}</button>
              </Step>
              <Step n={2} done={Boolean(s.asc)} title="Créer l'app dans App Store Connect">
                <p className="text-[12px] text-muted-foreground">Apple n&apos;a pas d&apos;API pour ça : Apps → « + » → Nouvelle app, avec :</p>
                <Copyable label="Nom" value={s.nom} />
                <Copyable label="Langue principale" value={s.langue} />
                <Copyable label="Bundle ID" value={s.bundle} />
                <Copyable label="SKU" value={s.sku} />
                <a href="https://appstoreconnect.apple.com/apps" target="_blank" rel="noreferrer" className={cn(btn, "mt-1 w-fit")}>Ouvrir App Store Connect <ExternalLink className="size-3" aria-hidden /></a>
              </Step>
              <Step n={3} done={Boolean(s.asc) && subsDone} title="Configurer l'app (abonnements, prix, essai, confidentialité)">
                {s.asc ? (
                  <>
                    <p className="text-[12px] text-muted-foreground">{s.produits.map((p) => `${p.id} · ${p.prix} $${p.essai_jours ? ` · essai ${p.essai_jours} j` : ""}`).join(" — ") || "Pas d'abonnement dans la spec."}</p>
                    <button type="button" onClick={() => void run("setup_asc", "App configurée chez Apple", "Configurer l'app dans App Store Connect : nom, sous-titre, confidentialité, groupe d'abonnement, abonnements, prix (États-Unis) et essai ?")} disabled={Boolean(busy)} className={cn(btnMain, "w-fit")}>{busy === "asc" ? "Configuration…" : "Tout configurer chez Apple"}</button>
                    <p className="text-[11.5px] text-faint">Ensuite, dans App Store Connect : vérifie les prix des autres pays et la catégorie ({s.categorie ?? "?"}).</p>
                  </>
                ) : <p className="text-[12px] text-muted-foreground">Après l&apos;étape 2.</p>}
              </Step>
              <Step n={4} done={false} title="Fiche et captures">
                <Link href={`/developpement/${slug}?onglet=stores`} className={cn(btn, "w-fit")}>Ouvrir Stores & site</Link>
              </Step>
            </ol>
          </div>
          <div>
            <p className="text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">Google Play</p>
            <ol className="divide-y divide-line">
              <Step n={1} done={s.play} title="Créer l'app dans Play Console">
                <p className="text-[12px] text-muted-foreground">Google n&apos;a pas d&apos;API pour ça : Créer une application, avec :</p>
                <Copyable label="Nom" value={s.nom} />
                <Copyable label="Langue par défaut" value={s.langue} />
                <Copyable label="Type" value="Application · Gratuite" />
                <a href="https://play.google.com/console" target="_blank" rel="noreferrer" className={cn(btn, "mt-1 w-fit")}>Ouvrir Play Console <ExternalLink className="size-3" aria-hidden /></a>
              </Step>
              <Step n={2} done={false} title="Premier build Android">
                <p className="text-[12px] text-muted-foreground">Google exige que le tout premier build soit déposé à la main : Tests → Test interne → Créer une version, avec le .aab de <span className="num">eas build -p android</span>. Ensuite, tout passe par le QG.</p>
                <Copyable label="Nom du paquet" value={s.bundle} />
              </Step>
              <Step n={3} done={false} title="Abonnements Google Play">
                <p className="text-[12px] text-muted-foreground">Possibles seulement après le premier build : Monétiser → Abonnements, mêmes identifiants qu&apos;Apple.</p>
                {s.produits.map((p) => <Copyable key={p.id} label={`${p.type} · ${p.prix} $`} value={p.id} />)}
              </Step>
              <Step n={4} done={false} title="Fiche et captures">
                <Link href={`/developpement/${slug}?onglet=stores`} className={cn(btn, "w-fit")}>Ouvrir Stores & site</Link>
              </Step>
            </ol>
          </div>
          {s.erreurs.length > 0 && <p className="text-[12px] text-warn lg:col-span-2">{s.erreurs.join(" · ")}</p>}
        </div>
      )}
    </Panel>
  );
}
