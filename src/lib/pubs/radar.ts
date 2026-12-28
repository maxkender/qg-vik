import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apifyReady } from "@/lib/pubs/apify";
import { importAds } from "@/lib/pubs/importer";
import { searchLibrary, type LibAd } from "@/lib/pubs/library";

/**
 * Radar des pubs concurrentes (lecture seule chez Meta).
 * Toutes les 4 h : les pubs actives de chaque concurrent suivi, leur couverture en Europe (eu_total_reach),
 * comparée aux relevés d'avant. Une créa dont la couverture grimpe d'un coup « décolle » : c'est un format
 * qui gagne, à recréer. Son visuel est alors copié dans la bibliothèque (Apify) pour pouvoir la recréer.
 *
 * Limites de Meta : seules les pubs diffusées en Europe ont une couverture, et Meta ne la met pas à jour
 * à chaque heure. Le gain se mesure donc sur 24 h (et 4 h quand Meta a bougé entre-temps).
 */

const H = 36e5;
const DAY = 24 * H;
/** Sous ce gain en 24 h, une créa ne décolle pas (bruit des petites pubs). */
export const RADAR_MIN_GAIN = 3000;
/** Le gain sur 24 h doit dépasser ce multiple du rythme habituel de la créa… */
export const RADAR_RYTHME = 2;
/** … ou ce multiple du gain médian des créas du même concurrent. */
export const RADAR_X_PAGE = 3;
/** Une créa qui a décollé ne redéclenche pas d'alerte avant ce délai. */
const REALERTE = 3 * DAY;
/** Un concurrent n'est réimporté dans la bibliothèque (Apify, payant) qu'une fois par jour au plus. */
const IMPORT_DELAI = 20 * H;

const normTexte = (v: string) => v.toLowerCase().replace(/\W+/g, "").slice(0, 160);
export const radarCle = (ad: Pick<LibAd, "page_id" | "texte" | "id">) => `${ad.page_id}|${normTexte(ad.texte) || ad.id}`;

type Suivi = { page_id: string; nom: string; apps: string[]; logo: string | null };

/** Les pages suivies : concurrents ajoutés dans la bibliothèque, et ceux des fiches Concurrents dont on connaît la page. */
export async function pagesSuivies(db: SupabaseClient): Promise<Suivi[]> {
  const [{ data: concs }, { data: comps }] = await Promise.all([
    db.from("ads_concurrents").select("page_id, nom, app_slug, logo"),
    db.from("competitors").select("name, app_slug, ads"),
  ]);
  const m = new Map<string, Suivi>();
  const add = (page_id: string | null | undefined, nom: string, app: string | null, logo: string | null) => {
    if (!page_id || !/^\d+$/.test(page_id)) return;
    const s = m.get(page_id) ?? { page_id, nom, apps: [], logo };
    if (app && !s.apps.includes(app)) s.apps.push(app);
    if (!s.logo && logo) s.logo = logo;
    m.set(page_id, s);
  };
  for (const c of concs ?? []) add(c.page_id as string, c.nom as string, c.app_slug as string | null, (c.logo as string | null) ?? null);
  for (const c of comps ?? []) {
    const page = (c.ads as { page?: { id: string; name: string } | null } | null)?.page;
    if (page) add(page.id, String(c.name).split(/\s[-–:|]\s|:\s/)[0], c.app_slug as string | null, null);
  }
  return [...m.values()];
}

type Ligne = {
  cle: string; page_id: string; page_name: string | null; app_slugs: string[]; ad_id: string; ids: string[]; texte: string | null; titre: string | null;
  debut: string | null; active: boolean; variantes: number; portee: number | null; gain_4h: number | null; gain_24h: number | null; rythme: number | null;
  score: number; decolle_at: string | null; statut: string; veille_id: string | null; first_seen: string; releve_at: string;
};
type Releve = { cle: string; at: string; portee: number | null; variantes: number | null };

