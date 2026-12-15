"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Plus, Search, Star, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { btn, btnMain, field } from "@/components/dev/ui";
import { LANGUES } from "@/lib/pubs/lang";
import type { Createur, GigOs, LivraisonOs } from "@/lib/os/gigs";
import { cn } from "@/lib/utils";

type Donnees = { createurs: Createur[]; gigs: GigOs[]; livraisons: LivraisonOs[]; apps: { id: string; slug: string; nom: string }[] };
type Vue = "valider" | "commandes" | "createurs" | "spark";
const chip = (on: boolean) => cn("h-7 shrink-0 rounded-md border px-2 text-[12px] font-medium transition-colors duration-100", on ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground");
const post = (body: object) => fetch("/api/createurs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "Réseau" }));
const MOTIFS = ["Horizontal video", "Blurry or dark", "Not what the gig asked", "Music or text on the video", "Too short", "Face not visible"];
const OUI = { oui: "Oui", parfois: "Parfois", non: "Non" } as Record<string, string>;
const dateFr = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Créateurs : questionnaire, invitations, commandes de vidéos, vidéos à valider (bonus automatique), Spark codes. Tout est lu et écrit dans l'OS. */
export function Createurs({ slug }: { slug: string }) {
  const [d, setD] = useState<Donnees | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>("valider");
  const charger = useCallback(async () => {
    const r = (await fetch("/api/createurs").then((x) => x.json()).catch(() => ({ error: "Réseau" }))) as Donnees & { error?: string };
    if (r.error) setErr(r.error);
    else { setErr(null); setD(r); }
  }, []);
  useEffect(() => {
    let vivant = true;
    void fetch("/api/createurs").then((x) => x.json()).catch(() => ({ error: "Réseau" })).then((r: Donnees & { error?: string }) => {
      if (!vivant) return;
      if (r.error) setErr(r.error);
      else setD(r);
    });
    return () => { vivant = false; };
  }, []);

  const aValider = d?.livraisons.filter((l) => l.statut === "deposee") ?? [];
  const sparks = d?.livraisons.filter((l) => l.spark_code && l.statut !== "refusee") ?? [];
  const VUES: [Vue, string, number?][] = [["valider", "À valider", aValider.length], ["commandes", "Commandes", d?.gigs.filter((g) => g.statut === "ouvert").length], ["createurs", "Créateurs", d?.createurs.length], ["spark", "Spark codes", sparks.length]];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        {VUES.map(([k, l, n]) => (
          <button key={k} type="button" onClick={() => setVue(k)} className={cn("h-8 rounded-md px-3 text-[13px] font-medium transition-colors duration-100", vue === k ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
            {l} {n != null && <span className={cn("font-mono text-[11px]", k === "valider" && n > 0 && vue !== k ? "text-now" : "opacity-70")}>{n}</span>}
          </button>
        ))}
      </div>
      {err && <p className="text-[13px] text-bad">{err}</p>}
      {!d && !err && <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin" aria-hidden /> Chargement depuis l&apos;OS…</p>}
      {d && vue === "valider" && <Valider d={d} onChange={charger} />}
      {d && vue === "commandes" && <Commandes d={d} slug={slug} onChange={charger} />}
      {d && vue === "createurs" && <ListeCreateurs d={d} onChange={charger} />}
      {d && vue === "spark" && <Sparks d={d} list={sparks} />}
    </div>
  );
}

function Valider({ d, onChange }: { d: Donnees; onChange: () => void }) {
  const list = d.livraisons.filter((l) => l.statut === "deposee");
  const [busy, setBusy] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  async function decider(l: LivraisonOs, accepter: boolean, motif?: string) {
    setBusy(l.id);
    const r = (await post({ action: "decider", id: l.id, accepter, motif })) as { error?: string; lundi?: string };
    setBusy(null);
    setRefus(null);
    if (r.error) return void toast.error(r.error);
    toast.success(accepter ? `Acceptée · dans les Assets · bonus le lundi ${r.lundi ? dateFr(r.lundi) : ""}` : "Refusée · le créateur voit le motif");
    onChange();
  }
  if (!list.length) return <p className="py-8 text-center text-[13px] text-muted-foreground">Aucune vidéo à valider.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {list.map((l) => {
        const g = d.gigs.find((x) => x.id === l.gig_id);
        const c = d.createurs.find((x) => x.id === l.poster_id);
        return (
          <article key={l.id} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
            {l.url ? <video src={l.url} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" /> : <div className="aspect-[9/16] bg-muted" />}
            <div className="flex flex-col gap-1.5 p-2.5">
              <p className="truncate text-[12.5px] font-medium">{c?.nom ?? "?"}</p>
              <p className="truncate text-[11.5px] text-muted-foreground" title={g?.titre}>{g?.titre} · {g?.tarif ?? 0} $</p>
              {l.tiktok_url && <a href={l.tiktok_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"><ExternalLink className="size-3" aria-hidden />Post TikTok</a>}
              <div className="flex gap-1">
                <button type="button" disabled={busy === l.id} onClick={() => void decider(l, true)} className={cn(btnMain, "h-7 flex-1 px-2 text-[12px]")}>{busy === l.id ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" aria-hidden />} Accepter</button>
                <button type="button" disabled={busy === l.id} onClick={() => setRefus(refus === l.id ? null : l.id)} className={cn(btn, "h-7 px-2 text-[12px] hover:text-bad", refus === l.id && "border-bad text-bad")} aria-label="Refuser"><X className="size-3" /></button>
              </div>
              {refus === l.id && (
                <div className="flex flex-wrap gap-1" role="group" aria-label="Motif (montré au créateur)">
                  {MOTIFS.map((m) => <button key={m} type="button" onClick={() => void decider(l, false, m)} className="h-6 rounded-md border border-line px-1.5 text-[11px] text-muted-foreground hover:border-bad hover:text-bad">{m}</button>)}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function Commandes({ d, slug, onChange }: { d: Donnees; slug: string; onChange: () => void }) {
  const appDefaut = d.apps.find((a) => a.slug === slug)?.id ?? d.apps[0]?.id ?? "";
  const vide = { application_id: appDefaut, langue: "en", titre: "", consigne: "", nb_videos: 5, tarif: 0, type: "brut" as "brut" | "post", exemple_url: "", date_limite: "", poster_id: "" };
  const [f, setF] = useState(vide);
  const [ouvert, setOuvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const invites = d.createurs.filter((c) => c.invite);
  async function creer() {
    setBusy(true);
    const r = (await post({ action: "creer_gig", gig: { ...f, poster_id: f.poster_id || null } })) as { error?: string };
    setBusy(false);
    if (r.error) return void toast.error(r.error);
    toast.success("Commande ouverte · visible dans l'espace créateur des invités");
    setF(vide);
    setOuvert(false);
    onChange();
  }
  async function basculer(g: GigOs) {
    const r = (await post({ action: g.statut === "ouvert" ? "fermer_gig" : "rouvrir_gig", id: g.id })) as { error?: string };
    if (r.error) toast.error(r.error);
    onChange();
  }
  return (
    <div className="flex flex-col gap-3">
      {!ouvert ? (
        <button type="button" onClick={() => setOuvert(true)} className={cn(btn, "self-start")}><Plus className="size-3.5" aria-hidden /> Nouvelle commande</button>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void creer(); }} className="grid gap-2 rounded-xl border border-line bg-card p-3 sm:grid-cols-2">
          <input value={f.titre} onChange={(e) => setF({ ...f, titre: e.target.value })} placeholder="Titre (vu par le créateur, en anglais) : « Reaction at the museum »" className={cn(field, "sm:col-span-2")} autoFocus />
          <textarea value={f.consigne} onChange={(e) => setF({ ...f, consigne: e.target.value })} rows={4} placeholder="Consigne précise : quoi filmer, plans, durée de chaque vidéo, ce qu'il faut éviter" className={cn(field, "h-auto py-1.5 sm:col-span-2")} />
          <div className="flex gap-1 sm:col-span-2">
            <button type="button" className={chip(f.type === "brut")} onClick={() => setF({ ...f, type: "brut" })}>Vidéos brutes (on monte)</button>
            <button type="button" className={chip(f.type === "post")} onClick={() => setF({ ...f, type: "post" })}>Post sur son TikTok + Spark code</button>
          </div>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">App<select value={f.application_id} onChange={(e) => setF({ ...f, application_id: e.target.value })} className={field}>{d.apps.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">Langue<select value={f.langue} onChange={(e) => setF({ ...f, langue: e.target.value })} className={field}>{Object.entries(LANGUES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">Nombre de vidéos<input type="number" min={1} max={100} value={f.nb_videos} onChange={(e) => setF({ ...f, nb_videos: Number(e.target.value) })} className={field} /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">Prix par vidéo ($)<input type="number" min={0} max={1000} step={0.5} value={f.tarif} onChange={(e) => setF({ ...f, tarif: Number(e.target.value) })} className={field} /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">Pour<select value={f.poster_id} onChange={(e) => setF({ ...f, poster_id: e.target.value })} className={field}><option value="">Tous les invités qui parlent la langue</option>{invites.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">Avant le<input type="date" value={f.date_limite} onChange={(e) => setF({ ...f, date_limite: e.target.value })} className={field} /></label>
          <input value={f.exemple_url} onChange={(e) => setF({ ...f, exemple_url: e.target.value })} placeholder="Lien d'une vidéo d'exemple (facultatif)" className={cn(field, "sm:col-span-2")} />
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={busy || !f.titre.trim()} className={btnMain}>{busy ? "Envoi…" : "Ouvrir la commande"}</button>
            <button type="button" onClick={() => setOuvert(false)} className={btn}>Annuler</button>
          </div>
        </form>
      )}
      {!d.gigs.length && <p className="text-[13px] text-muted-foreground">Aucune commande.</p>}
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        {d.gigs.map((g) => {
          const ls = d.livraisons.filter((l) => l.gig_id === g.id);
          const ok = ls.filter((l) => l.statut === "acceptee").length;
          const pour = g.poster_id ? d.createurs.find((c) => c.id === g.poster_id)?.nom : null;
          return (
            <div key={g.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5", g.statut !== "ouvert" && "opacity-55")}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{g.titre}</p>
                <p className="text-[11.5px] text-muted-foreground">{[g.app, g.langue.toUpperCase(), g.type === "post" ? "post TikTok" : "brut", `${g.tarif} $/vidéo`, pour ? `pour ${pour}` : "tous les invités", g.date_limite ? `avant le ${dateFr(g.date_limite)}` : null].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="font-mono text-[12px]">{ok}/{g.nb_videos}<span className="text-muted-foreground"> · {ls.filter((l) => l.statut === "deposee").length} à valider</span></span>
              <button type="button" onClick={() => void basculer(g)} className={cn(btn, "h-7 text-[12px]")}>{g.statut === "ouvert" ? "Fermer" : "Rouvrir"}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListeCreateurs({ d, onChange }: { d: Donnees; onChange: () => void }) {
  const [filtre, setFiltre] = useState<Set<string>>(new Set());
  const [langue, setLangue] = useState("");
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ id: string; nom: string }[]>([]);
  const bascule = (k: string) => setFiltre((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const list = useMemo(() => d.createurs
    .filter((c) => (!filtre.has("invite") || c.invite) && (!filtre.has("visage") || c.questionnaire?.visage === "oui") && (!filtre.has("parler") || c.questionnaire?.parler === "oui") && (!filtre.has("deux") || c.questionnaire?.deux_telephones) && (!langue || (c.questionnaire?.langues ?? c.langues).includes(langue)))
    .sort((a, b) => Number(b.invite) - Number(a.invite) || (b.etoiles ?? 0) - (a.etoiles ?? 0) || b.acceptees - a.acceptees), [d.createurs, filtre, langue]);

  async function chercher(t: string) {
    setQ(t);
    if (t.trim().length < 2) return setRes([]);
    const r = (await post({ action: "chercher", note: t })) as { posteurs?: { id: string; nom: string }[] };
    setRes(r.posteurs ?? []);
  }
  async function action(body: object, msg: string) {
    const r = (await post(body)) as { error?: string };
    if (r.error) return void toast.error(r.error);
    toast.success(msg);
    onChange();
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => void chercher(e.target.value)} placeholder="Inviter un posteur : son prénom" className={cn(field, "h-8 w-full pl-8")} />
          {res.length > 0 && (
            <div className="absolute top-9 left-0 z-10 w-full rounded-lg border border-line bg-popover p-1 shadow-lg">
              {res.map((p) => <button key={p.id} type="button" onClick={() => { setRes([]); setQ(""); void action({ action: "inviter", poster_id: p.id, langues: [] }, `${p.nom} invité`); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12.5px] hover:bg-muted"><UserPlus className="size-3.5" aria-hidden />{p.nom}</button>)}
            </div>
          )}
        </label>
        {[["invite", "Invités"], ["visage", "Montre son visage"], ["parler", "Parle face caméra"], ["deux", "Deux téléphones"]].map(([k, l]) => <button key={k} type="button" className={chip(filtre.has(k))} onClick={() => bascule(k)}>{l}</button>)}
        <select value={langue} onChange={(e) => setLangue(e.target.value)} aria-label="Langue" className={cn(field, "h-8 text-[12.5px]")}><option value="">Toutes langues</option>{Object.entries(LANGUES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {!list.length && <p className="py-6 text-center text-[13px] text-muted-foreground">Personne. Les posteurs répondent au questionnaire dans leur espace (onglet Gigs).</p>}
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        {list.map((c) => {
          const qq = c.questionnaire;
          return (
            <div key={c.id} className="grid gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{c.nom}{!c.actif && <span className="ml-1 text-[11px] text-bad">inactif</span>}</p>
                <p className="text-[11.5px] text-muted-foreground">{c.invite ? <span className="text-good">Invité</span> : "Pas invité"}{c.invite && !c.signe && " · avenant pas signé"} · {c.acceptees} acceptée{c.acceptees > 1 ? "s" : ""}{c.refusees ? ` · ${c.refusees} refusée${c.refusees > 1 ? "s" : ""}` : ""}</p>
              </div>
              <div className="flex flex-wrap gap-1 text-[11px]">
                {qq ? (
                  <>
                    <span className="rounded bg-muted px-1.5 py-0.5">{qq.telephone}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">{qq.deux_telephones ? "2 téléphones" : "1 téléphone"}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">Visage : {OUI[qq.visage]}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">Parle : {OUI[qq.parler]}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{qq.langues.map((l) => l.toUpperCase()).join(" ")}</span>
                    {qq.videos_semaine != null && <span className="rounded bg-muted px-1.5 py-0.5">{qq.videos_semaine}/sem.</span>}
                    {qq.lieux.length > 0 && <span className="rounded bg-muted px-1.5 py-0.5">{qq.lieux.join(", ")}</span>}
                    {qq.note && <span className="text-muted-foreground" title={qq.note}>« {qq.note.slice(0, 60)} »</span>}
                  </>
                ) : <span className="text-muted-foreground">Questionnaire pas rempli</span>}
              </div>
              <div className="flex items-center gap-1">
                {c.invite && [1, 2, 3, 4, 5].map((n) => <button key={n} type="button" onClick={() => void action({ action: "noter", poster_id: c.id, etoiles: c.etoiles === n ? null : n }, "Noté")} aria-label={`${n} étoiles`} className={cn("p-0.5", (c.etoiles ?? 0) >= n ? "text-now" : "text-faint hover:text-muted-foreground")}><Star className={cn("size-3.5", (c.etoiles ?? 0) >= n && "fill-current")} /></button>)}
                {c.invite
                  ? <button type="button" onClick={() => void action({ action: "retirer", poster_id: c.id }, "Invitation retirée")} className={cn(btn, "ml-1 h-7 text-[12px]")}>Retirer</button>
                  : <button type="button" onClick={() => void action({ action: "inviter", poster_id: c.id, langues: qq?.langues ?? [] }, `${c.nom} invité`)} className={cn(btnMain, "h-7 text-[12px]")}><UserPlus className="size-3" aria-hidden /> Inviter</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Sparks({ d, list }: { d: Donnees; list: LivraisonOs[] }) {
  const [maintenant] = useState(() => Date.now());
  if (!list.length) return <p className="py-8 text-center text-[13px] text-muted-foreground">Aucun Spark code. Ils arrivent avec les commandes « Post sur son TikTok ».</p>;
  return (
    <div className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
      {list.map((l) => {
        const c = d.createurs.find((x) => x.id === l.poster_id);
        const g = d.gigs.find((x) => x.id === l.gig_id);
        const fin = l.spark_at && l.spark_jours ? new Date(new Date(l.spark_at).getTime() + l.spark_jours * 864e5) : null;
        const expire = fin ? fin.getTime() < maintenant : false;
        return (
          <div key={l.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5", expire && "opacity-55")}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">{c?.nom ?? "?"} · {g?.titre}</p>
              <p className="text-[11.5px] text-muted-foreground">{l.statut === "acceptee" ? "Acceptée" : "À valider"} · {fin ? `${expire ? "expiré le" : "valable jusqu'au"} ${dateFr(fin.toISOString())}` : ""}</p>
            </div>
            {l.tiktok_url && <a href={l.tiktok_url} target="_blank" rel="noreferrer" className={cn(btn, "h-7 text-[12px]")}><ExternalLink className="size-3" aria-hidden /> Post</a>}
            <button type="button" onClick={() => { void navigator.clipboard.writeText(l.spark_code ?? ""); toast.success("Spark code copié · colle-le dans TikTok Ads Manager"); }} className={cn(btnMain, "h-7 font-mono text-[12px]")}><Copy className="size-3" aria-hidden /> {(l.spark_code ?? "").slice(0, 10)}…</button>
          </div>
        );
      })}
    </div>
  );
}
