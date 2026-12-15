import { NextResponse, type NextRequest } from "next/server";
import { copierVersQg, lireCreateurs, osDb } from "@/lib/os/gigs";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Créateurs et gigs : lu et écrit dans l'OS (règle 1). Rien n'est supprimé dans l'OS ; tout part d'un clic d'un membre. */
export async function GET() {
  const denied = await requireMember();
  if (denied) return denied;
  try {
    return NextResponse.json(await lireCreateurs());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

type Body = {
  action?: string; poster_id?: string; pays?: string; langues?: string[]; etoiles?: number | null; note?: string;
  gig?: { application_id: string; langue: string; titre: string; consigne?: string; nb_videos: number; tarif: number; type: "brut" | "post"; exemple_url?: string; date_limite?: string; poster_id?: string | null };
  id?: string; accepter?: boolean; motif?: string;
};

export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const b = (await request.json().catch(() => ({}))) as Body;
  const { data: u } = await (await supabaseServer()).auth.getUser();
  const qg = adminDb();
  const { data: me } = await qg.from("profiles").select("short").eq("id", u.user!.id).maybeSingle();
  const who = me?.short ?? "?";
  const os = osDb();
  try {
    if (b.action === "chercher" && b.note?.trim()) {
      const t = b.note.trim().replace(/[%,()]/g, "").slice(0, 40);
      const { data: roles } = await os.from("user_roles").select("user_id").eq("role", "poster");
      const ids = new Set((roles ?? []).map((r) => r.user_id));
      const { data } = await os.from("profiles").select("id, prenom, nom, is_active").or(`prenom.ilike.%${t}%,nom.ilike.%${t}%`).eq("is_active", true).limit(40);
      return NextResponse.json({ posteurs: (data ?? []).filter((x) => ids.has(x.id)).slice(0, 12).map((x) => ({ id: x.id, nom: [x.prenom, x.nom].filter(Boolean).join(" ") })) });
    }
    if (b.action === "inviter" && b.poster_id) {
      const { error } = await os.from("gig_createurs").upsert({ poster_id: b.poster_id, actif: true, pays: b.pays?.trim().toUpperCase().slice(0, 2) || null, langues: (b.langues ?? []).slice(0, 10) }, { onConflict: "poster_id" });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "retirer" && b.poster_id) {
      const { error } = await os.from("gig_createurs").update({ actif: false }).eq("poster_id", b.poster_id);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "noter" && b.poster_id) {
      const patch: Record<string, unknown> = {};
      if (b.etoiles !== undefined) patch.etoiles = b.etoiles == null ? null : Math.max(1, Math.min(5, Math.round(b.etoiles)));
      if (b.note !== undefined) patch.note = b.note.slice(0, 500) || null;
      const { error } = await os.from("gig_createurs").update(patch).eq("poster_id", b.poster_id);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "creer_gig" && b.gig) {
      const g = b.gig;
      if (!g.titre?.trim() || !g.application_id || !g.langue) throw new Error("Titre, app et langue obligatoires.");
      const { data, error } = await os.from("gigs").insert({
        application_id: g.application_id, langue: g.langue, titre: g.titre.trim().slice(0, 140), consigne: (g.consigne ?? "").slice(0, 3000),
        nb_videos: Math.max(1, Math.min(100, Math.round(g.nb_videos || 1))), tarif: Math.max(0, Math.min(1000, Number(g.tarif) || 0)),
        type: g.type === "post" ? "post" : "brut", exemple_url: g.exemple_url?.trim() || null, date_limite: g.date_limite || null, poster_id: g.poster_id || null, cree_par: who,
      }).select("id").single();
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true, id: data.id });
    }
    if (b.action === "fermer_gig" && b.id) {
      const { error } = await os.from("gigs").update({ statut: "ferme" }).eq("id", b.id);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "rouvrir_gig" && b.id) {
      const { error } = await os.from("gigs").update({ statut: "ouvert" }).eq("id", b.id);
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "decider" && b.id && typeof b.accepter === "boolean") {
      const { data: l } = await os.from("gig_livraisons").select("id, gig_id, poster_id, chemin, nom_fichier, statut").eq("id", b.id).single();
      if (!l) throw new Error("Vidéo introuvable.");
      if (l.statut !== "deposee") throw new Error("Déjà décidée.");
      let asset: string | null = null;
      if (b.accepter) {
        // La vidéo acceptée entre dans les assets du QG avant que la décision soit écrite : jamais de bonus sans fichier.
        const [{ data: g }, { data: p }, { data: q }] = await Promise.all([
          os.from("gigs").select("titre, langue, type, application:applications(slug)").eq("id", l.gig_id).single(),
          os.from("profiles").select("prenom").eq("id", l.poster_id).maybeSingle(),
          os.from("gig_questionnaires").select("visage, parler").eq("poster_id", l.poster_id).maybeSingle(),
        ]);
        const slug = (g?.application as { slug?: string } | null)?.slug ?? null;
        const { data: app } = slug ? await qg.from("apps").select("slug").eq("slug", slug).maybeSingle() : { data: null };
        asset = crypto.randomUUID();
        const ext = (/\.(\w+)$/.exec(String(l.nom_fichier ?? l.chemin))?.[1] ?? "mp4").toLowerCase();
        const dest = `assets/${app?.slug ?? "commun"}/gig-${asset}.${ext}`;
        const taille = await copierVersQg(String(l.chemin), dest);
        const prenom = String(p?.prenom ?? "createur").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
        const { error: e2 } = await qg.from("ads_assets").insert({
          id: asset, app_slug: app?.slug ?? null, type: "video", nom: `Gig · ${p?.prenom ?? "?"} · ${g?.titre ?? ""}`.slice(0, 120), fichier: dest, taille,
          tags: ["gig", "ugc", prenom, ...(q?.visage === "oui" ? ["visage"] : []), ...(g?.langue ? [g.langue] : [])], formats: [], source: `gig:${l.id}`,
          licence: "Créateur sous avenant gig v1", meta: { gig: l.gig_id, poster_id: l.poster_id, fichier_origine: l.nom_fichier }, created_by: who,
        });
        if (e2) throw new Error(e2.message);
      }
      const { data: r, error } = await os.rpc("gig_decider", { p_livraison: l.id, p_accepter: b.accepter, p_motif: b.motif ?? null, p_par: who, p_qg_asset: asset });
      if (error) throw new Error(error.message);
      const out = r as { ok: boolean; erreur?: string; lundi?: string };
      if (!out.ok) throw new Error(out.erreur ?? "Refusé par l'OS.");
      return NextResponse.json({ ok: true, lundi: out.lundi ?? null, asset });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
