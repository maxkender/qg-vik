"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, Mail, Trash2 } from "lucide-react";
import { ViewHeader } from "@/components/app/shell";
import { siteMessagesStore } from "@/lib/data";
import { useRows } from "@/lib/store";
import type { SiteMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

type Status = SiteMessage["status"];
const KINDS = [
  { value: "career", label: "Candidatures" },
  { value: "work", label: "Messages" },
] as const;
const STATUS: { value: Status; label: string; tone: string }[] = [
  { value: "new", label: "Nouveau", tone: "bg-now-soft text-now" },
  { value: "contact", label: "En contact", tone: "bg-info-soft text-info" },
  { value: "yes", label: "Retenu", tone: "bg-good-soft text-good" },
  { value: "no", label: "Refusé", tone: "bg-muted text-muted-foreground" },
];
const statusOf = (s: Status) => STATUS.find((x) => x.value === s)!;
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const full = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/** Le lien est tapé par un inconnu : on n'ouvre que du http(s). */
function safeUrl(raw: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("h-8 rounded-lg px-3 text-[13px] font-medium transition-colors duration-100", on ? "bg-foreground text-background" : "border border-line text-muted-foreground hover:border-line-strong hover:text-foreground")}
    >
      {children}
    </button>
  );
}

/** Tout ce qui arrive par les formulaires de vikstudios.com : la liste à gauche, le message à droite. */
export function SiteMessagesView() {
  const rows = useRows(siteMessagesStore);
  const [kind, setKind] = useState<SiteMessage["kind"]>("career");
  const [status, setStatus] = useState<Status | "all">("all");
  const [subject, setSubject] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const ofKind = useMemo(() => rows.filter((r) => r.kind === kind).sort((a, b) => b.created_at.localeCompare(a.created_at)), [rows, kind]);
  const subjects = [...new Set(ofKind.map((r) => r.subject).filter(Boolean))].sort();
  const list = ofKind.filter((r) => (status === "all" || r.status === status) && (!subject || r.subject === subject));
  const open = list.find((r) => r.id === openId);
  const unread = (k: SiteMessage["kind"]) => rows.filter((r) => r.kind === k && !r.read_at).length;

  function select(r: SiteMessage) {
    setOpenId(r.id);
    if (!r.read_at) void siteMessagesStore.update(r.id, { read_at: new Date().toISOString() });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader title="Candidatures" sub="Ce qui arrive par vikstudios.com">
        {KINDS.map((k) => (
          <Chip key={k.value} on={kind === k.value} onClick={() => { setKind(k.value); setSubject(""); setOpenId(null); }}>
            {k.label}
            {unread(k.value) > 0 && <span className="num ml-1.5 rounded-md bg-bad-soft px-1.5 text-[11px] text-bad">{unread(k.value)}</span>}
          </Chip>
        ))}
      </ViewHeader>

      <div className={cn("flex flex-wrap items-center gap-1.5 px-4 pb-3 md:px-6", open && "max-md:hidden")}>
        <Chip on={status === "all"} onClick={() => setStatus("all")}>Tout <span className="num ml-1 opacity-60">{ofKind.length}</span></Chip>
        {STATUS.map((s) => (
          <Chip key={s.value} on={status === s.value} onClick={() => setStatus(s.value)}>{s.label} <span className="num ml-1 opacity-60">{ofKind.filter((r) => r.status === s.value).length}</span></Chip>
        ))}
        {subjects.length > 1 && (
          <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label={kind === "career" ? "Rôle" : "Sujet"} className="h-8 rounded-lg border border-line bg-glass px-2 text-[13px] text-muted-foreground outline-none focus:border-line-strong">
            <option value="">{kind === "career" ? "Tous les rôles" : "Tous les sujets"}</option>
            {subjects.map((s) => <option key={s}>{s}</option>)}
          </select>
        )}
      </div>

      <div className="grid min-h-0 flex-1 gap-3 px-4 pb-4 md:grid-cols-[minmax(260px,380px)_minmax(0,1fr)] md:px-6">
        <ul className={cn("glass min-h-0 overflow-y-auto rounded-2xl p-1.5", open && "max-md:hidden")}>
          {list.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => select(r)}
                aria-current={open?.id === r.id ? "true" : undefined}
                className={cn("flex w-full gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors duration-100", open?.id === r.id ? "bg-accent" : "hover:bg-accent/60")}
              >
                <span className={cn("mt-[7px] size-2 shrink-0 rounded-full", r.read_at ? "bg-transparent" : "bg-now")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={cn("flex-1 truncate text-[14px]", r.read_at ? "font-medium" : "font-semibold")}>{r.name}{!r.read_at && <span className="sr-only"> (non lu)</span>}</span>
                    <span className="num shrink-0 text-[11.5px] text-faint">{day.format(new Date(r.created_at))}</span>
                  </span>
                  <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                    <span className="flex-1 truncate">{r.subject}</span>
                    <span className={cn("shrink-0 rounded-md px-1.5 text-[11px] leading-[18px] font-medium", statusOf(r.status).tone)}>{statusOf(r.status).label}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-faint">{r.message}</span>
                </span>
              </button>
            </li>
          ))}
          {siteMessagesStore.loaded && list.length === 0 && (
            <li className="px-3 py-10 text-center text-[13.5px] text-muted-foreground">
              {ofKind.length ? "Rien avec ces filtres." : kind === "career" ? "Pas encore de candidature." : "Pas encore de message."}
            </li>
          )}
        </ul>

        {open ? <Detail key={open.id} m={open} onClose={() => setOpenId(null)} /> : (
          <div className="glass hidden place-items-center rounded-2xl text-[13.5px] text-faint md:grid">{list.length > 0 && "Choisis un message dans la liste."}</div>
        )}
      </div>
    </div>
  );
}

