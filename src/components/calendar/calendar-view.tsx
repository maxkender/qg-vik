"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Check, ChevronLeft, ChevronRight, Maximize2, Repeat, Trash2, Video, X } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { useView } from "@/components/app/view-state";
import { useMe } from "@/components/session-provider";
import { itemsStore } from "@/lib/data";
import { DAYS_SHORT, MONTHS, addDays, isoDate, monday } from "@/lib/dates";
import { REPEAT_LABEL, createItem, nextBucket, toggleDone } from "@/lib/items";
import { MEMBERS } from "@/lib/members";
import { useRows } from "@/lib/store";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";

const HOUR = 52; // hauteur d'une heure, en pixels
const SNAP = 15;
const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const colorOf = (item: Item) => (item.owner === "both" ? "var(--both, #8b8f98)" : MEMBERS[item.owner].color);
const isMeeting = (item: Item) => item.category === "reunion" || Boolean(item.meet_url);

type Ev = { item: Item; date: string; start: number; duration: number; ghost: boolean; col: number; cols: number };

/** Les événements qui se chevauchent se partagent la largeur de la journée. */
function layout(list: Omit<Ev, "col" | "cols">[]): Ev[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.duration - a.duration);
  const out: Ev[] = [];
  let group: Ev[] = [], groupEnd = -1;
  const close = () => { const cols = Math.max(1, ...group.map((e) => e.col + 1)); group.forEach((e) => (e.cols = cols)); group = []; };
  for (const e of sorted) {
    if (group.length && e.start >= groupEnd) close();
    const taken = new Set(group.filter((g) => g.start + g.duration > e.start).map((g) => g.col));
    let col = 0;
    while (taken.has(col)) col++;
    const ev = { ...e, col, cols: 1 };
    group.push(ev);
    out.push(ev);
    groupEnd = Math.max(groupEnd, e.start + e.duration);
  }
  if (group.length) close();
  return out;
}

