import { NextResponse, type NextRequest } from "next/server";
import { requireMember } from "@/lib/sync/guard";

export const maxDuration = 300;

/** Bibliothèque photo des pubs : recherche d'acteurs Apify (lecture seule). */
export async function POST(request: NextRequest) {
  const denied = await requireMember();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { action?: string; q?: string };
  const tok = (process.env.APIFY_TOKEN ?? "").trim();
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
