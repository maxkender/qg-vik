"use client";

import { useState, type FormEvent } from "react";
import { ListChecks, Plus, Trash2, X } from "lucide-react";
import { devItemsStore } from "@/lib/data";
import type { DevCheckItem } from "@/lib/dev/types";
import { newId, useRows } from "@/lib/store";
import { confirmer } from "@/lib/dialogue";

/** « À toujours avoir » : les standards de toutes les apps Vik (CGU, demande de note…), modifiables ici. */
export function AlwaysButton() {
  const [open, setOpen] = useState(false);
  const n = useRows(devItemsStore).filter((i) => i.etape === "toujours").length;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="À toujours avoir sur chaque app" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:border-line-strong">
        <ListChecks className="size-4" aria-hidden /> À toujours avoir <span className="num text-muted-foreground">{n}</span>
      </button>
      {open && <AlwaysPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function AlwaysPanel({ onClose }: { onClose: () => void }) {
  const items = useRows(devItemsStore).filter((i) => i.etape === "toujours").sort((a, b) => a.sort_order - b.sort_order);
  const all = useRows(devItemsStore);
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("t") as HTMLInputElement;
    const titre = input.value.trim();
    if (!titre) return;
    void devItemsStore.insert({ id: newId(), titre, etape: "toujours", auto_key: null, aide: null, sort_order: Math.max(0, ...all.map((i) => i.sort_order)) + 1, created_at: new Date().toISOString() });
    input.value = "";
  }
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onPointerDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-label="À toujours avoir">
      <div className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-line bg-background p-5 shadow-xl">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[18px] font-semibold">À toujours avoir</p>
          <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent"><X className="size-4" aria-hidden /></button>
        </div>
        <p className="mt-1 text-[12.5px] text-muted-foreground">Sur chaque app. Ce qui manque à une app part dans ses propositions de version et dans le prompt Claude.</p>
        <ul className="mt-4 flex flex-col divide-y divide-line">
          {items.map((i) => <Row key={i.id} item={i} />)}
        </ul>
        <form onSubmit={add} className="mt-2 flex items-center gap-2 rounded-lg border border-line px-2.5 py-2 focus-within:border-line-strong">
          <Plus className="size-4 shrink-0 text-faint" aria-hidden />
          <input name="t" autoFocus placeholder="Ajouter (ex. : CGV sur le paywall)" aria-label="Nouveau point" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
        </form>
      </div>
    </div>
  );
}

function Row({ item }: { item: DevCheckItem }) {
  const save = (patch: Partial<DevCheckItem>) => void devItemsStore.update(item.id, patch);
  return (
    <li className="group/al flex items-start gap-2 py-2">
      <div className="min-w-0 flex-1">
        <input defaultValue={item.titre} aria-label="Point" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== item.titre) save({ titre: v }); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="w-full rounded-md bg-transparent px-1 py-0.5 text-[13.5px] outline-none focus:bg-glass" />
        <input defaultValue={item.aide ?? ""} placeholder="Précision (facultatif)" aria-label="Précision" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== item.aide) save({ aide: v }); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="w-full rounded-md bg-transparent px-1 py-0.5 text-[12px] text-muted-foreground outline-none placeholder:text-faint focus:bg-glass" />
      </div>
      <button type="button" aria-label={`Supprimer « ${item.titre} »`} onClick={() => void confirmer(`Supprimer « ${item.titre} » pour toutes les apps ?`).then((ok) => ok && void devItemsStore.remove(item.id))} className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:text-bad"><Trash2 className="size-3.5" aria-hidden /></button>
    </li>
  );
}
