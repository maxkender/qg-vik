import { NextResponse, type NextRequest } from "next/server";
import { callGemini } from "@/lib/assistant/gemini";
import { commander, modifier, type Changes } from "@/lib/gen/edit";
import { prepare, renderProps } from "@/lib/gen/plan";
import { launchRender } from "@/lib/pubs/recording";
import { importMusic, importPaintings } from "@/lib/gen/sources";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Générateur de créas : tirage, données de rendu, garder ou jeter. Rien n'est publié chez Meta. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { langues?: string[]; action?: string; id?: string; app?: string; format?: string; langue?: string; n?: number; themes?: string[]; parTheme?: number; fichier?: string; apercu?: string; fonds?: string; ordre?: string; musique?: string; voix?: string; texte?: string; veille?: string; changes?: Changes; raison?: string };
  const { data } = await (await supabaseServer()).auth.getUser();
  const db = adminDb();
  const { data: me } = await db.from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
  const who = me?.short ?? "?";
  try {
    if (body.action === "tableaux") return NextResponse.json(await importPaintings(db, { themes: body.themes, parTheme: body.parTheme, who }));
    if (body.action === "musiques") return NextResponse.json(await importMusic(db, { who }));
    // Le rendu part tout seul sur GitHub ; s'il ne peut pas partir, les créas restent en attente.
    const render = () => launchRender(db, { who }).then(() => null, (e: unknown) => (e instanceof Error ? e.message : String(e)));
    if (body.action === "preparer" && body.app && body.format && body.langue) {
      const out = await prepare(db, { app: body.app, format: body.format, langue: body.langue, n: Number(body.n) || 5, who, fonds: body.fonds, musique: body.musique || undefined, voix: body.voix || undefined, consigne: body.texte?.trim().slice(0, 800) || undefined });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "commander" && body.id && body.ordre?.trim()) {
      const out = await commander(db, { id: body.id, ordre: body.ordre.trim().slice(0, 500) });
      return NextResponse.json({ ...out, rendu: out.change ? await render() : null });
    }
    if (body.action === "modifier" && body.id && body.changes && typeof body.changes === "object") {
      const out = await modifier(db, { id: body.id, changes: body.changes });
      return NextResponse.json({ ...out, rendu: out.change ? await render() : null });
    }
    if (body.action === "brief" && body.app && body.texte?.trim()) {
      const out = await (await import("@/lib/gen/brief")).brief(db, { app: body.app, texte: body.texte.trim().slice(0, 800), who, langue: body.langue });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "traduire" && body.id && Array.isArray(body.langues)) {
      const out = await (await import("@/lib/gen/traduire")).traduire(db, { id: body.id, langues: body.langues.map(String), who });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "iterer" && body.id && ["accroche", "musique", "texte"].includes(String(body.texte))) {
      const out = await (await import("@/lib/gen/iterer")).iterer(db, { id: body.id, variable: body.texte as "accroche" | "musique" | "texte", n: Number(body.n) || 3, who, consigne: body.raison?.slice(0, 300) });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "recreer_fidele" && body.veille && body.app) {
      const out = await (await import("@/lib/gen/brief")).recreerFidele(db, { veille: body.veille, app: body.app, who, langue: body.langue, consigne: body.texte?.trim().slice(0, 400) });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "recreer" && body.veille && body.app) {
      const out = await (await import("@/lib/gen/brief")).recreate(db, { veille: body.veille, app: body.app, who, langue: body.langue, consigne: body.texte?.trim().slice(0, 400) });
      return NextResponse.json({ ...out, rendu: await render() });
    }
    if (body.action === "sons_tendance") return NextResponse.json(await (await import("@/lib/gen/son-lien")).sonsTendance(db, { app: typeof body.app === "string" ? body.app : undefined, who }));
    if (body.action === "son_lien" && typeof body.texte === "string") return NextResponse.json(await (await import("@/lib/gen/son-lien")).sonDepuisLien(db, { lien: body.texte, who }));
    if (body.action === "identifier_son" && body.id) {
      const m = await import("@/lib/gen/morceau");
      const morceau = await m.identifierSon(db, body.id);
      return NextResponse.json({ morceau, ...(await m.remplacerParOriginal(db, body.id, who)) });
    }
    if (body.action === "analyser_demo" && body.id) return NextResponse.json({ moments: await (await import("@/lib/gen/moments")).analyserVideo(db, body.id) });
    if (body.action === "sons_concurrents") return NextResponse.json(await (await import("@/lib/gen/sons")).sonsConcurrents(db, { who }));
    if (body.action === "voix_liste") return NextResponse.json({ voix: await (await import("@/lib/gen/voice")).listVoices() });
    if (body.action === "rendre") return NextResponse.json({ rendu: await render() });
    if (body.action === "props" && body.id) return NextResponse.json(await renderProps(db, body.id));
    if (body.action === "rendu" && body.id && body.fichier?.startsWith("gen/")) {
      await db.from("gen_creas").update({ statut: "rendu", fichier: body.fichier, apercu: body.apercu ?? null, erreur: null, updated_at: new Date().toISOString() }).eq("id", body.id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "garder" && body.id) {
      const { data: c } = await db.from("gen_creas").select("*").eq("id", body.id).single();
      if (!c?.fichier) throw new Error("Vidéo pas encore rendue.");
      const assetId = c.asset_id ?? crypto.randomUUID();
      if (!c.asset_id) {
        const { error } = await db.from("ads_assets").insert({ id: assetId, app_slug: c.app_slug, type: "video", nom: c.nom, fichier: c.fichier, taille: null, tags: ["genere", c.format_id], formats: [c.format_id], meta: { accroche: c.hook_texte, mot: c.mot, tableaux: c.tableaux, musique: c.musique, langue: c.langue, gen_id: c.id }, created_by: who });
        if (error) throw new Error(error.message);
      }
      await db.from("gen_creas").update({ statut: "gardee", asset_id: assetId, updated_at: new Date().toISOString() }).eq("id", body.id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "controler" && body.id) return NextResponse.json({ qa: await (await import("@/lib/gen/qa")).controler(db, body.id) });
    if (body.action === "jeter" && body.id) {
      const { data: c } = await db.from("gen_creas").select("fichier, apercu, asset_id, props").eq("id", body.id).single();
      // La raison du rejet reste sur la créa : elle sert à apprendre ce qui ne plaît pas.
      if (body.raison) await db.from("gen_creas").update({ props: { ...((c?.props as object) ?? {}), rejet: { raison: String(body.raison).slice(0, 200), par: who, le: new Date().toISOString() } } }).eq("id", body.id);
      if (c?.asset_id) await db.from("ads_assets").delete().eq("id", c.asset_id);
      const files = [c?.fichier, c?.apercu].filter((x): x is string => Boolean(x));
      if (files.length) await db.storage.from("creas").remove(files);
      await db.from("gen_creas").update({ statut: "jetee", fichier: null, apercu: null, asset_id: null, updated_at: new Date().toISOString() }).eq("id", body.id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "variantes" && body.app && body.langue) {
      const key = (process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY);
      if (!key) throw new Error("GEMINI_API_KEY absente.");
      const { data: hooks } = await db.from("gen_hooks").select("texte").eq("app_slug", body.app).eq("langue", body.langue);
      const { data: app } = await db.from("apps").select("name").eq("slug", body.app).maybeSingle();
      const res = await callGemini(key, "generateContent", {
        contents: [{ role: "user", parts: [{ text: `Tu écris des accroches de pubs vidéo (Reels, 2 secondes de lecture, une phrase, style POV ou confession) pour l'app ${app?.name ?? body.app}, en langue « ${body.langue} ». Accroches actuelles :\n${(hooks ?? []).map((h) => `- ${h.texte}`).join("\n")}\nPropose 10 nouvelles accroches différentes, naturelles, sans emoji, moins de 110 caractères. Réponds par un tableau JSON de chaînes.` }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.9 },
      });
      const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
      const list = JSON.parse(out?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") || "[]") as unknown;
      return NextResponse.json({ variantes: Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, 10) : [] });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
