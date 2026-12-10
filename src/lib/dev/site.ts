import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { SITE_SLUG } from "@/lib/dev/scan";
import type { SiteEntry } from "@/lib/dev/types";

/**
 * Pages légales d'une app sur vikstudios.com (dépôt maxkender/vik-studios-site, fichier src/data/privacy.json) :
 * confidentialité, CGU et support (suppression du compte). Le QG rédige le brouillon ;
 * « Publier » ouvre une pull request sur le dépôt du site, sur un clic d'un membre. Rien n'est fusionné tout seul.
 */
export const SITE_REPO = "maxkender/vik-studios-site";
export const siteSlug = (slug: string) => SITE_SLUG[slug] ?? slug;

async function gh<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    method: init?.method ?? "GET",
    cache: "no-store",
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init ? { "Content-Type": "application/json" } : {}) },
    body: init ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw new Error(`GitHub : réponse ${res.status} (${(await res.text()).slice(0, 160)})`);
  return (await res.json()) as T;
}

const flat = (v: unknown) => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string").join(" ") : String(v ?? ""));
const Block = z.object({ t: z.enum(["h", "p", "li"]).catch("p"), text: z.preprocess(flat, z.string().trim().min(1).max(2000)) });
const Draft = z.object({
  privacy: z.array(Block).min(6).max(80),
  terms: z.array(Block).min(6).max(80),
  deletePath: z.preprocess(flat, z.string().trim().max(120)),
  deleted: z.array(z.preprocess(flat, z.string().trim().max(200))).max(12),
});

/** Rédige l'entrée de privacy.json, sur le modèle de celle d'une app déjà en ligne. */
export async function draftSite(db: SupabaseClient, slug: string, notes?: string) {
  const [{ data: app }, { data: project }, { data: settings }, model] = await Promise.all([
    db.from("apps").select("name, asc_app_id").eq("slug", slug).single(),
    db.from("dev_projects").select("spec, idee, fonctionnalites, monetisation").eq("app_slug", slug).maybeSingle(),
    db.from("dev_app_settings").select("pitch, scan").eq("app_slug", slug).maybeSingle(),
    fetch(`https://raw.githubusercontent.com/${SITE_REPO}/main/src/data/privacy.json`, { cache: "no-store" }).then((r) => r.json() as Promise<Record<string, SiteEntry>>).catch(() => null),
  ]);
  if (!app) throw new Error("App inconnue.");
  const existing = model?.[siteSlug(slug)];
  const store = app.asc_app_id ? await fetch(`https://itunes.apple.com/lookup?id=${app.asc_app_id}`, { cache: "no-store" }).then((r) => r.json() as Promise<{ results?: { description?: string }[] }>).then((r) => r.results?.[0]?.description ?? null).catch(() => null) : null;
  const example = Object.entries(model ?? {}).find(([k, e]) => k !== siteSlug(slug) && e.terms && e.support)?.[1] ?? model?.bovary;
  const signals = (settings?.scan as { checks?: Record<string, { ok: boolean | null; detail: string }> } | null)?.checks ?? {};
  const facts = [
    project?.spec ? `Fiche produit : ${JSON.stringify(project.spec).slice(0, 4000)}` : null,
    project?.idee ? `Idée : ${project.idee}` : null,
    project?.monetisation ? `Abonnement : ${JSON.stringify(project.monetisation)}` : null,
    settings?.pitch ? `Ce que fait l'app : ${settings.pitch}` : null,
    store ? `Description App Store : ${store.slice(0, 3000)}` : null,
    existing ? `Pages actuelles de l'app sur le site (à mettre à jour, garder ce qui reste vrai) : ${JSON.stringify(existing).slice(0, 8000)}` : null,
    signals.code_siwa?.detail ? `Connexion : ${signals.code_siwa.detail}` : null,
    signals.code_att?.detail ? `Suivi publicitaire : ${signals.code_att.detail}` : null,
    notes?.trim() ? `Précisions de l'équipe : ${notes.trim()}` : null,
  ].filter(Boolean).join("\n");
  if (!facts) throw new Error("Décris d'abord l'app (champ en haut de « Stores & site »).");

  const d = await llmJson(
    Draft,
    `Tu rédiges, en anglais, la Privacy Policy et les Terms of Use de l'app ${app.name}, publiée par Vik Studios SAS (Paris, France), contact support@vikstudios.com.
Suis exactement la structure, le ton et le niveau de détail du modèle ci-dessous (même plan de sections numérotées, adapté à cette app : données réellement collectées, connexion, abonnement et essai gratuit via l'App Store et Google Play, RevenueCat, Supabase, RGPD, enfants, suppression du compte, contact).
N'invente aucune fonctionnalité ni donnée absente des faits ; si un point est incertain, reste général et prudent.
Chaque bloc : {"t":"h"} pour un titre de section numéroté, {"t":"p"} pour un paragraphe, {"t":"li"} pour un élément de liste.
deletePath : le chemin dans l'app pour supprimer son compte (ex. « Settings > Delete account ») ; deleted : ce qui est supprimé, en phrases courtes.
Rends exactement ces clés : {"privacy":[...],"terms":[...],"deletePath":"...","deleted":[...]}.

Modèle (une autre app du studio) :
${JSON.stringify(example ?? {}).slice(0, 14000)}`,
    `Faits sur ${app.name} :\n${facts}`,
  );
  const entry: SiteEntry = {
    name: app.name,
    heading: "Privacy Policy",
    languages: { en: d.privacy },
    terms: { heading: "Terms of Use", languages: { en: d.terms } },
    support: { deletePath: d.deletePath || "Settings > Delete account", deleted: d.deleted },
  };
  await db.from("dev_web").upsert({ app_slug: slug, entry, statut: "brouillon", erreur: null, updated_at: new Date().toISOString() });
  return entry;
}

