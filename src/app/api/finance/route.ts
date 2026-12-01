import { NextResponse } from "next/server";
import type { OsSnapshot } from "@/lib/apps/types";
import { buildFinance, type CountryWeek, type RcDay } from "@/lib/finance/report";
import { parisDay, selectAll } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";
import { supabaseServer } from "@/lib/supabase/server";

/** Rentabilité par app, par semaine et par pays : proceeds RevenueCat moins coût des posteurs. */
export async function GET() {
  const denied = await requireMember();
  if (denied) return denied;
  const db = await supabaseServer();
  const today = parisDay(new Date());
  const since = new Date(new Date(`${today}T00:00:00Z`).getTime() - 70 * 864e5).toISOString().slice(0, 10);
  try {
    const [apps, rc, os, countries] = await Promise.all([
      selectAll<{ slug: string; name: string }>((a, b) => db.from("apps").select("slug, name").eq("active", true).order("sort_order").range(a, b)),
      selectAll<RcDay>((a, b) => db.from("rc_daily").select("date, app, revenue, proceeds").gte("date", since).order("date").range(a, b)),
      selectAll<{ date: string; app: string; os: unknown }>((a, b) => db.from("app_metrics_daily").select("date, app, os:metrics->os").gte("date", since).order("date").range(a, b)),
      selectAll<CountryWeek>((a, b) => db.from("rc_country_weekly").select("week, app, country, country_name, revenue, proceeds").gte("week", new Date(new Date(`${today}T00:00:00Z`).getTime() - 42 * 864e5).toISOString().slice(0, 10)).order("week").range(a, b)),
    ]);
    return NextResponse.json(buildFinance({ apps, rc: rc.map((r) => ({ ...r, revenue: r.revenue === null ? null : Number(r.revenue), proceeds: r.proceeds === null ? null : Number(r.proceeds) })), countries: countries.map((c) => ({ ...c, revenue: c.revenue === null ? null : Number(c.revenue), proceeds: c.proceeds === null ? null : Number(c.proceeds) })), os: os.map((o) => ({ date: o.date, app: o.app, os: (o.os as OsSnapshot | null) ?? null })), today, usdToEur: Number(process.env.USD_TO_EUR) || 0.92 }), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("finance:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Impossible de calculer la rentabilité." }, { status: 500 });
  }
}
