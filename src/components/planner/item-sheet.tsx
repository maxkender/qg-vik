"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useView } from "@/components/app/view-state";
import { Comments } from "@/components/comments";
import { AddLine, EditableTitle, Tick } from "@/components/planner/item-card";
import { ItemLinks } from "@/components/planner/item-links";
import { BucketPicker, Field, MeetingFields, OwnerPicker, TimeFields, CategoryPicker, PrioPicker, RepeatPicker, TagPicker } from "@/components/planner/task-form";
import { useMe } from "@/components/session-provider";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { itemsStore, profilesStore } from "@/lib/data";
import { isLate } from "@/lib/dates";
import { allTags, byOrder, createItem, toggleDone } from "@/lib/items";
import { ago } from "@/lib/pages";
import { useRows } from "@/lib/store";
import { confirmer } from "@/lib/dialogue";

/** Panneau d'une tâche : titre, description, urgence, personne, échéance, sous-objectifs, commentaires. */
export function ItemSheet() {
  const me = useMe();
  const { openItem, setOpenItem, today } = useView();
  const items = useRows(itemsStore);
  const profiles = useRows(profilesStore);
  const item = items.find((i) => i.id === openItem);
  const kids = item ? items.filter((i) => i.parent_id === item.id).sort(byOrder) : [];
  const author = profiles.find((p) => p.id === item?.created_by)?.name;

  return (
    <Sheet open={Boolean(item)} onOpenChange={(o) => !o && setOpenItem(null)}>
      <SheetContent className="glass-strong w-full gap-0 overflow-y-auto border-0 p-5 sm:max-w-lg">
        <SheetTitle className="sr-only">Détail de la tâche</SheetTitle>
        <SheetDescription className="sr-only">Titre, description, urgence, personne, échéance, sous-objectifs et commentaires</SheetDescription>
        {item && (
          <div className="flex flex-col gap-5 pt-6">
            <div className="flex items-start gap-2.5">
              <Tick checked={item.done} onChange={() => void toggleDone(item)} label="Fait" />
              <EditableTitle value={item.title} done={item.done} onSave={(title) => void itemsStore.update(item.id, { title })} className="font-heading text-[20px] leading-7 font-semibold tracking-[-0.01em]" />
            </div>
            {!item.done && isLate(item.bucket, today) && <p className="-mt-3 pl-[27px] text-[12.5px] font-semibold text-bad">En retard</p>}

            <Field title="Description">
              <textarea
                key={item.id + (item.notes ?? "")}
                defaultValue={item.notes ?? ""}
                placeholder="Le contexte, ce qui est attendu, les liens utiles…"
                aria-label="Description"
                onKeyDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  const el = e.currentTarget;
                  const v = el.value.trim();
                  if (v !== (item.notes ?? "")) void itemsStore.update(item.id, { notes: v || null }).then((ok) => { if (!ok) el.value = item.notes ?? ""; });
                }}
                className="min-h-28 w-full resize-y rounded-xl border border-line bg-glass p-3 text-[13.5px] leading-relaxed outline-none transition-colors duration-100 placeholder:text-faint focus:border-line-strong [field-sizing:content]"
              />
            </Field>
            <Field title="Pages et liens"><ItemLinks item={item} /></Field>
            <Field title="Horaire"><TimeFields time={item.at_time} duration={item.duration_min ?? null} onTime={(at_time) => void itemsStore.update(item.id, { at_time })} onDuration={(duration_min) => void itemsStore.update(item.id, { duration_min })} /></Field>
            <Field title="Catégorie"><CategoryPicker value={item.category} onChange={(category) => void itemsStore.update(item.id, { category })} /></Field>
            <Field title="Labels"><TagPicker value={item.tags ?? []} options={allTags(items)} onChange={(tags) => void itemsStore.update(item.id, { tags })} /></Field>
            {item.category === "reunion" && (
              <Link href={`/reunions?id=${item.id}`} onClick={() => setOpenItem(null)} className="-mt-2 inline-flex w-fit items-center gap-1.5 text-[13px] font-medium underline underline-offset-4">
                Ouvrir la page de la réunion : ordre du jour, tâches à discuter, compte rendu à la voix
              </Link>
            )}
            {item.category === "reunion" && (
              <Field title="Réunion">
                <MeetingFields hideTime time={item.at_time} url={item.meet_url} onTime={(at_time) => void itemsStore.update(item.id, { at_time })} onUrl={(meet_url) => void itemsStore.update(item.id, { meet_url })} />
              </Field>
            )}
            <Field title="Urgence"><PrioPicker value={item.prio} onChange={(prio) => void itemsStore.update(item.id, { prio })} /></Field>
            <Field title="Assignée à"><OwnerPicker value={item.owner} onChange={(owner) => void itemsStore.update(item.id, { owner })} /></Field>
            <Field title="Échéance">
              <BucketPicker
                value={item.bucket}
                onChange={(bucket) => {
                  void itemsStore.update(item.id, { bucket });
                  kids.forEach((k) => void itemsStore.update(k.id, { bucket }));
                }}
              />
            </Field>

            <Field title="Répéter"><RepeatPicker value={item.repeat_rule} onChange={(repeat_rule) => void itemsStore.update(item.id, { repeat_rule })} /></Field>

            <Field title={`Sous-objectifs${kids.length ? ` · ${kids.filter((k) => k.done).length}/${kids.length}` : ""}`}>
              <div className="flex flex-col">
                {kids.map((k) => (
                  <div key={k.id} className="flex items-start gap-2 py-1">
                    <Tick small checked={k.done} onChange={() => void toggleDone(k)} label="Fait" />
                    <EditableTitle value={k.title} done={k.done} className="text-[13.5px] leading-5" onSave={(title) => void itemsStore.update(k.id, { title })} />
                  </div>
                ))}
                <AddLine small placeholder="Ajouter un sous-objectif…" onAdd={(title) => void createItem({ title, bucket: item.bucket, owner: item.owner, parent_id: item.id, created_by: me.id })} />
              </div>
            </Field>

            <Field title="Commentaires"><Comments target={{ itemId: item.id }} /></Field>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11.5px] text-faint">Créée {author ? `par ${author} ` : ""}{ago(item.created_at)}</p>
              <button
                type="button"
                onClick={async () => {
                  if (kids.length && !(await confirmer(`Supprimer avec ses ${kids.length} sous-objectifs ?`))) return;
                  setOpenItem(null);
                  void itemsStore.remove(item.id);
                  // Sans sous-objectif, un clic suffit : on peut annuler.
                  toast(`« ${item.title} » supprimé`, kids.length ? undefined : { action: { label: "Annuler", onClick: () => void itemsStore.insert(item) } });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-bad transition-colors duration-100 hover:bg-bad-soft"
              >
                <Trash2 className="size-3.5" aria-hidden /> Supprimer
              </button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