type Content = { sha: string; content: string };
const decode = (c: Content) => Buffer.from(c.content, "base64").toString("utf8");
const encode = (s: string) => Buffer.from(s, "utf8").toString("base64");

/** Ouvre une pull request sur le site : l'entrée de privacy.json, et l'app dans la liste si elle n'y est pas. */
export async function publishSite(db: SupabaseClient, slug: string, who: string) {
  if (!process.env.GITHUB_TOKEN) throw new Error("GitHub non branché (GITHUB_TOKEN).");
  const [{ data: web }, { data: app }, { data: brand }] = await Promise.all([
    db.from("dev_web").select("entry").eq("app_slug", slug).maybeSingle(),
    db.from("apps").select("name").eq("slug", slug).single(),
    db.from("dev_brand").select("palette, couleur").eq("app_slug", slug).maybeSingle(),
  ]);
  const entry = web?.entry as SiteEntry | null;
  if (!entry || !app) throw new Error("Rédige d'abord les pages.");
  const key = siteSlug(slug);
  try {
    const main = await gh<{ object: { sha: string } }>(`/repos/${SITE_REPO}/git/ref/heads/main`);
    const branch = `qg/${key}-${Date.now().toString(36)}`;
    await gh(`/repos/${SITE_REPO}/git/refs`, { method: "POST", body: { ref: `refs/heads/${branch}`, sha: main.object.sha } });

    const privacy = await gh<Content>(`/repos/${SITE_REPO}/contents/src/data/privacy.json?ref=main`);
    const data = JSON.parse(decode(privacy)) as Record<string, SiteEntry>;
    const isNew = !data[key];
    data[key] = { ...data[key], ...entry };
    await gh(`/repos/${SITE_REPO}/contents/src/data/privacy.json`, { method: "PUT", body: { message: `${app.name} : pages confidentialité, CGU et support`, content: encode(JSON.stringify(data, null, 1)), sha: privacy.sha, branch } });

    const appsFile = await gh<Content>(`/repos/${SITE_REPO}/contents/src/data/apps.ts?ref=main`);
    const appsTs = decode(appsFile);
    if (!new RegExp(`slug:\\s*'${key}'`).test(appsTs)) {
      const color = (brand?.couleur || (brand?.palette as { hex: string }[] | null)?.[0]?.hex || "#8A8A8A").toUpperCase();
      const orbit = [36, 90, 144, 216, 288, 324].find((o) => !new RegExp(`orbit:\\s*${o},`).test(appsTs)) ?? 300;
      const block = `  {\n    slug: '${key}',\n    name: '${app.name.replace(/'/g, "\\'")}',\n    color: '${color}',\n    orbit: ${orbit},\n    play: '',\n  },\n] as const;`;
      await gh(`/repos/${SITE_REPO}/contents/src/data/apps.ts`, { method: "PUT", body: { message: `${app.name} : ajout à la liste des apps`, content: encode(appsTs.replace(/\] as const;/, block)), sha: appsFile.sha, branch } });
    }

    const pr = await gh<{ html_url: string }>(`/repos/${SITE_REPO}/pulls`, {
      method: "POST",
      body: {
        title: `${app.name} : pages légales${isNew ? " (nouvelle app)" : ""}`,
        head: branch,
        base: "main",
        body: `Préparé depuis le QG par ${who}.\n\n- https://vikstudios.com/${key} (confidentialité)\n- https://vikstudios.com/${key}/terms (CGU)\n- https://vikstudios.com/${key}/support (support et suppression du compte)\n\nRelis le texte, puis fusionne : le site se redéploie tout seul.`,
      },
    });
    await db.from("dev_web").update({ pr_url: pr.html_url, statut: "pr", erreur: null, updated_at: new Date().toISOString() }).eq("app_slug", slug);
    return { pr: pr.html_url };
  } catch (e) {
    const erreur = e instanceof Error ? e.message : String(e);
    await db.from("dev_web").update({ statut: "erreur", erreur, updated_at: new Date().toISOString() }).eq("app_slug", slug);
    throw e;
  }
}