export function CalendarView() {
  const me = useMe();
  const { today, sees, setOpenItem } = useView();
  const all = useRows(itemsStore);
  const [span, setSpan] = useState<1 | 3 | 7>(() => (typeof window !== "undefined" && window.innerWidth < 768 ? 3 : 7));
  const [anchor, setAnchor] = useState(() => isoDate(today));
  const [now, setNow] = useState(() => new Date());
  const [draft, setDraft] = useState<{ date: string; start: number } | null>(null);
  const [resize, setResize] = useState<{ id: string; duration: number } | null>(null);
  // L'événement sélectionné (et le jour où on l'a cliqué) : sa carte s'ouvre à côté, Suppr l'efface.
  const [picked, setPicked] = useState<{ id: string; date: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grab = useRef(0);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 7.5 * HOUR });
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  function remove(item: Item) {
    setPicked(null);
    void itemsStore.remove(item.id);
    toast(`« ${item.title} » supprimé`, { action: { label: "Annuler", onClick: () => void itemsStore.insert(item) } });
  }
  // Suppr ou Retour arrière efface l'événement sélectionné ; Échap ferme sa carte.
  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (e.key === "Escape") setPicked(null);
      else if (e.key === "Delete" || e.key === "Backspace") { const item = itemsStore.getSnapshot().find((i) => i.id === picked.id); if (item) { e.preventDefault(); remove(item); } }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked]);

  const days = useMemo(() => {
    const base = new Date(`${anchor}T12:00:00`);
    const first = span === 7 ? monday(base) : base;
    return Array.from({ length: span }, (_, i) => isoDate(addDays(first, i)));
  }, [anchor, span]);
  const todayIso = isoDate(today);

  const { timed, allDay } = useMemo(() => {
    const inRange = new Set(days);
    const last = days.at(-1)!;
    const timed: Omit<Ev, "col" | "cols">[] = [], allDay: { item: Item; date: string; ghost: boolean }[] = [];
    const put = (item: Item, date: string, ghost: boolean) => {
      if (!inRange.has(date)) return;
      if (item.at_time) timed.push({ item, date, start: toMin(item.at_time), duration: item.duration_min ?? 30, ghost });
      else allDay.push({ item, date, ghost });
    };
    for (const item of all) {
      if (item.parent_id || !item.bucket.startsWith("d:") || !sees(item.owner)) continue;
      const date = item.bucket.slice(2);
      put(item, date, false);
      // Un événement qui se répète : ses prochaines dates s'affichent d'avance, en pointillés.
      if (item.repeat_rule && !item.done) {
        let bucket = item.bucket;
        for (let i = 0; i < 400; i++) {
          bucket = nextBucket(bucket, item.repeat_rule);
          const next = bucket.slice(2);
          if (next > last) break;
          put(item, next, true);
        }
      }
    }
    return { timed, allDay };
  }, [all, days, sees]);

  const move = (n: number) => setAnchor(isoDate(addDays(new Date(`${anchor}T12:00:00`), n * span)));
  const first = new Date(`${days[0]}T12:00:00`), lastDay = new Date(`${days.at(-1)}T12:00:00`);
  const title = first.getMonth() === lastDay.getMonth() ? `${MONTHS[first.getMonth()]} ${first.getFullYear()}` : `${MONTHS[first.getMonth()]} – ${MONTHS[lastDay.getMonth()]} ${lastDay.getFullYear()}`;

  function drop(e: DragEvent<HTMLDivElement>, date: string, timedZone: boolean) {
    e.preventDefault();
    const item = all.find((i) => i.id === e.dataTransfer.getData("text/qg-item"));
    if (!item) return;
    if (!timedZone) return void itemsStore.update(item.id, { bucket: `d:${date}`, at_time: null });
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const start = clamp(Math.round(((y / HOUR) * 60 - grab.current) / SNAP) * SNAP, 0, 24 * 60 - SNAP);
    void itemsStore.update(item.id, { bucket: `d:${date}`, at_time: toTime(start) });
  }
  function startResize(e: ReactPointerEvent<HTMLSpanElement>, ev: Ev) {
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    let duration = ev.duration;
    const onMove = (m: PointerEvent) => {
      duration = clamp(Math.round((ev.duration + ((m.clientY - y0) / HOUR) * 60) / SNAP) * SNAP, SNAP, 24 * 60 - ev.start);
      setResize({ id: ev.item.id, duration });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      setResize(null);
      if (duration !== ev.duration) void itemsStore.update(ev.item.id, { duration_min: duration });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  }
  function commitDraft(text: string) {
    const d = draft;
    setDraft(null);
    const titleText = text.trim();
    if (!d || !titleText) return;
    createItem({ title: titleText, bucket: `d:${d.date}`, at_time: toTime(d.start), duration_min: 60, owner: me.short, category: /\b(r[ée]union|meeting|call|point|rdv)\b/i.test(titleText) ? "reunion" : null, created_by: me.id });
  }

  const grid = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` };
  const seg = (on: boolean) => cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors duration-100", on ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader title="Calendrier" eyebrow={<span className="first-letter:uppercase">{title}</span>}>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label="Période affichée">
          {([[1, "Jour"], [3, "3 jours"], [7, "Semaine"]] as const).map(([n, label]) => <button key={n} type="button" aria-pressed={span === n} onClick={() => setSpan(n)} className={seg(span === n)}>{label}</button>)}
        </div>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]">
          <button type="button" onClick={() => move(-1)} aria-label="Avant" className="grid size-[26px] place-items-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /></button>
          <button type="button" onClick={() => setAnchor(todayIso)} className="h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium hover:bg-accent">Aujourd&apos;hui</button>
          <button type="button" onClick={() => move(1)} aria-label="Après" className="grid size-[26px] place-items-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground"><ChevronRight className="size-4" aria-hidden /></button>
        </div>
      </ViewHeader>

      <div className="glass mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl md:mx-6 md:mb-4">
        {/* ---- jours, puis « toute la journée » */}
        <div className="grid shrink-0 border-b border-line" style={grid}>
          <span />
          {days.map((d) => {
            const date = new Date(`${d}T12:00:00`);
            return (
              <div key={d} className={cn("flex items-center justify-center gap-1.5 border-l border-line py-2 text-[12.5px]", d === todayIso ? "font-semibold text-now" : "text-muted-foreground")}>
                {DAYS_SHORT[date.getDay()]}
                <span className={cn("num grid h-[22px] min-w-[22px] place-items-center rounded-md px-1", d === todayIso && "bg-now text-white")}>{date.getDate()}</span>
              </div>
            );
          })}
        </div>
        <div className="grid shrink-0 border-b border-line" style={grid}>
          <span className="self-center pr-1.5 text-right text-[10px] leading-tight text-faint">toute la journée</span>
          {days.map((d) => (
            <div key={d} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, d, false)} className="flex max-h-28 min-h-8 flex-col gap-px overflow-y-auto border-l border-line p-1">
              {allDay.filter((a) => a.date === d).map((a) => (
                <button
                  key={a.item.id + (a.ghost ? d : "")} type="button" draggable={!a.ghost}
                  onDragStart={(e) => { grab.current = 0; e.dataTransfer.setData("text/qg-item", a.item.id); }}
                  onClick={() => setOpenItem(a.item.id)}
                  className={cn("flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[12px]", a.item.done && "line-through opacity-50", a.ghost && "border border-dashed border-line-strong opacity-70")}
                  style={{ background: `color-mix(in oklab, ${colorOf(a.item)} 22%, transparent)` }}
                >
                  {a.item.repeat_rule && <Repeat className="size-3 shrink-0 opacity-60" aria-hidden />}
                  <span className="truncate">{a.item.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        {/* ---- la grille horaire */}
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="relative grid" style={{ ...grid, height: 24 * HOUR }}>
            <div className="relative">
              {Array.from({ length: 23 }, (_, h) => <span key={h} className="num absolute right-1.5 -translate-y-1/2 text-[10.5px] text-faint" style={{ top: (h + 1) * HOUR }}>{pad(h + 1)}:00</span>)}
            </div>
            {days.map((d) => (
              <div
                key={d}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, d, true)}
                onClick={(e) => { if (e.target !== e.currentTarget) return; if (picked) return void setPicked(null); const y = e.clientY - e.currentTarget.getBoundingClientRect().top; setDraft({ date: d, start: clamp(Math.floor(((y / HOUR) * 60) / 30) * 30, 0, 23 * 60) }); }}
                className={cn("relative cursor-cell border-l border-line", d === todayIso && "bg-now/[0.03]")}
                style={{ backgroundImage: "linear-gradient(to bottom, var(--line) 1px, transparent 1px)", backgroundSize: `100% ${HOUR}px` }}
                aria-label={`Journée du ${d}`}
              >
                {layout(timed.filter((e) => e.date === d)).map((ev) => {
                  const duration = resize?.id === ev.item.id && !ev.ghost ? resize.duration : ev.duration;
                  const small = duration <= 30;
                  return (
                    <div
                      key={ev.item.id + (ev.ghost ? d : "")}
                      role="button" tabIndex={0} draggable={!ev.ghost}
                      onDragStart={(e) => { grab.current = ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 60; e.dataTransfer.setData("text/qg-item", ev.item.id); e.dataTransfer.effectAllowed = "move"; }}
                      onClick={(e) => { e.stopPropagation(); setPicked(picked?.id === ev.item.id && picked.date === d ? null : { id: ev.item.id, date: d }); }}
                      onDoubleClick={(e) => { e.stopPropagation(); setPicked(null); setOpenItem(ev.item.id); }}
                      onKeyDown={(e) => e.key === "Enter" && setPicked({ id: ev.item.id, date: d })}
                      title={`${ev.item.title} · ${toTime(ev.start)} – ${toTime(Math.min(ev.start + duration, 24 * 60 - 1))}`}
                      className={cn("group/ev absolute cursor-pointer overflow-hidden rounded-md border-l-[3px] px-1.5 text-left text-[12px] leading-tight outline-none transition-shadow duration-100 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring", small ? "flex items-center gap-1.5 py-0" : "py-1", ev.item.done && "opacity-50", ev.ghost && "border border-l-[3px] border-dashed opacity-65", picked?.id === ev.item.id && picked.date === d && "z-20 opacity-100 shadow-lg ring-2 ring-foreground")}
                      style={{ top: (ev.start / 60) * HOUR + 1, height: Math.max(18, (duration / 60) * HOUR - 2), left: `calc(${(ev.col / ev.cols) * 100}% + 2px)`, width: `calc(${100 / ev.cols}% - 5px)`, borderLeftColor: colorOf(ev.item), background: `color-mix(in oklab, ${colorOf(ev.item)} ${isMeeting(ev.item) ? 30 : 18}%, var(--background))` }}
                    >
                      <span className={cn("flex min-w-0 items-center gap-1 font-medium", ev.item.done && "line-through")}>
                        {isMeeting(ev.item) && <Video className="size-3 shrink-0" aria-hidden />}
                        {ev.item.repeat_rule && <Repeat className="size-3 shrink-0 opacity-60" aria-hidden />}
                        <span className="truncate">{ev.item.title}</span>
                      </span>
                      <span className={cn("num text-[10.5px] text-muted-foreground", small ? "shrink-0" : "block")}>{toTime(ev.start)}{!small && ` – ${toTime(Math.min(ev.start + duration, 24 * 60 - 1))}`}</span>
                      {!ev.ghost && <span onPointerDown={(e) => startResize(e, ev)} onClick={(e) => e.stopPropagation()} draggable={false} className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" aria-hidden />}
                    </div>
                  );
                })}
                {picked?.date === d && (() => {
                  const ev = timed.find((e) => e.item.id === picked.id && e.date === d);
                  if (!ev) return null;
                  const { item } = ev;
                  const date = new Date(`${d}T12:00:00`);
                  const side = days.length === 1 ? "left-2 right-2" : days.indexOf(d) >= days.length - 2 ? "right-[calc(100%+6px)] w-[264px]" : "left-[calc(100%+6px)] w-[264px]";
                  const top = days.length === 1 ? ((ev.start + ev.duration) / 60) * HOUR + 6 : clamp((ev.start / 60) * HOUR, 0, 24 * HOUR - 210);
                  return (
                    <div role="dialog" aria-label={item.title} onClick={(e) => e.stopPropagation()} className={cn("glass-strong absolute z-30 cursor-default rounded-xl p-3 shadow-xl", side)} style={{ top }}>
                      <div className="flex items-start gap-2">
                        <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: colorOf(item) }} aria-hidden />
                        <input key={item.title} defaultValue={item.title} aria-label="Titre" onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); e.stopPropagation(); }} onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== item.title) void itemsStore.update(item.id, { title: t }); }} className="min-w-0 flex-1 bg-transparent text-[14px] leading-snug font-semibold outline-none" />
                        <button type="button" onClick={() => setPicked(null)} aria-label="Fermer" className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:text-foreground"><X className="size-3.5" aria-hidden /></button>
                      </div>
                      <p className="mt-1 pl-[18px] text-[12.5px] text-muted-foreground"><span className="first-letter:uppercase">{DAYS_SHORT[date.getDay()]} {date.getDate()} {MONTHS[date.getMonth()]}</span> · <span className="num">{toTime(ev.start)} – {toTime(Math.min(ev.start + ev.duration, 24 * 60 - 1))}</span></p>
                      <p className="mt-0.5 pl-[18px] text-[12.5px] text-muted-foreground">{item.owner === "both" ? "Les deux" : MEMBERS[item.owner].nick}{item.repeat_rule && <> · <Repeat className="mb-0.5 inline size-3" aria-hidden /> {REPEAT_LABEL[item.repeat_rule].toLowerCase()}</>}{ev.ghost && " · occurrence à venir"}</p>
                      {item.meet_url && <a href={item.meet_url} target="_blank" rel="noreferrer" className="mt-2 ml-[18px] inline-flex h-7 items-center gap-1.5 rounded-md bg-foreground px-2.5 text-[12px] font-semibold text-background"><Video className="size-3.5" aria-hidden /> Rejoindre</a>}
                      <div className="mt-2.5 flex items-center gap-1 border-t border-line pt-2">
                        <button type="button" onClick={() => toggleDone(item)} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium hover:bg-accent"><Check className="size-3.5" aria-hidden /> {item.done ? "Rouvrir" : "Fait"}</button>
                        <button type="button" onClick={() => { setPicked(null); setOpenItem(item.id); }} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium hover:bg-accent"><Maximize2 className="size-3.5" aria-hidden /> Détails</button>
                        <button type="button" onClick={() => remove(item)} className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-bad hover:bg-bad-soft" title="Supprimer (touche Suppr)"><Trash2 className="size-3.5" aria-hidden /> Supprimer</button>
                      </div>
                      {item.repeat_rule && <p className="mt-1.5 text-[11.5px] text-faint">Supprimer efface aussi les occurrences à venir.</p>}
                    </div>
                  );
                })()}
                {draft?.date === d && (
                  <input
                    autoFocus aria-label="Nouvel événement" placeholder="Nouvel événement"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => { if (e.key === "Enter") commitDraft(e.currentTarget.value); else if (e.key === "Escape") setDraft(null); e.stopPropagation(); }}
                    onBlur={(e) => commitDraft(e.currentTarget.value)}
                    className="absolute inset-x-0.5 z-10 rounded-md border border-foreground/40 bg-background px-1.5 text-[12.5px] shadow-lg outline-none"
                    style={{ top: (draft.start / 60) * HOUR + 1, height: HOUR - 2 }}
                  />
                )}
                {d === todayIso && <span className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }} aria-hidden><span className="-ml-1 size-2 rounded-full bg-now" /><span className="h-px flex-1 bg-now" /></span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
