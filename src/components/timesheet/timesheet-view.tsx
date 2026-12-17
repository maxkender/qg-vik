"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { ViewHeader } from "@/components/app/shell";
import { useView } from "@/components/app/view-state";
import { Panel } from "@/components/dashboard/charts";
import { useMe } from "@/components/session-provider";
import { itemsStore, timeCategoriesStore, timeSlotsStore, type TimeSlot } from "@/lib/data";
import { DAYS, addDays, isoDate, isoWeek, monday } from "@/lib/dates";
import { MEMBERS, type Who } from "@/lib/members";
import { useRows } from "@/lib/store";
import { cn } from "@/lib/utils";
import { confirmer } from "@/lib/dialogue";

const SLOTS = Array.from({ length: 36 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const TABS = [{ key: "semaine", label: "Semaine" }, { key: "bilan", label: "Bilan" }, { key: "categories", label: "Catégories" }] as const;
const hours = (slots: number) => `${(slots / 2).toLocaleString("fr-FR")} h`;
const cellInput = "block w-full min-w-0 resize-none overflow-hidden bg-transparent px-2 py-[5px] text-[12.5px] leading-[17px] break-words whitespace-pre-wrap outline-none placeholder:text-faint focus:bg-background focus:shadow-[inset_0_0_0_1.5px_var(--foreground)]";

/** Une case de texte qui passe à la ligne et grandit avec son contenu : tout le texte reste visible. Entrée valide, Maj+Entrée va à la ligne. */
function Cell({ value, readOnly, placeholder, label, onSave }: { value: string; readOnly: boolean; placeholder?: string; label: string; onSave: (v: string | null) => void }) {
  const fit = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(28, el.scrollHeight)}px`;
  };
  return (
    <textarea
      ref={fit}
      rows={1}
      defaultValue={value}
      readOnly={readOnly}
      placeholder={placeholder}
      aria-label={label}
      title={value || placeholder || undefined}
      onInput={(e) => fit(e.currentTarget)}
      onBlur={(e) => { if (e.target.value.trim() !== value) onSave(e.target.value.trim() || null); }}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } }}
      className={cellInput}
    />
  );
}

export function TimesheetView() {
  const me = useMe();
  const router = useRouter();
  const { today } = useView();
  const asked = useSearchParams().get("onglet");
  const tab = TABS.find((t) => t.key === asked)?.key ?? "semaine";
  const [who, setWho] = useState<Who>(me.short);
  const [start, setStart] = useState(() => isoDate(monday(today)));
  const [nowSlot, setNowSlot] = useState<string | null>(null);
  const rows = useRows(timeSlotsStore);
  const categories = [...useRows(timeCategoriesStore)].sort((a, b) => a.sort_order - b.sort_order);
  const items = useRows(itemsStore);

  // Le créneau en cours, pour le surligner.
  useEffect(() => {
    const tick = () => { const d = new Date(); setNowSlot(`${String(d.getHours()).padStart(2, "0")}:${d.getMinutes() < 30 ? "00" : "30"}`); };
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoDate(addDays(new Date(`${start}T12:00:00`), i))), [start]);
  const todayIso = isoDate(today);
  const week = isoWeek(new Date(`${start}T12:00:00`))[1];
  const mine = useMemo(() => new Map(rows.filter((r) => r.who === who && r.date >= days[0] && r.date <= days[6]).map((r) => [`${r.date}|${r.slot}`, r])), [rows, who, days]);
  const colorOf = (name: string | null) => categories.find((c) => c.name === name)?.color;
  // Ce que le calendrier prévoit sur un créneau : proposé en gris dans « À faire ».
  const planned = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of items) {
      if (!i.at_time || !i.bucket.startsWith("d:") || i.done || (i.owner !== who && i.owner !== "both")) continue;
      const startMin = Number(i.at_time.slice(0, 2)) * 60 + Number(i.at_time.slice(3, 5));
      for (let m = Math.floor(startMin / 30) * 30; m < startMin + (i.duration_min ?? 30); m += 30) map.set(`${i.bucket.slice(2)}|${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 ? "30" : "00"}`, i.title);
    }
    return map;
  }, [items, who]);

  const editable = who === me.short;
  function save(date: string, slot: string, patch: Partial<Pick<TimeSlot, "plan" | "done" | "category">>) {
    const prev = mine.get(`${date}|${slot}`);
    const next = { who, date, slot, plan: prev?.plan ?? null, done: prev?.done ?? null, category: prev?.category ?? null, ...patch };
    if (prev && prev.plan === next.plan && prev.done === next.done && prev.category === next.category) return;
    if (!prev && !next.plan && !next.done && !next.category) return;
    void timeSlotsStore.upsert({ ...next, updated_at: new Date().toISOString() });
  }

  // ---- bilan de la semaine
  const used = [...mine.values()];
  const tracked = used.filter((r) => r.done || r.category);
  const byCategory = [...tracked.reduce((m, r) => m.set(r.category ?? "Sans catégorie", (m.get(r.category ?? "Sans catégorie") ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  const plannedSlots = used.filter((r) => r.plan).length, kept = used.filter((r) => r.plan && r.done).length;

  function addCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    if (!name || categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) return;
    void timeCategoriesStore.insert({ name, color: "#8b8f98", sort_order: Math.max(0, ...categories.map((c) => c.sort_order)) + 1 });
    e.currentTarget.reset();
  }
  const seg = (on: boolean) => cn("h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors duration-100", on ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader title="Productivité" eyebrow={<>S{week} · du <span className="num">{days[0].slice(8)}/{days[0].slice(5, 7)}</span> au <span className="num">{days[6].slice(8)}/{days[6].slice(5, 7)}</span></>}>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="tablist">
          {TABS.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => router.replace(`/temps?onglet=${t.key}`)} className={seg(tab === t.key)}>{t.label}</button>)}
        </div>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]" role="group" aria-label="Feuille de">
          {(Object.keys(MEMBERS) as Who[]).map((w) => <button key={w} type="button" aria-pressed={who === w} onClick={() => setWho(w)} className={seg(who === w)}>{MEMBERS[w].nick}</button>)}
        </div>
        <div className="flex items-center rounded-[10px] border border-line bg-glass p-[3px]">
          <button type="button" onClick={() => setStart(isoDate(addDays(new Date(`${start}T12:00:00`), -7)))} aria-label="Semaine d'avant" className="grid size-[26px] place-items-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /></button>
          <button type="button" onClick={() => setStart(isoDate(monday(today)))} className="num h-[26px] rounded-[7px] px-2.5 text-[12.5px] font-medium hover:bg-accent">S{week}</button>
          <button type="button" onClick={() => setStart(isoDate(addDays(new Date(`${start}T12:00:00`), 7)))} aria-label="Semaine d'après" className="grid size-[26px] place-items-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground"><ChevronRight className="size-4" aria-hidden /></button>
        </div>
      </ViewHeader>

      {tab === "semaine" && (
        <div className="glass mx-2 mb-2 min-h-0 flex-1 overflow-auto rounded-2xl md:mx-6 md:mb-4">
          <table className="border-separate border-spacing-0 text-[12.5px]">
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 w-14 border-b border-line bg-background" />
                {days.map((d) => { const date = new Date(`${d}T12:00:00`); return <th key={d} colSpan={3} className={cn("border-b border-l-2 border-line bg-background px-2 py-2 text-left text-[13px] font-semibold first-letter:uppercase", d === todayIso && "text-now")}>{DAYS[date.getDay()]} <span className="num font-normal text-muted-foreground">{d.slice(8)}/{d.slice(5, 7)}</span></th>; })}
              </tr>
              <tr className="text-[10.5px] tracking-[0.04em] text-faint uppercase">
                <th className="sticky left-0 z-30 border-b border-line bg-background" />
                {days.map((d) => ["À faire", "Ce que j'ai fait", "Catégorie"].map((h, i) => <th key={d + h} className={cn("border-b border-line bg-background px-2 py-1.5 text-left font-semibold whitespace-nowrap", i === 0 ? "min-w-[150px] border-l-2" : i === 1 ? "min-w-[170px] border-l" : "min-w-[112px] border-l")}>{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {SLOTS.map((slot) => (
                <tr key={slot} className="h-7 align-top">
                  <th className={cn("num sticky left-0 z-10 border-b border-line bg-background px-2 text-right text-[11px] font-medium", slot.endsWith("00") ? "text-muted-foreground" : "text-faint")}>{slot}</th>
                  {days.map((d) => {
                    const r = mine.get(`${d}|${slot}`);
                    const live = d === todayIso && slot === nowSlot;
                    const color = colorOf(r?.category ?? null);
                    const base = cn("border-b border-line p-0", live && "bg-now/[0.07]");
                    return [
                      <td key={d + "p"} className={cn(base, "border-l-2 bg-muted/40")}><Cell key={r?.plan ?? ""} value={r?.plan ?? ""} readOnly={!editable} placeholder={planned.get(`${d}|${slot}`) ?? ""} label={`À faire, ${d} ${slot}`} onSave={(v) => save(d, slot, { plan: v })} /></td>,
                      <td key={d + "d"} className={cn(base, "border-l")}><Cell key={r?.done ?? ""} value={r?.done ?? ""} readOnly={!editable} label={`Fait, ${d} ${slot}`} onSave={(v) => save(d, slot, { done: v })} /></td>,
                      <td key={d + "c"} className={cn(base, "border-l")} style={color ? { background: `color-mix(in oklab, ${color} 16%, transparent)` } : undefined}>
                        <select value={r?.category ?? ""} disabled={!editable} aria-label={`Catégorie, ${d} ${slot}`} onChange={(e) => save(d, slot, { category: e.target.value || null })} className="h-full w-full cursor-pointer appearance-none bg-transparent px-2 text-[12px] font-medium outline-none disabled:cursor-default" style={color ? { color } : undefined}>
                          <option value="" />
                          {categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                          {r?.category && !categories.some((c) => c.name === r.category) && <option value={r.category}>{r.category}</option>}
                        </select>
                      </td>,
                    ];
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "bilan" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-24 md:px-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {([["Temps noté", hours(tracked.length)], ["Créneaux prévus", hours(plannedSlots)], ["Prévu et fait", plannedSlots ? `${Math.round((kept / plannedSlots) * 100)} %` : "–"], ["Sans catégorie", hours(tracked.filter((r) => !r.category).length)]] as const).map(([label, value]) => (
              <div key={label} className="glass min-w-0 rounded-2xl p-4"><p className="truncate text-[12.5px] text-muted-foreground">{label}</p><p className="num mt-1.5 text-[24px] leading-none font-medium">{value}</p></div>
            ))}
          </div>
          <Panel title="Par catégorie">
            {byCategory.length ? (
              <ul className="space-y-2.5">
                {byCategory.map(([name, n]) => (
                  <li key={name} className="grid grid-cols-[minmax(90px,160px)_1fr_auto] items-center gap-3 text-[13px]">
                    <span className="truncate">{name}</span>
                    <span className="block h-3 rounded-[4px]" style={{ width: `${(n / byCategory[0][1]) * 100}%`, background: colorOf(name) ?? "var(--line-strong)" }} />
                    <span className="num text-right">{hours(n)} <span className="text-muted-foreground">· {Math.round((n / tracked.length) * 100)} %</span></span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-muted-foreground">Rien de noté cette semaine.</p>}
          </Panel>
          <Panel title="Par jour">
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] border-collapse text-[13px]">
              <thead><tr className="border-b border-line text-[11px] tracking-[0.04em] text-faint uppercase"><th className="px-2.5 py-2 text-left font-semibold">Jour</th><th className="px-2.5 py-2 text-right font-semibold">Prévu</th><th className="px-2.5 py-2 text-right font-semibold">Noté</th><th className="px-2.5 py-2 text-left font-semibold">Surtout</th></tr></thead>
              <tbody>{days.map((d) => { const list = used.filter((r) => r.date === d); const done = list.filter((r) => r.done || r.category); const top = [...done.reduce((m, r) => m.set(r.category ?? "–", (m.get(r.category ?? "–") ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0]; return <tr key={d} className="border-b border-line last:border-0"><td className={cn("px-2.5 py-2 font-medium first-letter:uppercase", d === todayIso && "text-now")}>{DAYS[new Date(`${d}T12:00:00`).getDay()]}</td><td className="num px-2.5 py-2 text-right">{hours(list.filter((r) => r.plan).length)}</td><td className="num px-2.5 py-2 text-right">{hours(done.length)}</td><td className="px-2.5 py-2 text-muted-foreground">{top ? `${top[0]} · ${hours(top[1])}` : ""}</td></tr>; })}</tbody>
            </table></div>
          </Panel>
        </div>
      )}

      {tab === "categories" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 md:px-6">
          <Panel className="max-w-xl">
            <ul className="divide-y divide-line">
              {categories.map((c) => (
                <li key={c.name} className="flex items-center gap-3 py-2">
                  <input type="color" value={c.color} aria-label={`Couleur de ${c.name}`} onChange={(e) => void timeCategoriesStore.update(c.name, { color: e.target.value })} className="size-6 shrink-0 cursor-pointer rounded-md border border-line bg-transparent p-0" />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{c.name}</span>
                  <button type="button" aria-label={`Supprimer ${c.name}`} onClick={() => void confirmer(`Supprimer la catégorie « ${c.name} » ? Les créneaux déjà notés la gardent.`).then((ok) => ok && void timeCategoriesStore.remove(c.name))} className="grid size-7 place-items-center rounded-md text-faint hover:text-bad"><Trash2 className="size-3.5" aria-hidden /></button>
                </li>
              ))}
            </ul>
            <form onSubmit={addCategory} className="mt-2 flex gap-2">
              <input name="name" placeholder="Nouvelle catégorie" aria-label="Nouvelle catégorie" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-glass px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-line-strong" />
              <button type="submit" aria-label="Ajouter" className="grid size-9 place-items-center rounded-lg border border-line hover:border-line-strong"><Plus className="size-4" aria-hidden /></button>
            </form>
          </Panel>
        </div>
      )}
    </div>
  );
}
