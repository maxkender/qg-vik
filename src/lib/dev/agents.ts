import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { llmJson } from "@/lib/agent/fal";
import { BOXES, gmailReady, gmailUrl, searchMails, type Box } from "@/lib/agent/gmail";

const text = (max: number) => z.string().trim().max(max * 3).transform((s) => s.slice(0, max));
const nullable = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional().transform((v) => v ?? null);

// ------------------------------------------------------------ rejets Apple
const Rejection = z.object({
  app: nullable(z.string()),
  version: nullable(text(20)),
  guideline: nullable(text(60)),
  resume: text(300),
  categorie: z.enum(["fiche", "code", "reponse", "bizarre"]),
  correction: text(1500),
  reponse: nullable(text(1500)),
  confiance: z.number().min(0).max(1),
});

/**
 * Lit les messages d'App Review d'Apple dans les boîtes branchées, les rattache à une app, et propose la correction.
 * Ne corrige rien, ne répond pas à Apple et ne resoumet rien : l'automatique est désactivé.
 */
export async function readRejections(db: SupabaseClient) {
  const { data: apps } = await db.from("apps").select("slug, name, bundle_id").eq("active", true);
  const { data: seen } = await db.from("dev_rejections").select("id");
  const known = new Set((seen ?? []).map((r) => r.id as string));
  let lus = 0;
  const erreurs: string[] = [];
  for (const box of Object.keys(BOXES) as Box[]) {
    if (!gmailReady(box)) continue;
    try {
      const mails = await searchMails(box, 'from:(apple.com) (subject:"App Review" OR subject:"Review of your" OR subject:"Guideline" OR "Resolution Center" OR "did not comply")', known, 10);
      for (const m of mails) {
        known.add(m.id);
        const c = await llmJson(
          Rejection,
          `Tu analyses un message d'App Review d'Apple pour Vik Studios (apps : ${(apps ?? []).map((a) => `${a.slug} (${a.name}${a.bundle_id ? `, ${a.bundle_id}` : ""})`).join(", ")}).
Champs : app (le slug, ou null), version, guideline (ex. « 3.1.2 »), resume (une phrase en français : ce qu'Apple reproche),
categorie : "fiche" si la correction se fait dans la fiche App Store (métadonnées, captures, liens) ; "code" si elle demande de changer l'app ; "reponse" s'il suffit de répondre à Apple (précision, compte de démo) ; "bizarre" si c'est flou, inhabituel ou pas un rejet (une app validée ou approuvée : resume commence par « App validée ») ;
correction (en français, précise et actionnable : quoi changer, où, et le texte exact à ajouter si besoin), reponse (le message à renvoyer à Apple en anglais, ou null), confiance (0 à 1).`,
          `Objet : ${m.subject}\n\n${m.text.slice(0, 5000)}`,
        ).catch((e) => { erreurs.push(String(e)); return null; });
        await db.from("dev_rejections").upsert({
          id: m.id, box, thread_id: m.threadId, url: gmailUrl(box, m.threadId), recu_le: new Date(m.at).toISOString(), objet: m.subject, texte: m.text.slice(0, 6000),
          app_slug: (apps ?? []).find((a) => a.slug === c?.app)?.slug ?? null, version: c?.version ?? null, guideline: c?.guideline ?? null, resume: c?.resume ?? null,
          categorie: c?.categorie ?? "bizarre", statut: c?.categorie === "bizarre" && /validée|approuvée|approved|pas un rejet|non d.un rejet|informatif/i.test(c.resume) ? "ignore" : "a_traiter", correction: c?.correction ?? null, reponse: c?.reponse ?? null, confiance: c?.confiance ?? null, analyse_le: c ? new Date().toISOString() : null, erreur: c ? null : "analyse impossible",
        }, { onConflict: "id", ignoreDuplicates: true });
        lus++;
      }
    } catch (e) {
      erreurs.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { lus, erreurs };
}

// ---------------------------------------------------------- fiche App Store
/** Les limites d'Apple. */
export const LIMITS = { nom: 30, sous_titre: 30, mots_cles: 100, promo: 170, description: 4000, nouveautes: 4000, play_courte: 80, play_longue: 4000 } as const;
const Listing = z.object({
  nom: text(LIMITS.nom), sous_titre: text(LIMITS.sous_titre), mots_cles: text(LIMITS.mots_cles), promo: text(LIMITS.promo), description: text(LIMITS.description),
  play_courte: text(LIMITS.play_courte).optional().transform((v) => v ?? null), play_longue: text(LIMITS.play_longue).optional().transform((v) => v ?? null),
});

/** Rédige la fiche App Store et Google Play d'une langue, à partir de ce que fait l'app. Le texte reste dans le QG : rien n'est envoyé à Apple. */
export function writeListing(input: { app: string; locale: string; pitch: string; current?: string | null }) {
  return llmJson(
    Listing,
    `Tu rédiges la fiche App Store de l'app ${input.app} (Vik Studios) pour la langue ${input.locale}, en optimisant le référencement (ASO).
Écris dans la langue ${input.locale}, naturellement, comme un natif. Respecte strictement les limites : nom ${LIMITS.nom} caractères, sous-titre ${LIMITS.sous_titre}, mots-clés ${LIMITS.mots_cles} (séparés par des virgules, sans espace, sans répéter les mots du nom ni du sous-titre), texte promotionnel ${LIMITS.promo}, description ${LIMITS.description}.
Description : une accroche forte, puis les bénéfices en courtes listes, puis une section abonnement claire (essai, renouvellement automatique, annulation dans les réglages) et les liens « Terms of Use » et « Privacy Policy ». Pas de promesse fausse ni de prix inventé.
Google Play : play_courte (description courte, ${LIMITS.play_courte} caractères max, sans emoji ni majuscules criardes), play_longue (description longue, ${LIMITS.play_longue} max ; Google indexe ce texte : répète naturellement les mots-clés importants, pas de liste de mots-clés brute, et « Google Play » à la place d'« App Store » pour l'abonnement).
Rends exactement ces clés (noms en français, valeurs dans la langue ${input.locale}) : {"nom","sous_titre","mots_cles","promo","description","play_courte","play_longue"}.`,
    `Ce que fait l'app :\n${input.pitch}${input.current ? `\n\nDescription actuelle (à améliorer) :\n${input.current.slice(0, 3000)}` : ""}`,
  );
}
