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
  return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
}
