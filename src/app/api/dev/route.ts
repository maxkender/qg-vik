import { devProposals } from "@/lib/dev/feedback";
import { NextResponse } from "next/server";
import { generateListing, screenshotCaptions, translateListing } from "@/lib/dev/store-copy";
import { configureAsc, createBundleId, setupState } from "@/lib/dev/setup";
import { importListings, pushAscListing } from "@/lib/dev/listing-sync";
import { playState, publishPlay, pushPlayListing } from "@/lib/dev/play";
import { ascGet, ascApps, playCheck, playReady } from "@/lib/agent/stores";
import { readRejections, writeListing } from "@/lib/dev/agents";
import { gh, githubReady, listRepos, scanApp } from "@/lib/dev/scan";
import { makeIcon, runIdentity } from "@/lib/dev/identity";
import { generateProject } from "@/lib/dev/project";
import { addChanges, splitChanges } from "@/lib/dev/changes";
import { releaseState, submitRelease, writeNotes } from "@/lib/dev/release";
import { draftSite, publishSite } from "@/lib/dev/site";
import { adminDb } from "@/lib/sync/admin";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/**
 * Page Développement, côté serveur (membres seulement, lecture seule à l'extérieur) :
 * - { action: "scan", app } : analyse le code, App Store Connect et le QG ;
 * - { action: "rejets" } : lit les messages d'App Review d'Apple ;
 * - { action: "fiche", app, locales } : rédige la fiche App Store dans ces langues (gardée dans le QG) ;
 * - { action: "identite", app, brief, style, couleur, n } : palette, noms, slogans et n icônes ;
 * - { action: "icone", app, prompt, parent } : une icône de plus, ou une retouche de « parent ».
 * - { action: "ajouter", app, texte, version } : texte libre découpé en changements, ajoutés à la version ;
 * - { action: "builds", app } : builds TestFlight et versions App Store (lecture) ;
 * - { action: "notes", app, changes, locales } : notes de version ;
 * - { action: "envoyer", app, version, build, notes, changes } : envoi en review Apple, sur un clic d'un membre ;
 * - { action: "site", app, notes } : rédige les pages vikstudios.com ; { action: "site_pr", app } : ouvre la pull request du site.
 */
