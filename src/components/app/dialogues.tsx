"use client";

import { useState, useSyncExternalStore } from "react";
import { Dialog as D } from "radix-ui";
import { abonner, courante, repondre } from "@/lib/dialogue";
import { cn } from "@/lib/utils";

export function Dialogues() {
  const d = useSyncExternalStore(abonner, courante, () => null);
  if (!d) return null;
  return <Boite key={d.id} d={d} />;
}

function Boite({ d }: { d: NonNullable<ReturnType<typeof courante>> }) {
  const [texte, setTexte] = useState(d.kind === "prompt" ? d.defaut : "");
  const valider = () => repondre(d.id, d.kind === "prompt" ? texte : true);
  const annuler = () => repondre(d.id, d.kind === "prompt" ? null : false);
  return (
    <D.Root open onOpenChange={(o) => !o && annuler()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[90] bg-black/25 backdrop-blur-[2px]" />
        <D.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { if (d.kind === "confirm") { e.preventDefault(); (document.querySelector("[data-dlg-ok]") as HTMLElement | null)?.focus(); } }}
          className="fixed left-1/2 top-1/2 z-[91] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-background/95 p-5 shadow-2xl backdrop-blur-xl"
        >
          <D.Title className="whitespace-pre-line text-[14px] leading-relaxed text-foreground">{d.message}</D.Title>
          <form onSubmit={(e) => { e.preventDefault(); valider(); }}>
            {d.kind === "prompt" && (
              <input autoFocus value={texte} onChange={(e) => setTexte(e.target.value)} onFocus={(e) => e.target.select()} className="mt-3 h-9 w-full rounded-lg border border-line bg-transparent px-3 text-[13px] outline-none focus:border-foreground" />
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={annuler} className="h-8 rounded-lg border border-line px-3 text-[13px] text-muted-foreground hover:text-foreground">Annuler</button>
              <button type="submit" data-dlg-ok className={cn("h-8 rounded-lg px-3 text-[13px] font-medium hover:opacity-90", d.kind === "confirm" && d.danger ? "bg-bad text-white" : "bg-foreground text-background")}>{d.ok}</button>
            </div>
          </form>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
