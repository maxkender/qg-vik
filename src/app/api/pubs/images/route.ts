import { NextResponse, type NextRequest } from "next/server";
import { importPhotos, type PhotoSource } from "@/lib/pubs/photos";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Bibliothèque photo des pubs : import en lot (Apify : Pinterest, Pexels ; ou liens), et recherche d'acteurs Apify. Lecture seule chez les sources. */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; q?: string; source?: PhotoSource; requete?: string; n?: number; categorie?: string; app_slug?: string | null; controle?: boolean };
  const tok = (process.env.APIFY_TOKEN ?? "").trim();
  if (body.action === "importer" && body.source && body.requete && body.categorie) {
    const { data } = await (await supabaseServer()).auth.getUser();
    const db = adminDb();
    const { data: me } = await db.from("profiles").select("short").eq("id", data.user!.id).maybeSingle();
    try {
      return NextResponse.json(await importPhotos(db, { source: body.source, requete: body.requete, n: Number(body.n) || 20, categorie: body.categorie, app_slug: body.app_slug ?? null, controle: body.controle !== false, who: me?.short ?? "?" }));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  if (body.action === "store" && body.q) {
    const r = await fetch(`https://api.apify.com/v2/store?${new URLSearchParams({ search: body.q, limit: "10" })}`, { headers: { Authorization: `Bearer ${tok}` }, cache: "no-store" });
    const j = (await r.json()) as { data?: { items?: { username: string; name: string; title: string; description: string; stats?: { totalUsers?: number }; currentPricingInfo?: unknown }[] } };
    return NextResponse.json((j.data?.items ?? []).map((a) => ({ id: `${a.username}~${a.name}`, title: a.title, users: a.stats?.totalUsers, desc: a.description?.slice(0, 140), prix: a.currentPricingInfo })));
  }
  if (body.action === "actor" && body.q) {
    const h = { Authorization: `Bearer ${tok}` };
    const a = (await (await fetch(`https://api.apify.com/v2/acts/${body.q}`, { headers: h, cache: "no-store" })).json()) as { data?: { exampleRunInput?: unknown; taggedBuilds?: { latest?: { buildId?: string } } } };
    const bid = a.data?.taggedBuilds?.latest?.buildId;
    const b = bid ? ((await (await fetch(`https://api.apify.com/v2/actor-builds/${bid}`, { headers: h, cache: "no-store" })).json()) as { data?: { inputSchema?: string; actorDefinition?: { input?: unknown } } }) : null;
    const schema = b?.data?.actorDefinition?.input ?? (b?.data?.inputSchema ? JSON.parse(b.data.inputSchema) : null);
    return NextResponse.json({ example: a.data?.exampleRunInput, props: Object.fromEntries(Object.entries((schema as { properties?: Record<string, { type?: string; description?: string; default?: unknown; enum?: unknown }> })?.properties ?? {}).map(([k, v]) => [k, { t: v.type, d: v.description?.slice(0, 90), def: v.default, e: v.enum }])) });
  }
  return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
}
