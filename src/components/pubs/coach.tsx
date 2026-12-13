"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, RotateCcw, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "model"; text: string };
const SUGGESTIONS = ["Comment structurer mon premier test ?", "Quels formats tester pour cette app ?", "Analyse mes résultats : quoi couper, quoi doubler ?", "Mon tracking est-il prêt pour lancer ?"];

/** Le gras (**…**) dans les réponses du coach. */
function bold(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong> : part));
}
/** Les titres (###), séparateurs (---) et le gras des réponses du coach. */
function rich(text: string): ReactNode[] {
  return text.split("\n").filter((l) => l.trim() !== "---").map((line, i) => {
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    return h ? <span key={i} className="mt-1 block font-semibold">{bold(h[1])}</span> : <span key={i} className="block min-h-[0.6em]">{bold(line)}</span>;
  });
}

/** Le coach Meta Ads : un agent qui guide la préparation des campagnes, avec les données du QG. */
export function Coach({ open, onClose, app, plan, seed }: { open: boolean; onClose: () => void; app: string; plan?: unknown; seed?: { text: string; key: string } | null }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lastSeed = useRef<string | null>(null);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: question }];
    setMsgs(next);
    setText("");
    setBusy(true);
    const res = (await fetch("/api/pubs/coach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next, app, plan }) }).then((r) => r.json()).catch(() => ({ error: "Réseau indisponible." }))) as { text?: string; error?: string };
    setBusy(false);
    setMsgs((m) => [...m, { role: "model", text: res.text ?? res.error ?? "Erreur." }]);
  }
  useEffect(() => {
    if (open && seed && seed.key !== lastSeed.current) {
      lastSeed.current = seed.key;
      void ask(seed.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une question envoyée par un bouton, une seule fois
  }, [open, seed]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy]);

  if (!open) return null;
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[440px] flex-col border-l border-line bg-background shadow-2xl">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Sparkles className="size-4 text-now" aria-hidden />
        <h2 className="flex-1 text-[14px] font-semibold">Coach Meta Ads</h2>
        {msgs.length > 0 && <button type="button" onClick={() => setMsgs([])} className="text-muted-foreground hover:text-foreground" aria-label="Nouvelle conversation"><RotateCcw className="size-4" /></button>}
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Fermer"><X className="size-4" /></button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {!msgs.length && (
          <div className="flex flex-col gap-1.5">
            {SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => void ask(s)} className="rounded-lg border border-line px-3 py-2 text-left text-[13px] hover:border-line-strong">{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn("max-w-[92%] rounded-xl px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap", m.role === "user" ? "self-end bg-foreground text-background" : "self-start bg-card ring-1 ring-line")}>{m.role === "model" ? rich(m.text) : m.text}</div>
        ))}
        {busy && <div className="self-start rounded-xl bg-card px-3 py-2 text-[13px] text-muted-foreground ring-1 ring-line">…</div>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="flex items-end gap-2 border-t border-line p-3">
        <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(text); } }} rows={2} placeholder="Pose ta question" aria-label="Question au coach" className="min-h-[44px] flex-1 resize-none rounded-lg border border-line bg-card px-3 py-2 text-[13px] outline-none focus:border-line-strong" />
        <button type="submit" disabled={busy || !text.trim()} className="grid size-9 place-items-center rounded-lg bg-foreground text-background disabled:opacity-40" aria-label="Envoyer"><ArrowUp className="size-4" /></button>
      </form>
    </aside>
  );
}