export async function POST(request: Request) {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = auth.user ? await supabase.from("profiles").select("short").eq("id", auth.user.id).maybeSingle() : { data: null };
  if (!profile) return NextResponse.json({ error: "Accès réservé aux membres du QG." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; app?: string; locales?: string[]; brief?: string; style?: string; couleur?: string; n?: number; prompt?: string; parent?: string; changes?: string[]; version?: string; build?: string; notes?: unknown; texte?: string; code?: string | number; locale?: string; repo?: string };
  const db = adminDb();
  try {
    if (body.action === "scan" && body.app) return NextResponse.json(await scanApp(db, body.app));
    if (body.action === "dev_propositions" && body.app) return NextResponse.json(await devProposals(db, body.app));
    if (body.action === "identite" && body.app && body.brief?.trim()) {
      const { data: app } = await db.from("apps").select("name").eq("slug", body.app).single();
      if (!app) return NextResponse.json({ error: "App inconnue." }, { status: 404 });
      return NextResponse.json(await runIdentity(db, { app: body.app, name: app.name, brief: body.brief.trim(), style: body.style || "minimal", couleur: body.couleur || null, n: Math.min(Math.max(body.n ?? 4, 1), 6), who: profile.short }));
    }
    if (body.action === "projet" && body.app) return NextResponse.json(await generateProject(db, body.app, profile.short));
    if (body.action === "icone" && body.app && body.prompt?.trim()) return NextResponse.json(await makeIcon(db, { app: body.app, prompt: body.prompt.trim(), parentId: body.parent ?? null, who: profile.short }));
    if (body.action === "repos") return NextResponse.json(githubReady() ? { repos: (await listRepos()).map((r) => r.full_name) } : { error: "GitHub non branché (GITHUB_TOKEN)." });
    if (body.action === "github_acces") {
      // Lecture seule : qui est le jeton, et les invitations de dépôt en attente.
      const [moi, invitations] = await Promise.all([
        gh<{ login: string }>("/user").then((u) => u.login).catch((e) => String(e)),
        gh<{ repository: { full_name: string }; inviter: { login: string } }[]>("/user/repository_invitations").then((l) => l.map((i) => ({ repo: i.repository.full_name, par: i.inviter.login }))).catch((e) => String(e)),
      ]);
      const head = { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" };
      const u = await fetch("https://api.github.com/user", { headers: head, cache: "no-store" });
      const repo = typeof body.repo === "string" ? body.repo : null;
      const r = repo ? await fetch(`https://api.github.com/repos/${repo}`, { headers: head, cache: "no-store" }) : null;
      const prefix = /^(ghp_|github_pat_|gho_|ghu_|ghs_)/.exec(process.env.GITHUB_TOKEN ?? "")?.[1] ?? "autre";
      return NextResponse.json({ moi, invitations, type: prefix, scopes: u.headers.get("x-oauth-scopes"), expiration: u.headers.get("github-authentication-token-expiration"), repo: r && { statut: r.status, permissions: r.headers.get("x-accepted-github-permissions") } });
    }
    if (body.action === "ajouter" && body.app && body.texte?.trim()) {
      const { data: app } = await db.from("apps").select("name").eq("slug", body.app).single();
      return NextResponse.json(await addChanges(db, body.app, await splitChanges(app?.name ?? body.app, body.texte), profile.short, body.version));
    }
    if (body.action === "builds" && body.app) return NextResponse.json(await releaseState(db, body.app));
    if (body.action === "notes" && body.app) return NextResponse.json({ notes: await writeNotes(db, body.app, body.changes ?? [], body.locales ?? []) });
    if (body.action === "envoyer" && body.app && body.build && /^\d+(\.\d+){0,2}$/.test(body.version ?? "")) {
      const notes = body.notes && typeof body.notes === "object" ? Object.fromEntries(Object.entries(body.notes as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).slice(0, 4000)])) : {};
      return NextResponse.json(await submitRelease(db, body.app, { version: body.version!, buildId: body.build, notes, changes: body.changes ?? [] }, profile.short));
    }
    if (body.action === "site" && body.app) return NextResponse.json({ entry: await draftSite(db, body.app, typeof body.notes === "string" ? body.notes : undefined) });
    if (body.action === "site_pr" && body.app) return NextResponse.json(await publishSite(db, body.app, profile.short));
    if (body.action === "play") {
      if (!playReady()) return NextResponse.json({ error: "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON manquante dans Vercel." }, { status: 400 });
      const { data: apps } = await db.from("apps").select("slug, play_package, bundle_id").eq("active", true);
      return NextResponse.json(await playCheck((apps ?? []).filter((a) => a.play_package || a.bundle_id).map((a) => ({ slug: a.slug, pkg: (a.play_package ?? a.bundle_id) as string }))));
    }
    if (body.action === "play_etat" && body.app) return NextResponse.json(await playState(db, body.app));
    if (body.action === "play_publier" && body.app && /^\d+$/.test(String(body.code ?? "")) && /^\d+(\.\d+){0,2}$/.test(body.version ?? "")) {
      return NextResponse.json(await publishPlay(db, body.app, { version: body.version!, code: String(body.code), notes: (body.notes ?? {}) as Record<string, string> }, profile.short));
    }
    if (body.action === "play_fiche" && body.app && body.locale) return NextResponse.json(await pushPlayListing(db, body.app, body.locale));
    if (body.action === "fiches_import" && body.app) return NextResponse.json(await importListings(db, body.app));
    if (body.action === "fiche_asc" && body.app && body.locale) return NextResponse.json(await pushAscListing(db, body.app, body.locale));
    if (body.action === "fiche_generer" && body.app && body.locale) return NextResponse.json(await generateListing(db, body.app, body.locale, body.texte?.trim() || undefined));
    if (body.action === "fiche_traduire" && body.app && body.locale && body.locales?.length) return NextResponse.json(await translateListing(db, body.app, body.locale, body.locales.slice(0, 40)));
    if (body.action === "captures_titres" && body.app && body.locale) return NextResponse.json(await screenshotCaptions(db, body.app, body.locale, Math.min(10, Math.max(1, Number(body.n) || 5)), body.changes ?? [], body.texte?.trim() || undefined));
    if (body.action === "setup_etat" && body.app) return NextResponse.json(await setupState(db, body.app));
    if (body.action === "setup_bundle" && body.app) return NextResponse.json(await createBundleId(db, body.app));
    if (body.action === "setup_asc" && body.app) return NextResponse.json(await configureAsc(db, body.app));
    if (body.action === "rejets") return NextResponse.json(await readRejections(db));
    if (body.action === "fiche" && body.app && body.locales?.length) {
      const [{ data: app }, { data: settings }] = await Promise.all([
        db.from("apps").select("name, bundle_id, asc_app_id").eq("slug", body.app).single(),
        db.from("dev_app_settings").select("pitch").eq("app_slug", body.app).maybeSingle(),
      ]);
      if (!app) return NextResponse.json({ error: "App inconnue." }, { status: 404 });
      // La description actuelle sur l'App Store, pour partir de l'existant.
      let current: Record<string, string> = {};
      try {
        const hit = (await ascApps()).find((a) => a.id === app.asc_app_id || a.bundleId === app.bundle_id);
        if (hit) {
          const v = await ascGet<{ data: { id: string }[] }>(`/apps/${hit.id}/appStoreVersions?limit=1&filter[platform]=IOS`, hit.account);
          if (v.data[0]) {
            const locs = await ascGet<{ data: { attributes: { locale: string; description: string | null } }[] }>(`/appStoreVersions/${v.data[0].id}/appStoreVersionLocalizations?limit=50`, hit.account);
            current = Object.fromEntries(locs.data.map((l) => [l.attributes.locale, l.attributes.description ?? ""]));
          }
        }
      } catch {}
      const pitch = settings?.pitch?.trim() || current["en-US"] || current["fr-FR"] || Object.values(current)[0] || "";
      if (!pitch) return NextResponse.json({ error: "Décris d'abord ce que fait l'app (champ « Ce que fait l'app »)." }, { status: 400 });
      const out = await Promise.all(body.locales.slice(0, 12).map(async (locale) => {
        const l = await writeListing({ app: app.name, locale, pitch, current: current[locale] ?? null });
        await db.from("dev_listings").upsert({ app_slug: body.app, locale, ...l, updated_at: new Date().toISOString() }, { onConflict: "app_slug,locale" });
        return locale;
      }));
      return NextResponse.json({ ok: out });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Erreur." }, { status: 502 });
  }
}