function Detail({ m, onClose }: { m: SiteMessage; onClose: () => void }) {
  const [note, setNote] = useState(m.note ?? "");
  const [confirm, setConfirm] = useState(false);
  const url = m.link ? safeUrl(m.link) : null;
  const reply = `mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(`${m.subject} · Vik Studios`)}`;
  const saveNote = () => note.trim() !== (m.note ?? "") && void siteMessagesStore.update(m.id, { note: note.trim() || null });

  return (
    <article className="glass flex min-h-0 flex-col overflow-y-auto rounded-2xl p-4 md:p-7">
      <button type="button" onClick={onClose} className="mb-3 flex items-center gap-1.5 self-start text-[13px] text-muted-foreground md:hidden"><ArrowLeft className="size-4" aria-hidden /> Retour</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[24px] leading-tight font-semibold break-words">{m.name}</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">{m.subject} · {full.format(new Date(m.created_at))} · site en {m.locale === "fr" ? "français" : "anglais"}</p>
        </div>
        <a href={reply} className="flex h-9 items-center gap-2 rounded-lg bg-foreground px-4 text-[13.5px] font-semibold text-background transition-opacity duration-100 hover:opacity-85"><Mail className="size-4" aria-hidden /> Répondre par e-mail</a>
      </div>

      <div role="group" aria-label="Statut" className="mt-5 flex flex-wrap gap-1.5">
        {STATUS.map((s) => (
          <button
            key={s.value}
            type="button"
            aria-pressed={m.status === s.value}
            onClick={() => void siteMessagesStore.update(m.id, { status: s.value })}
            className={cn("h-8 rounded-lg px-3 text-[13px] font-medium transition-colors duration-100", m.status === s.value ? s.tone : "border border-line text-muted-foreground hover:border-line-strong hover:text-foreground")}
          >
            {s.label}
          </button>
        ))}
      </div>

      <dl className="mt-6 grid gap-x-8 gap-y-3 text-[14px] sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-[12px] text-faint">E-mail</dt><dd className="break-all select-all">{m.email}</dd></div>
        {m.link && (
          <div className="min-w-0">
            <dt className="text-[12px] text-faint">Lien</dt>
            <dd className="break-all">{url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-3">{m.link} <ArrowUpRight className="inline size-3.5" aria-hidden /></a> : m.link}</dd>
          </div>
        )}
      </dl>

      <p className="mt-6 max-w-[68ch] text-[15px] leading-relaxed break-words whitespace-pre-wrap">{m.message}</p>

      <label className="mt-8 block text-[12px] text-faint" htmlFor="site-note">Notes pour vous deux</label>
      <textarea
        id="site-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={saveNote}
        rows={3}
        placeholder="Ce qu'on en pense, la prochaine étape…"
        className="mt-1.5 w-full max-w-[68ch] rounded-xl border border-line bg-transparent px-3 py-2 text-[14px] outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong"
      />

      <div className="mt-auto flex items-center gap-2 pt-8 text-[13px]">
        {confirm ? (
          <>
            <button type="button" autoFocus onClick={() => void siteMessagesStore.remove(m.id)} className="h-8 rounded-lg bg-bad px-3 font-semibold text-white">Supprimer pour de bon</button>
            <button type="button" onClick={() => setConfirm(false)} className="h-8 rounded-lg border border-line-strong px-3 text-muted-foreground">Annuler</button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="flex h-8 items-center gap-1.5 text-faint transition-colors duration-100 hover:text-bad"><Trash2 className="size-3.5" aria-hidden /> Supprimer</button>
        )}
      </div>
    </article>
  );
}