/** Le relevé le plus récent qui date d'au moins `min` (ms) et d'au plus `max` avant maintenant. */
function avant(rs: Releve[], now: number, min: number, max: number) {
  return rs.filter((r) => { const age = now - new Date(r.at).getTime(); return age >= min && age <= max; })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0];
}
const median = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** Calcule gains, rythme, score et décollage d'une créa à partir de ses relevés. Pure, testable. */
export function mesurer(x: { portee: number | null; variantes: number; debut: string | null }, rs: Releve[], now: number, medianePage: number) {
  const p4 = avant(rs, now, 3 * H, 8 * H);
  const p24 = avant(rs, now, 16 * H, 40 * H);
  const gain = (r?: Releve) => (r && x.portee != null && r.portee != null ? Math.max(0, x.portee - r.portee) : null);
  const gain_4h = gain(p4);
  const gain_24h = gain(p24);
  const age = x.debut ? Math.max(1, (now - new Date(x.debut).getTime()) / DAY) : null;
  const parJour = x.portee != null && age ? x.portee / age : null;
  // Sans relevé de la veille, le gain des 4 dernières heures doit suffire à lui seul (Meta met souvent
  // sa couverture à jour d'un bloc : extrapoler 4 h sur 24 h donnerait de fausses alertes).
  const g24 = gain_24h ?? gain_4h;
  const rythme = g24 != null && parJour ? g24 / parJour : null;
  const plusVariantes = p24?.variantes != null ? x.variantes - p24.variantes : 0;
  const neuve = age != null && age <= 4;
  const decolle = (g24 != null && g24 >= RADAR_MIN_GAIN && ((rythme != null && rythme >= RADAR_RYTHME) || (medianePage > 0 && g24 >= RADAR_X_PAGE * medianePage) || neuve))
    || plusVariantes >= 3;
  const score = Math.round((g24 ?? 0) * (1 + Math.min(rythme ?? 1, 5) / 5) + Math.max(0, plusVariantes) * 1500);
  return { gain_4h, gain_24h, g24, rythme: rythme != null ? Math.round(rythme * 10) / 10 : null, score, decolle, plusVariantes };
}

export type RadarResultat = { pages: number; creas: number; decollages: number; importees: number; erreurs: string[] };

