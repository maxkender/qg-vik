import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apifyReady, searchVisuals } from "@/lib/pubs/apify";
import { classifyFormats, formatExamples, type Img } from "@/lib/pubs/classify";
import { guessLang } from "@/lib/pubs/lang";
import { searchLibrary, type LibAd } from "@/lib/pubs/library";
import type { AdsFormat } from "@/lib/types";

const norm = (v: string) => v.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "").slice(0, 160);
const FB = /^https:\/\/[a-z0-9.-]+\.(fbcdn\.net|facebook\.com)\//;

/** Copie une image Meta dans le stockage (les liens Meta expirent). */
async function copyImage(db: SupabaseClient, url: string, id: string): Promise<{ path: string; img: Img | null } | null> {
  if (!FB.test(url)) return null;
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/")) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  const path = `veille/${id}.${type.includes("png") ? "png" : "jpg"}`;
  const { error } = await db.storage.from("creas").upload(path, buf, { contentType: type, upsert: true });
  if (error) return null;
  return { path, img: buf.length < 1_200_000 && /image\/(png|jpeg|webp)/.test(type) ? { mime: type, data: buf.toString("base64") } : null };
}

/**
 * Importe les pubs d'une page Facebook dans la bibliothèque de pubs d'une app (statut « nouveau »),
 * avec leur visuel copié et leur format reconnu par l'IA. Lecture seule chez Meta.
 */
export async function importAds(db: SupabaseClient, q: { page_id: string; page_name: string; logo?: string | null; app_slug: string | null; who: string; limit?: number }) {
  if (!apifyReady()) throw new Error("Visuels non branchés (APIFY_TOKEN).");
  const visuals = async () => {
    // Apify rend parfois une liste vide : on réessaie une fois.
    const r = await searchVisuals({ page_id: q.page_id, pays: "ALL", actives: false, limit: 500 });
    return r.ads.length ? r : searchVisuals({ page_id: q.page_id, pays: "ALL", actives: false, limit: 500 });
  };
  const [ap, meta] = await Promise.all([
    visuals(),
    searchLibrary({ page_id: q.page_id, actives: false }).then((r) => r.ads).catch(() => [] as LibAd[]),
  ]);
  // Une même créa est déclinée en plusieurs pubs : on regroupe par texte et type de visuel.
  const metaById = new Map(meta.flatMap((m) => m.ids.map((id) => [id, m] as const)));
  const groups = new Map<string, LibAd & { image: string | null; video: string | null }>();
  for (const a of ap.ads) {
    const v = ap.visuels[a.id];
    if (!v) continue;
    const m = metaById.get(a.id);
    // Même fichier image ou vidéo chez Meta = même créa.
    const file = (v.video ?? v.image ?? "").split("?")[0].split("/").pop() ?? "";
    const k = `${v.video ? "v" : "i"}|${file || norm(`${a.titre ?? ""}${a.texte}`) || a.id}`;
    const g = groups.get(k);
    if (g) { g.variantes += a.variantes; if (a.jours > g.jours) Object.assign(g, { jours: a.jours, debut: a.debut }); if (a.active) g.active = true; continue; }
    groups.set(k, { ...a, langues: m?.langues ?? [], portee: m?.portee ?? a.portee, image: v.image, video: v.video });
  }
  const list = [...groups.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.jours - a.jours).slice(0, q.limit ?? 400);
  if (!list.length) return { ajoutees: 0, maj: 0 };

  const { data: known } = await db.from("ads_veille").select("id").in("id", list.map((a) => a.id));
  const old = new Set((known ?? []).map((r) => r.id as string));
  // Les pubs déjà là : on met à jour la durée, le statut actif et le lien vidéo (qui expire).
  for (const a of list.filter((a) => old.has(a.id))) await db.from("ads_veille").update({ jours: a.jours, active: a.active, video_url: a.video, variantes: a.variantes }).eq("id", a.id);

  const fresh = list.filter((a) => !old.has(a.id));
  const copies = await Promise.all(fresh.map((a) => (a.image ? copyImage(db, a.image, a.id) : Promise.resolve(null))));
  const { data: fmts } = await db.from("ads_formats").select("*").order("sort_order");
  const formats = (fmts ?? []) as AdsFormat[];
  const kinds = await classifyFormats(
    fresh.map((a, i) => ({ id: a.id, media: a.video ? "video" : "image", texte: `${a.titre ?? ""} ${a.texte}`, img: copies[i]?.img ?? null })),
    formats,
    await formatExamples(db, formats).catch(() => []),
  ).catch(() => ({} as Record<string, string | null>));
  const now = new Date().toISOString();
  const rows = fresh.map((a, i) => ({
    id: a.id, page_id: q.page_id, page_name: a.page_name || q.page_name, logo: a.logo ?? q.logo ?? null, texte: a.texte, titre: a.titre, debut: a.debut, fin: a.fin, jours: a.jours, active: a.active,
    plateformes: a.plateformes, langues: a.langues, portee: a.portee, variantes: a.variantes, fichier: copies[i]?.path ?? null, video_url: a.video,
    media: a.video ? "video" : "image", langue: guessLang(`${a.titre ?? ""} ${a.texte}`, a.langues) || null, format_id: kinds[a.id] ?? null,
    statut: "nouveau", source: "concurrent", app_slug: q.app_slug, created_by: q.who, created_at: now, updated_at: now,
  }));
  if (rows.length) {
    const { error } = await db.from("ads_veille").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { ajoutees: rows.length, maj: old.size, page_name: (list.find((a) => a.page_name)?.page_name as string | undefined) ?? null };
}
