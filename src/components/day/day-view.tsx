"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Check, ChevronLeft, ChevronRight, Clock, GripVertical, Plus, Undo2, Video, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { ViewHeader } from "@/components/app/shell";
import { useView } from "@/components/app/view-state";
import { useMe } from "@/components/session-provider";
import { itemsStore } from "@/lib/data";
import { DAYS, MONTHS, addDays, bucketLabel, cap, isoDate, isLate } from "@/lib/dates";
import { byOrder, createItem, orderBetween, PRIO_LABEL, toggleDone } from "@/lib/items";
import { MEMBERS } from "@/lib/members";
import { useRows } from "@/lib/store";
import type { Item, Prio } from "@/lib/types";
import { cn } from "@/lib/utils";
import { demander } from "@/lib/dialogue";

const HOUR = 64; // hauteur d'une heure, en pixels
const FROM = 6, TO = 24; // la journée affichée : 6 h → minuit
const SNAP = 15;
const DURATIONS = [15, 30, 45, 60, 90, 120];
const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dur = (i: Item) => i.duration_min ?? 30;
const hm = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${pad(m % 60)}` : ""}`);
const colorOf = (i: Item) => (i.owner === "both" ? "var(--both, #8b8f98)" : MEMBERS[i.owner].color);
const KEY = "text/qg-item";

/**
 * Ma journée : la liste du jour dans l'ordre où je veux la faire, à gauche, et la journée heure par heure, à droite.
 * On glisse une tâche dans la liste pour la ranger, sur la grille pour lui donner une heure, et « Caler ma journée »
 * pose toute la liste dans les trous de l'agenda, dans l'ordre.
 */