/** Un passage du radar sur tous les concurrents suivis. `budget` : temps max en ms (les imports s'arrêtent avant). */
export async function releverRadar(
  db: SupabaseClient, par: string, budget = 240_000,
  /** Pour les tests : pages, pubs et horloge simulées. */
  t?: { pages?: Suivi[]; pubs?: (page_id: string) => Promise<LibAd[]>; now?: number; importer?: boolean },
): Promise<RadarResultat> {
  const t0 = Date.now();
  const pages = t?.pages ?? (await pagesSuivies(db));
  const res: RadarResultat = { pages: pages.length, creas: 0, decollages: 0, importees: 0, erreurs: [] };
  const now = t?.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const nouvellesAlertes = new Map<string, string[]>(); // page_id → clés qui viennent de décoller

  for (const p of pages) {
    let ads: LibAd[];
    try {
      ads = (t?.pubs ? await t.pubs(p.page_id) : (await searchLibrary({ page_id: p.page_id, actives: true })).ads).filter((a) => a.active);
    } catch (e) {
      res.erreurs.push(`${p.nom} : ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
      if (/jeton|expir/i.test(String(e))) break; // inutile d'essayer les autres
      continue;
    }
    const cles = ads.map(radarCle);
    const [{ data: anciennes }, { data: rel }] = await Promise.all([
      db.from("ads_radar").select("*").eq("page_id", p.page_id),
      cles.length ? db.from("ads_radar_releves").select("cle, at, portee, variantes").in("cle", cles).gte("at", new Date(now - 2 * DAY).toISOString()) : Promise.resolve({ data: [] as Releve[] }),
    ]);
    const old = new Map(((anciennes ?? []) as Ligne[]).map((l) => [l.cle, l]));
    const parCle = new Map<string, Releve[]>();
    for (const r of (rel ?? []) as Releve[]) parCle.set(r.cle, [...(parCle.get(r.cle) ?? []), r]);

    // Premier passage : gains bruts pour calculer la médiane du concurrent.
    const brut = ads.map((a) => mesurer({ portee: a.portee, variantes: a.variantes, debut: a.debut }, parCle.get(radarCle(a)) ?? [], now, 0));
    const mediane = median(brut.map((b) => b.g24).filter((g): g is number => g != null));

    const lignes: Ligne[] = [];
    const releves: Releve[] = [];
    ads.forEach((a) => {
      const cle = radarCle(a);
      const o = old.get(cle);
      const m = mesurer({ portee: a.portee, variantes: a.variantes, debut: a.debut }, parCle.get(cle) ?? [], now, mediane);
      let statut = o?.statut ?? "suivi";
      let decolle_at = o?.decolle_at ?? null;
      const dejaAlerte = decolle_at && now - new Date(decolle_at).getTime() < REALERTE;
      if (m.decolle && !dejaAlerte && statut !== "ignore" && statut !== "recree") {
        statut = "decolle";
        decolle_at = nowIso;
        nouvellesAlertes.set(p.page_id, [...(nouvellesAlertes.get(p.page_id) ?? []), cle]);
        res.decollages++;
      }
      lignes.push({
        cle, page_id: p.page_id, page_name: a.page_name || p.nom, app_slugs: p.apps, ad_id: a.id, ids: a.ids.slice(0, 200), texte: a.texte || null, titre: a.titre,
        debut: a.debut, active: true, variantes: a.variantes, portee: a.portee, gain_4h: m.gain_4h, gain_24h: m.gain_24h, rythme: m.rythme, score: m.score,
        decolle_at, statut, veille_id: o?.veille_id ?? null, first_seen: o?.first_seen ?? nowIso, releve_at: nowIso,
      });
      releves.push({ cle, at: nowIso, portee: a.portee, variantes: a.variantes });
    });
    if (lignes.length) {
      const { error } = await db.from("ads_radar").upsert(lignes, { onConflict: "cle" });
      if (error) { res.erreurs.push(`${p.nom} : ${error.message}`); continue; }
      const { error: e2 } = await db.from("ads_radar_releves").upsert(releves, { onConflict: "cle,at", ignoreDuplicates: true });
      if (e2) res.erreurs.push(`${p.nom} : ${e2.message}`);
    }
    // Les créas qui ne sont plus actives chez ce concurrent.
    const fini = [...old.keys()].filter((k) => !cles.includes(k) && old.get(k)!.active);
    if (fini.length) await db.from("ads_radar").update({ active: false, releve_at: nowIso }).in("cle", fini);
    res.creas += lignes.length;
  }

  // Les créas qui décollent : on retrouve (ou on copie) leur visuel dans la bibliothèque, pour les recréer.
  for (const [page_id, cles] of nouvellesAlertes) {
    const p = pages.find((x) => x.page_id === page_id)!;
    if (!(await lierVeille(db, cles)) && t?.importer !== false && apifyReady() && Date.now() - t0 < budget) {
      const { data: recent } = await db.from("ads_veille").select("id").eq("page_id", page_id).eq("source", "concurrent").gte("updated_at", new Date(now - IMPORT_DELAI).toISOString()).limit(1);
      if (!recent?.length) {
        try {
          await importAds(db, { page_id, page_name: p.nom, logo: p.logo, app_slug: p.apps[0] ?? null, who: "radar", limit: 400 });
          res.importees++;
        } catch (e) {
          res.erreurs.push(`Import ${p.nom} : ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
        }
        await lierVeille(db, cles);
      }
    }
  }
  // Celles qui n'avaient pas encore de visuel : un import fait depuis la bibliothèque a pu l'apporter.
  const { data: sans } = await db.from("ads_radar").select("cle").is("veille_id", null).in("statut", ["decolle", "vu"]).limit(200);
  if (sans?.length) await lierVeille(db, sans.map((s) => s.cle as string));

  await db.from("ads_radar_runs").insert({ par, pages: res.pages, creas: res.creas, decollages: res.decollages, erreur: res.erreurs.join(" · ").slice(0, 1000) || null });
  return res;
}

/** Relie les créas du radar à leur pub dans la bibliothèque (même id de pub Meta). Rend vrai si toutes sont reliées. */
async function lierVeille(db: SupabaseClient, cles: string[]) {
  const { data: rows } = await db.from("ads_radar").select("cle, page_id, ids, texte, veille_id").in("cle", cles);
  let ok = true;
  const parPage = new Map<string, { id: string; texte: string | null }[]>();
  for (const r of rows ?? []) {
    if (r.veille_id) continue;
    const ids = (r.ids as string[]).slice(0, 200);
    const { data: v } = ids.length ? await db.from("ads_veille").select("id").in("id", ids).limit(1) : { data: [] };
    let id = (v?.[0]?.id as string | undefined) ?? null;
    // Apify et l'API de Meta ne rendent pas toujours le même id pour une créa : on compare alors les textes.
    if (!id && r.texte) {
      if (!parPage.has(r.page_id)) {
        const { data: all } = await db.from("ads_veille").select("id, texte").eq("page_id", r.page_id).limit(1000);
        parPage.set(r.page_id, (all ?? []) as { id: string; texte: string | null }[]);
      }
      const t = normTexte(r.texte as string);
      id = parPage.get(r.page_id)!.find((x) => x.texte && normTexte(x.texte) === t)?.id ?? null;
    }
    if (id) await db.from("ads_radar").update({ veille_id: id }).eq("cle", r.cle);
    else ok = false;
  }
  return ok;
}
