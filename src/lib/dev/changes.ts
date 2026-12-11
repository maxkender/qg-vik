import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { releaseState } from "@/lib/dev/release";
import { cmpVersion, nextVersion, VERSION_RE } from "@/lib/dev/versions";

const flat = (v: unknown) => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string").join(" ") : String(v ?? ""));
const Split = z.object({
  changements: z.array(z.object({ titre: z.preprocess(flat, z.string().trim().min(2).transform((s) => s.slice(0, 160))), detail: z.preprocess(flat, z.string().trim().transform((s) => s.slice(0, 600))).nullable().optional() })).min(1).max(20),
});

/** Découpe un texte libre (« il manque le bouton restaurer, et la trad ukrainienne ») en changements à faire. */
export async function splitChanges(app: string, text: string) {
  const clean = text.trim();
  // Une seule idée courte : pas besoin du modèle.
  if (clean.length <= 70 && !/[\n;]| et | puis |, /.test(clean)) return [{ titre: clean.charAt(0).toUpperCase() + clean.slice(1), detail: null }];
  const out = await llmJson(
    Split,
    `Tu transformes ce qu'un fondateur dit à l'oral sur l'app ${app} en une liste de changements à faire dans la prochaine version.
Un changement par idée distincte. titre : court (moins de 70 caractères), en français, qui commence par un verbe à l'infinitif ou un nom clair (« Ajouter le bouton Restaurer sur le paywall »). detail : les précisions utiles données dans le texte, ou null. N'invente rien.
Rends exactement : {"changements":[{"titre":"...","detail":null}]}.`,
    clean.slice(0, 4000),
  );
  return out.changements.map((c) => ({ titre: c.titre, detail: c.detail || null }));
}

/** La version en préparation de l'app ; créée (numéro suivant) s'il n'y en a pas. */
export async function draftVersion(db: SupabaseClient, slug: string, wanted?: string | null) {
  if (wanted && VERSION_RE.test(wanted)) {
    await db.from("dev_releases").upsert({ app_slug: slug, version: wanted }, { onConflict: "app_slug,version", ignoreDuplicates: true });
    return wanted;
  }
  const [{ data: releases }, { data: settings }] = await Promise.all([
    db.from("dev_releases").select("version, statut").eq("app_slug", slug),
    db.from("dev_app_settings").select("scan").eq("app_slug", slug).maybeSingle(),
  ]);
  const open = (releases ?? []).filter((r) => r.statut !== "envoye").map((r) => r.version as string).sort(cmpVersion).at(-1);
  if (open) return open;
  const asc = ((settings?.scan as { asc?: { versions?: { version: string }[] } } | null)?.asc?.versions ?? []).map((v) => v.version);
  const known = [...asc, ...(releases ?? []).map((r) => r.version as string)];
  // Un build TestFlight plus récent que tout ce qui est chez Apple : c'est la version en cours.
  const top = await releaseState(db, slug).then((s) => s.builds.map((b) => b.version).filter((v): v is string => Boolean(v)).sort(cmpVersion).at(-1)).catch(() => undefined);
  const version = top && known.every((k) => cmpVersion(top, k) > 0) ? top : nextVersion(known);
  await db.from("dev_releases").upsert({ app_slug: slug, version }, { onConflict: "app_slug,version", ignoreDuplicates: true });
  return version;
}

/** Ajoute des changements à une version (la version en préparation par défaut). */
export async function addChanges(db: SupabaseClient, slug: string, items: { titre: string; detail?: string | null }[], who: string, version?: string | null) {
  const v = await draftVersion(db, slug, version);
  const now = new Date().toISOString();
  const rows = items.filter((i) => i.titre.trim()).map((i) => {
    const id = randomUUID();
    return { id, app_slug: slug, titre: i.titre.trim().slice(0, 300), detail: i.detail?.trim().slice(0, 2000) || null, source: "manuel", source_id: id, version: v, statut: "a_faire", created_by: who, created_at: now, updated_at: now };
  });
  if (rows.length) {
    const { error } = await db.from("dev_changes").insert(rows);
    if (error) throw new Error(error.message);
  }
  return { version: v, titres: rows.map((r) => r.titre) };
}