export function DayView() {
  const me = useMe();
  const { today, sees, setOpenItem } = useView();
  const all = useRows(itemsStore);
  const todayIso = isoDate(today);
  const [date, setDate] = useState(todayIso);
  const [now, setNow] = useState(() => new Date());
  const [over, setOver] = useState<{ zone: "list"; index: number } | { zone: "grid"; start: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grab = useRef(0);
  const dragged = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [allLate, setAllLate] = useState(false);
  const [dropDay, setDropDay] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const h = date === todayIso ? Math.max(FROM, new Date().getHours() - 1) : 8;
    scroller.current?.scrollTo({ top: (h - FROM) * HOUR, behavior: "smooth" });
  }, [date, todayIso]);

  const bucket = `d:${date}`;
  const isToday = date === todayIso;
  const mine = (i: Item) => !i.parent_id && sees(i.owner);
  const dayItems = useMemo(() => all.filter((i) => i.bucket === bucket && mine(i)), [all, bucket, sees]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = dayItems.filter((i) => !i.at_time).sort(byOrder);
  const timed = dayItems.filter((i) => i.at_time).sort((a, b) => a.at_time!.localeCompare(b.at_time!));
  const late = isToday ? all.filter((i) => mine(i) && !i.done && i.bucket.startsWith("d:") && i.bucket < bucket).sort(byOrder) : [];
  // Toutes mes tâches à faire (celles du tableau « À faire ») qui ne sont pas déjà dans cette journée, par priorité.
  const lateIds = new Set(late.map((i) => i.id));
  const PRIO_RANK: Record<Prio, number> = { urgent: 0, doing: 1, normal: 2, later: 3 };
  const todoList = all
    .filter((i) => mine(i) && !i.done && i.bucket !== bucket && !lateIds.has(i.id))
    .sort((a, b) => PRIO_RANK[a.prio] - PRIO_RANK[b.prio] || byOrder(a, b));

  const done = dayItems.filter((i) => i.done).length;
  const planned = dayItems.filter((i) => !i.done).reduce((a, i) => a + dur(i), 0);
  const d = new Date(`${date}T12:00:00`);
  const label = isToday ? "Aujourd'hui" : date === isoDate(addDays(today, 1)) ? "Demain" : cap(DAYS[d.getDay()]);

  // ------------------------------------------------------------ glisser
  const start = (e: DragEvent, id: string, offset = 0) => {
    dragged.current = id;
    setDragId(id);
    grab.current = offset;
    e.dataTransfer.setData(KEY, id);
    e.dataTransfer.effectAllowed = "move";
  };
  const end = () => { dragged.current = null; setDragId(null); setOver(null); setDropDay(null); };
  /** Lâchée sur « Aujourd'hui », « Demain » ou « Sans date » : seule l'échéance change, la tâche reste sur le tableau « À faire ». */
  function dropOnDay(e: DragEvent, target: string) {
    e.preventDefault();
    const item = itemOf(e);
    end();
    if (!item) return;
    void itemsStore.update(item.id, { bucket: target, at_time: null });
    toast(`« ${item.title} » → ${target === "inbox" ? "sans date" : target === `d:${todayIso}` ? "aujourd'hui" : target === `d:${isoDate(addDays(today, 1))}` ? "demain" : bucketLabel(target, today)}`);
  }
  const itemOf = (e: DragEvent) => all.find((i) => i.id === (e.dataTransfer.getData(KEY) || dragged.current));

  function dropList(e: DragEvent, index: number) {
    e.preventDefault();
    const item = itemOf(e);
    end();
    if (!item) return;
    const rest = plan.filter((i) => i.id !== item.id);
    void itemsStore.update(item.id, { bucket, at_time: null, sort_order: orderBetween(rest[index - 1]?.sort_order, rest[index]?.sort_order) });
  }
  const gridMinute = (e: DragEvent<HTMLDivElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    return clamp(Math.round(((y / HOUR) * 60 - grab.current) / SNAP) * SNAP + FROM * 60, FROM * 60, TO * 60 - SNAP);
  };
  function dropGrid(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const item = itemOf(e);
    const at = gridMinute(e);
    end();
    if (item) void itemsStore.update(item.id, { bucket, at_time: toTime(at) });
  }

  // ------------------------------------------------- caler ma journée
  /** Pose les tâches de la liste, dans l'ordre, dans les trous de l'agenda (à partir de maintenant pour aujourd'hui). */
  function autoPlan() {
    const todo = plan.filter((i) => !i.done);
    if (!todo.length) return;
    const busy = timed.map((i) => [toMin(i.at_time!), toMin(i.at_time!) + dur(i)] as const);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let t = Math.max(9 * 60, isToday ? Math.ceil(nowMin / SNAP) * SNAP : 9 * 60);
    const before: { id: string; at_time: string | null }[] = [];
    let placed = 0;
    for (const item of todo) {
      const len = dur(item);
      for (let guard = 0; guard < 200; guard++) {
        const hit = busy.find(([a, b]) => t < b && t + len > a);
        if (!hit) break;
        t = hit[1];
      }
      if (t + len > 23 * 60) break;
      before.push({ id: item.id, at_time: null });
      busy.push([t, t + len]);
      void itemsStore.update(item.id, { at_time: toTime(t) });
      t += len;
      placed++;
    }
    toast(`${placed} tâche${placed > 1 ? "s" : ""} calée${placed > 1 ? "s" : ""} dans la journée`, {
      description: placed < todo.length ? `${todo.length - placed} ne tiennent pas avant 23 h.` : undefined,
      action: { label: "Annuler", onClick: () => before.forEach((b) => void itemsStore.update(b.id, { at_time: null })) },
    });
  }
  function clearTimes() {
    const list = timed.filter((i) => !i.done && i.category !== "reunion" && !i.meet_url);
    if (!list.length) return;
    const saved = list.map((i) => ({ id: i.id, at_time: i.at_time }));
    list.forEach((i) => void itemsStore.update(i.id, { at_time: null }));
    toast("Horaires retirés", { description: "Les réunions restent en place.", action: { label: "Annuler", onClick: () => saved.forEach((s) => void itemsStore.update(s.id, { at_time: s.at_time })) } });
  }

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    let title = input.value.trim();
    if (!title) return;
    // « 45m » ou « 1h30 » à la fin du titre : la durée.
    let duration = 30;
    const m = title.match(/\s(\d+)\s?(?:min|m)$|\s(\d+)h(\d{2})?$/i);
    if (m) {
      duration = m[1] ? Number(m[1]) : Number(m[2]) * 60 + Number(m[3] ?? 0);
      title = title.slice(0, m.index).trim();
    }
    createItem({ title, bucket, owner: me.short, duration_min: clamp(duration, 5, 480), created_by: me.id, sort_order: orderBetween(plan.at(-1)?.sort_order, undefined) });
    input.value = "";
  }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nextUp = isToday ? timed.find((i) => !i.done && toMin(i.at_time!) + dur(i) > nowMin) : undefined;
  const iconBtn = "grid size-[26px] place-items-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground";

  // ------------------------------------------------------------ une ligne
  const row = (item: Item, index?: number, ghost?: "late" | "todo") => (
    <li key={item.id}
      draggable
      onDragStart={(e) => start(e, item.id)}
      onDragEnd={end}
      onDragOver={(e) => { if (index === undefined) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setOver({ zone: "list", index: e.clientY < r.top + r.height / 2 ? index : index + 1 }); }}
      onDrop={(e) => index !== undefined && over?.zone === "list" && dropList(e, over.index)}
      className={cn("group/row relative flex items-center gap-2 rounded-xl border border-transparent px-1.5 py-1.5 transition-colors duration-100 hover:border-line hover:bg-glass", item.done && "opacity-50", dragId === item.id && "opacity-40")}
    >
      {over?.zone === "list" && index !== undefined && over.index === index && <span className="absolute inset-x-2 -top-[3px] h-[2px] rounded-full bg-now" aria-hidden />}
      <GripVertical className="size-3.5 shrink-0 cursor-grab text-faint opacity-0 group-hover/row:opacity-100" aria-hidden />
      <button type="button" onClick={() => void toggleDone(item)} aria-label={item.done ? "Rouvrir" : "Fait"} className={cn("grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-100", item.done ? "border-foreground bg-foreground text-background" : "border-line-strong hover:border-foreground")}>
        {item.done && <Check className="size-3" strokeWidth={3} aria-hidden />}
      </button>
      {index !== undefined && <span className="num w-4 shrink-0 text-right text-[11px] text-faint">{index + 1}</span>}
      <button type="button" onClick={() => setOpenItem(item.id)} className={cn("min-w-0 flex-1 truncate text-left text-[13.5px]", item.done && "line-through")}>
        {item.title}
      </button>
      {ghost === "late" && <span className="shrink-0 text-[11px] font-medium text-bad">en retard</span>}
      {ghost === "todo" && (
        <span className={cn("num shrink-0 text-[11px] font-medium", isLate(item.bucket, today) ? "text-bad" : item.prio === "urgent" ? "text-bad" : item.prio === "doing" ? "text-now" : "text-muted-foreground")}>
          {item.bucket === "inbox" ? PRIO_LABEL[item.prio].toLowerCase() : bucketLabel(item.bucket, today)}
        </span>
      )}
      {ghost ? (
        <button type="button" onClick={() => void itemsStore.update(item.id, { bucket, at_time: null, sort_order: orderBetween(plan.at(-1)?.sort_order, undefined) })} aria-label={`Ajouter « ${item.title} » à la journée`} className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><Plus className="size-3.5" aria-hidden /></button>
      ) : (
        <button type="button" title="Durée" onClick={() => void itemsStore.update(item.id, { duration_min: DURATIONS[(DURATIONS.indexOf(dur(item)) + 1) % DURATIONS.length] })} className="num h-6 shrink-0 rounded-md px-1.5 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground">{hm(dur(item))}</button>
      )}
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: colorOf(item) }} aria-hidden />
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader title="Ma journée" eyebrow={`${cap(DAYS[d.getDay()])} ${d.getDate()} ${MONTHS[d.getMonth()]}`}>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]">
          <button type="button" onClick={() => setDate(isoDate(addDays(d, -1)))} aria-label="Jour d'avant" className={iconBtn}><ChevronLeft className="size-4" aria-hidden /></button>
          <button type="button" aria-pressed={isToday} onClick={() => setDate(todayIso)} onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setDropDay(`d:${todayIso}`); }} onDragLeave={() => setDropDay((v) => (v === `d:${todayIso}` ? null : v))} onDrop={(e) => dropOnDay(e, `d:${todayIso}`)} className={cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium", isToday ? "bg-foreground text-background" : "hover:bg-accent", dropDay === `d:${todayIso}` && "ring-2 ring-now")}>Aujourd&apos;hui</button>
          <button type="button" aria-pressed={label === "Demain"} onClick={() => setDate(isoDate(addDays(today, 1)))} onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setDropDay(`d:${isoDate(addDays(today, 1))}`); }} onDragLeave={() => setDropDay((v) => (v === `d:${isoDate(addDays(today, 1))}` ? null : v))} onDrop={(e) => dropOnDay(e, `d:${isoDate(addDays(today, 1))}`)} className={cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium", label === "Demain" ? "bg-foreground text-background" : "hover:bg-accent", dropDay === `d:${isoDate(addDays(today, 1))}` && "ring-2 ring-now")}>Demain</button>
          <button type="button" onClick={() => setDate(isoDate(addDays(d, 1)))} aria-label="Jour d'après" className={iconBtn}><ChevronRight className="size-4" aria-hidden /></button>
        </div>
      </ViewHeader>

      <div className="mx-2 mb-2 grid min-h-0 flex-1 grid-cols-1 gap-3 md:mx-6 md:mb-4 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
        {/* ---- la liste du jour, dans l'ordre */}
        <section className="glass flex min-h-0 flex-col overflow-hidden rounded-2xl">
          <header className="flex items-center gap-2 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold">{label}</h2>
              <p className="num text-[11.5px] text-muted-foreground">{done}/{dayItems.length} faites · {hm(planned)} prévues</p>
            </div>
            <button type="button" onClick={autoPlan} disabled={!plan.some((i) => !i.done)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[12.5px] font-semibold text-background disabled:opacity-30"><Wand2 className="size-3.5" aria-hidden /> Caler ma journée</button>
            <button type="button" onClick={clearTimes} title="Retirer les horaires (sauf réunions)" aria-label="Retirer les horaires" className="grid size-8 place-items-center rounded-lg border border-line text-muted-foreground hover:border-line-strong hover:text-foreground"><Undo2 className="size-3.5" aria-hidden /></button>
          </header>
          {dragId && (
            <div className="grid grid-cols-3 gap-1.5 border-b border-line bg-glass px-3 py-2">
              {([[`d:${todayIso}`, "Aujourd'hui"], [`d:${isoDate(addDays(today, 1))}`, "Demain"], ["inbox", "Sans date"]] as const).map(([target, text]) => (
                <div key={target} onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setDropDay(target); }} onDragLeave={() => setDropDay((v) => (v === target ? null : v))} onDrop={(e) => dropOnDay(e, target)} className={cn("grid h-9 place-items-center rounded-lg border border-dashed border-line-strong text-[12.5px] font-medium text-muted-foreground transition-colors duration-100", dropDay === target && "border-now bg-now/[0.08] text-now")}>
                  {text}
                </div>
              ))}
            </div>
          )}
          {nextUp && (
            <p className="flex items-center gap-2 border-b border-line bg-now/[0.06] px-4 py-2 text-[12.5px]">
              <Clock className="size-3.5 text-now" aria-hidden />
              <span className="text-muted-foreground">{toMin(nextUp.at_time!) <= nowMin ? "Maintenant" : `À ${nextUp.at_time!.slice(0, 5)}`}</span>
              <span className="truncate font-medium">{nextUp.title}</span>
            </p>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2" onDragOver={(e) => { e.preventDefault(); if (e.target === e.currentTarget) setOver({ zone: "list", index: plan.length }); }} onDrop={(e) => dropList(e, over?.zone === "list" ? over.index : plan.length)}>
            <ol className="flex flex-col">
              {plan.map((item, index) => row(item, index))}
              {over?.zone === "list" && over.index === plan.length && <li className="mx-2 h-[2px] rounded-full bg-now" aria-hidden />}
            </ol>
            {!plan.length && <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">{timed.length ? "Tout est calé dans la journée." : "Rien de prévu. Ajoute une tâche ou glisses-en une ici."}</p>}
            <form onSubmit={add} className="mt-1 flex items-center gap-2 rounded-xl px-2 py-1.5 focus-within:bg-glass">
              <Plus className="size-4 shrink-0 text-faint" aria-hidden />
              <input name="t" placeholder="Ajouter… (ex. Appel Ruul 45m)" aria-label="Nouvelle tâche du jour" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
            </form>

            {late.length > 0 && (
              <>
                <h3 className="mt-4 px-2 text-[11px] font-semibold tracking-wide text-bad uppercase">En retard</h3>
                <ul className="flex flex-col">{(allLate ? late : late.slice(0, 5)).map((i) => row(i, undefined, "late"))}</ul>
                {late.length > 5 && <button type="button" onClick={() => setAllLate((v) => !v)} className="mt-0.5 px-3 text-[12px] text-muted-foreground underline underline-offset-4 hover:text-foreground">{allLate ? "Réduire" : `Voir les ${late.length - 5} autres`}</button>}
              </>
            )}
            {todoList.length > 0 && (
              <>
                <h3 className="mt-4 flex items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  À faire <span className="num font-medium text-faint">{todoList.length}</span>
                </h3>
                <ul className="flex flex-col">{todoList.map((i) => row(i, undefined, "todo"))}</ul>
              </>
            )}
          </div>
        </section>

        {/* ---- la journée heure par heure */}
        <section className="glass flex min-h-[420px] flex-col overflow-hidden rounded-2xl">
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
            <div className="relative grid grid-cols-[52px_minmax(0,1fr)]" style={{ height: (TO - FROM) * HOUR }}>
              <div className="relative">
                {Array.from({ length: TO - FROM - 1 }, (_, h) => <span key={h} className="num absolute right-2 -translate-y-1/2 text-[10.5px] text-faint" style={{ top: (h + 1) * HOUR }}>{pad(FROM + h + 1)}:00</span>)}
              </div>
              <div
                onDragOver={(e) => { e.preventDefault(); setOver({ zone: "grid", start: gridMinute(e) }); }}
                onDragLeave={(e) => e.currentTarget === e.target && setOver(null)}
                onDrop={dropGrid}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return;
                  const at = clamp(Math.floor((((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 60) / 30) * 30 + FROM * 60, FROM * 60, TO * 60 - 30);
                  void demander(`Nouveau créneau à ${toTime(at)}`).then((title) => {
                    if (title?.trim()) createItem({ title: title.trim(), bucket, at_time: toTime(at), duration_min: 30, owner: me.short, created_by: me.id });
                  });
                }}
                className="relative cursor-cell border-l border-line"
                style={{ backgroundImage: "linear-gradient(to bottom, var(--line) 1px, transparent 1px)", backgroundSize: `100% ${HOUR}px` }}
                aria-label="La journée heure par heure"
              >
                {over?.zone === "grid" && (() => {
                  const item = all.find((i) => i.id === dragId);
                  return <div className="pointer-events-none absolute inset-x-2 rounded-lg border-2 border-dashed border-now/60 bg-now/[0.06]" style={{ top: ((over.start - FROM * 60) / 60) * HOUR, height: ((item ? dur(item) : 30) / 60) * HOUR }}><span className="num absolute top-1 left-2 text-[11px] font-semibold text-now">{toTime(over.start)}</span></div>;
                })()}
                {timed.map((item) => {
                  const top = ((toMin(item.at_time!) - FROM * 60) / 60) * HOUR;
                  const h = Math.max(22, (dur(item) / 60) * HOUR - 3);
                  const meeting = item.category === "reunion" || Boolean(item.meet_url);
                  return (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={(e) => start(e, item.id, ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) * 60)}
                      onDragEnd={end}
                      onClick={(e) => { e.stopPropagation(); setOpenItem(item.id); }}
                      className={cn("group/ev absolute inset-x-2 flex cursor-grab gap-2 overflow-hidden rounded-lg border-l-[3px] px-2 text-[12.5px] leading-tight transition-shadow duration-100 hover:shadow-md", h < 34 ? "items-center py-0" : "flex-col gap-0.5 py-1.5", item.done && "opacity-50", dragId === item.id && "opacity-40")}
                      style={{ top: top + 1, height: h, borderLeftColor: colorOf(item), background: `color-mix(in oklab, ${colorOf(item)} ${meeting ? 28 : 16}%, var(--background))` }}
                    >
                      <span className={cn("flex min-w-0 items-center gap-1.5 font-medium", item.done && "line-through")}>
                        <button type="button" onClick={(e) => { e.stopPropagation(); void toggleDone(item); }} aria-label={item.done ? "Rouvrir" : "Fait"} className={cn("grid size-3.5 shrink-0 place-items-center rounded-full border", item.done ? "border-foreground bg-foreground text-background" : "border-foreground/40 hover:border-foreground")}>{item.done && <Check className="size-2.5" strokeWidth={3} aria-hidden />}</button>
                        {meeting && <Video className="size-3 shrink-0" aria-hidden />}
                        <span className="truncate">{item.title}</span>
                      </span>
                      <span className="num shrink-0 text-[10.5px] text-muted-foreground">{item.at_time!.slice(0, 5)} – {toTime(Math.min(toMin(item.at_time!) + dur(item), 24 * 60 - 1))}</span>
                    </div>
                  );
                })}
                {isToday && nowMin >= FROM * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: ((nowMin - FROM * 60) / 60) * HOUR }}>
                    <span className="absolute -top-[4px] -left-[4px] size-2 rounded-full bg-now" />
                    <span className="block h-[2px] bg-now" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
