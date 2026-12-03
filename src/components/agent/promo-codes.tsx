"use client";

import { useEffect, useState } from "react";
import { Ticket, Upload } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/charts";
import { useMe } from "@/components/session-provider";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export type Store = "app_store" | "play";
export const STORE_NAME: Record<Store, string> = { app_store: "App Store", play: "Google Play" };
const redeemUrl = (store: Store, code: string) => (store === "app_store" ? `https://apps.apple.com/redeem?code=${code}` : `https://play.google.com/redeem?code=${code}`);

/**
 * Les codes d'un fichier Apple ou Google : un par ligne, lettres et chiffres seulement.
 * Les codes d'offre Apple arrivent avec leur lien d'utilisation sur la même ligne : on le garde.
 */
export function parseCodes(text: string): { code: string; url: string | null }[] {
  const out = new Map<string, string | null>();
  for (const line of text.split(/[\r\n]+/)) {
    const cells = line.split(/[,;\t]+/).map((c) => c.trim().replace(/^"|"$/g, ""));
    for (const code of cells.filter((c) => /^[A-Z0-9]{8,40}$/.test(c))) {
      const url = cells.find((c) => /^https:\/\/\S+$/.test(c) && c.includes(code)) ?? null;
      if (!out.has(code) || url) out.set(code, url);
    }
  }
  return [...out.entries()].map(([code, url]) => ({ code, url }));
}

// Le stock est compté en base (pas en lisant les lignes : il peut y en avoir des milliers).
export type Stock = Record<Store, { left: number; given: number }>;
const listeners = new Set<() => void>();
// Tous les brouillons d'une même app partagent le même comptage.
const cache = new Map<string, Promise<Stock>>();
const stockOf = (app: string, fresh = false) => { if (fresh || !cache.has(app)) cache.set(app, countStock(app)); return cache.get(app)!; };
async function countStock(app: string): Promise<Stock> {
  const db = supabaseBrowser();
  const count = async (store: Store, used: boolean) => {
    const q = db.from("promo_codes").select("id", { count: "exact", head: true }).eq("app_slug", app).eq("store", store);
    const { count: n } = await (used ? q.not("used_at", "is", null) : q.is("used_at", null));
    return n ?? 0;
  };
  const [a, b, c, d] = await Promise.all([count("app_store", false), count("app_store", true), count("play", false), count("play", true)]);
  return { app_store: { left: a, given: b }, play: { left: c, given: d } };
}
export function usePromoCodes(app: string) {
  const [stock, setStock] = useState<Stock | null>(null);
  useEffect(() => {
    if (!app) return;
    let alive = true;
    const run = () => void stockOf(app).then((s) => alive && setStock(s));
    run();
    listeners.add(run);
    return () => { alive = false; listeners.delete(run); };
  }, [app]);
  return { stock, reload: () => { cache.clear(); listeners.forEach((l) => l()); } };
}

/**
 * Prend le prochain code libre de ce magasin et le marque donné. Rend le texte à coller dans la réponse, ou null s'il n'y en a plus.
 * Deux personnes ne peuvent pas prendre le même : le code n'est réservé que s'il est encore libre.
 */
export async function takeCode(app: string, store: Store, who: string, feedbackId: string): Promise<{ code: string; text: string } | null> {
  const db = supabaseBrowser();
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: free } = await db.from("promo_codes").select("id").eq("app_slug", app).eq("store", store).is("used_at", null).order("created_at").limit(1);
    if (!free?.length) return null;
    const { data: taken } = await db.from("promo_codes").update({ used_at: new Date().toISOString(), used_by: who, feedback_id: feedbackId }).eq("id", free[0].id).is("used_at", null).select("code, url");
    if (taken?.length) {
      cache.clear();
      listeners.forEach((l) => l());
      return { code: taken[0].code, text: `${STORE_NAME[store]} : ${taken[0].code}\n${taken[0].url ?? redeemUrl(store, taken[0].code)}` };
    }
  }
  return null;
}

