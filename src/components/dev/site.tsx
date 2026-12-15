"use client";

import { useState } from "react";
import { Check, ExternalLink, GitPullRequest, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { btn, btnMain, field, post, since } from "@/components/dev/ui";
import { devWebStore } from "@/lib/data";
import type { DevAppSettings, SiteBlock } from "@/lib/dev/types";
import { useRows } from "@/lib/store";
import type { AppRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const SITE_SLUG: Record<string, string> = { unswap: "unswipe", nutria: "calyra" };

function Doc({ title, blocks }: { title: string; blocks: SiteBlock[] }) {
  return (
    <details className="rounded-xl border border-line bg-glass px-3 py-2">
      <summary className="cursor-pointer text-[13px] font-medium">{title} <span className="num font-normal text-muted-foreground">{blocks.filter((b) => b.t === "h").length} sections</span></summary>
      <div className="mt-2 grid max-h-96 gap-1.5 overflow-auto pr-1 text-[12.5px]">
        {blocks.map((b, i) => b.t === "h" ? <p key={i} className="mt-2 font-semibold">{b.text}</p> : b.t === "li" ? <p key={i} className="pl-3 text-muted-foreground">• {b.text}</p> : <p key={i} className="text-muted-foreground">{b.text}</p>)}
      </div>
    </details>
  );
}

/** Confidentialité, CGU et support de l'app sur vikstudios.com : brouillon, puis pull request sur le dépôt du site. */
export function SitePages({ app, settings }: { app: AppRow; settings: DevAppSettings | undefined }) {
  const web = useRows(devWebStore).find((w) => w.app_slug === app.slug);
  const key = SITE_SLUG[app.slug] ?? app.slug;
  const check = settings?.scan?.checks?.site_pages;
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "pr">("");

  async function draft() {
    setBusy("draft");
    const res = await post<{ entry?: unknown }>({ action: "site", app: app.slug, notes });
    setBusy("");
    if (res.error) return void toast.error(res.error);
    void devWebStore.load();
    toast("Pages rédigées", { description: "Relis-les, puis publie." });
  }
  async function publish() {
    if (!(await confirmer(`Ouvrir une pull request sur le site vikstudios.com avec les pages de ${app.name} ?\n\nRien n'est mis en ligne tant que la pull request n'est pas fusionnée.`))) return;
    setBusy("pr");
    const res = await post<{ pr?: string }>({ action: "site_pr", app: app.slug });
    setBusy("");
    void devWebStore.load();
    if (res.error) return void toast.error(res.error);
    toast("Pull request ouverte", { description: res.pr });
  }
  const urls = [["Confidentialité", `https://vikstudios.com/${key}`], ["CGU", `https://vikstudios.com/${key}/terms`], ["Support", `https://vikstudios.com/${key}/support`]] as const;

  return (
    <Panel title="Pages vikstudios.com" caption="Les liens à mettre dans App Store Connect, Google Play et le paywall.">
      <ul className="grid gap-1.5 sm:grid-cols-3">
        {urls.map(([label, url]) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[12.5px] hover:border-line-strong">
              {check ? check.ok ? <Check className="size-3.5 text-good" aria-label="en ligne" /> : <X className="size-3.5 text-warn" aria-label="à vérifier" /> : null}
              <span className="font-medium">{label}</span>
              <span className="num ml-auto truncate text-[11px] text-muted-foreground">/{key}{label === "Confidentialité" ? "" : label === "CGU" ? "/terms" : "/support"}</span>
            </a>
          </li>
        ))}
      </ul>
      {check && !check.ok && <p className="mt-2 text-[12px] text-warn">{check.detail}</p>}

      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} aria-label="Précisions" placeholder="Précisions (facultatif) : connexion Google/Apple, données collectées, IA, âge minimum…" className={cn(field, "mt-3 w-full py-2")} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void draft()} disabled={busy !== ""} className={web?.entry ? btn : btnMain}><Sparkles className="size-3.5" aria-hidden /> {busy === "draft" ? "Rédaction…" : web?.entry ? "Réécrire" : "Rédiger confidentialité, CGU et support"}</button>
        {web?.entry && <button type="button" onClick={() => void publish()} disabled={busy !== ""} className={btnMain}><GitPullRequest className="size-3.5" aria-hidden /> {busy === "pr" ? "Envoi…" : "Publier sur le site"}</button>}
        {web?.pr_url && <a href={web.pr_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground">Pull request ouverte <ExternalLink className="size-3" aria-hidden /></a>}
        {web && <span className="text-[11.5px] text-muted-foreground">{since(web.updated_at)}</span>}
      </div>
      {web?.statut === "erreur" && web.erreur && <p className="mt-2 text-[12px] text-bad">{web.erreur}</p>}
      {web?.entry && (
        <div className="mt-3 grid gap-2">
          <Doc title="Confidentialité" blocks={web.entry.languages.en ?? []} />
          {web.entry.terms && <Doc title="CGU" blocks={web.entry.terms.languages.en ?? []} />}
          {web.entry.support && (
            <div className="rounded-xl border border-line bg-glass px-3 py-2 text-[12.5px]">
              <p className="font-medium">Support · suppression du compte</p>
              <p className="mt-1 text-muted-foreground">Dans l&apos;app : {web.entry.support.deletePath}</p>
              <ul className="mt-1 text-muted-foreground">{web.entry.support.deleted.map((d) => <li key={d}>• {d}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