/** Le stock de codes promo d'une app, et l'import d'un fichier ou d'une liste collée. */
export function PromoCodes({ app }: { app: string }) {
  const { stock, reload } = usePromoCodes(app);
  const [store, setStore] = useState<Store>("app_store");
  const [text, setText] = useState("");
  const [offre, setOffre] = useState("");
  const [busy, setBusy] = useState(false);
  const found = parseCodes(text);
  const me = useMe();
  // Un code à la demande (pour un message, un influenceur…) : il est marqué donné et copié.
  async function give(s: Store) {
    const got = await takeCode(app, s, me.short, `manuel:${new Date().toISOString()}`);
    if (!got) return void toast.error(`Plus de code ${STORE_NAME[s]} disponible`);
    await navigator.clipboard.writeText(got.text).catch(() => {});
    toast(`Code ${STORE_NAME[s]} copié`, { description: got.text, duration: 15000 });
  }
  const left = (s: Store) => stock?.[s].left ?? 0;
  const given = (s: Store) => stock?.[s].given ?? 0;

  async function add() {
    if (!found.length) return;
    setBusy(true);
    let added = 0;
    for (let i = 0; i < found.length; i += 500) {
      const { data, error } = await supabaseBrowser().from("promo_codes").upsert(found.slice(i, i + 500).map(({ code, url }) => ({ app_slug: app, store, code, url, offre: offre.trim() || null })), { onConflict: "store,code", ignoreDuplicates: true }).select("id");
      if (error) { setBusy(false); return void toast.error("Codes non enregistrés", { description: error.message }); }
      added += data?.length ?? 0;
    }
    setBusy(false);
    toast(`${added} code${added > 1 ? "s" : ""} ajouté${added > 1 ? "s" : ""}`, { description: found.length - added > 0 ? `${found.length - added} déjà présents, ignorés.` : undefined });
    setText("");
    reload();
  }

  return (
    <Panel title="Codes promo" caption="À offrir en réponse à un mail. Chaque code ne sert qu'une fois.">
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        {(Object.keys(STORE_NAME) as Store[]).map((s) => (
          <div key={s}>
            <p className="text-[12px] text-muted-foreground">{STORE_NAME[s]}</p>
            <button type="button" disabled={!left(s)} onClick={() => void give(s)} className="mt-1.5 mb-1 inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium hover:border-line-strong disabled:opacity-40"><Ticket className="size-3.5" aria-hidden /> Donner un code</button>
            <p className="num mt-1 text-[24px] leading-none font-medium">{stock === null ? "…" : left(s).toLocaleString("fr-FR")}<span className="font-sans text-[13px] text-muted-foreground"> disponible{left(s) > 1 ? "s" : ""}{stock !== null && given(s) > 0 && <> · <span className="num">{given(s)}</span> donné{given(s) > 1 ? "s" : ""}</>}</span></p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label="Magasin">
            {(Object.keys(STORE_NAME) as Store[]).map((s) => <button key={s} type="button" aria-pressed={store === s} onClick={() => setStore(s)} className={cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors duration-100", store === s ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{STORE_NAME[s]}</button>)}
          </div>
          <input value={offre} onChange={(e) => setOffre(e.target.value)} placeholder="Ce que le code offre (ex. 1 mois)" aria-label="Offre" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-glass px-2.5 text-[13px] outline-none placeholder:text-faint focus:border-line-strong" />
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] font-medium hover:border-line-strong">
            <Upload className="size-3.5" aria-hidden /> Fichier
            <input type="file" accept=".txt,.csv,text/plain,text/csv" multiple className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void Promise.all(files.map((f) => f.text())).then((parts) => setText((t) => [t, ...parts].filter(Boolean).join("\n"))); }} />
          </label>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Dépose le fichier téléchargé depuis App Store Connect ou Google Play, ou colle les codes ici (un par ligne)." aria-label="Codes à ajouter" className="num w-full rounded-lg border border-line bg-glass px-2.5 py-2 text-[12.5px] outline-none placeholder:font-sans placeholder:text-faint focus:border-line-strong" />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12.5px] text-muted-foreground">{text.trim() ? <><span className="num">{found.length}</span> code{found.length > 1 ? "s" : ""} reconnu{found.length > 1 ? "s" : ""}</> : ""}</p>
          <button type="button" disabled={busy || !found.length} onClick={() => void add()} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[12.5px] font-semibold text-background disabled:opacity-40"><Ticket className="size-3.5" aria-hidden /> Ajouter pour {STORE_NAME[store]}</button>
        </div>
      </div>
    </Panel>
  );
}
