import { NextResponse, type NextRequest } from "next/server";
import { runAgent } from "@/lib/agent/run";
import { syncControl } from "@/lib/control/sync";
import { readRejections } from "@/lib/dev/agents";
import { scanApp } from "@/lib/dev/scan";
import { adminDb } from "@/lib/sync/admin";

export const maxDuration = 300;

/** Toutes les heures (vercel.json), protégé par CRON_SECRET : lit les nouveaux mails et avis, les classe, prépare les brouillons. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  const db = adminDb();
  // Les relevés « Control » de l'OS d'abord (rapides), puis l'agent support.
  const control = await syncControl(db).catch((e) => String(e));
  const agent = await runAgent(db);
  // Développement : les rejets Apple à chaque passage, et une analyse par app une fois par jour.
  const rejets = await readRejections(db).catch((e) => String(e));
  const { data: apps } = await db.from("apps").select("slug").eq("active", true);
  const { data: scans } = await db.from("dev_app_settings").select("app_slug, scan_at");
  const stale = (apps ?? []).filter((a) => { const at = scans?.find((s) => s.app_slug === a.slug)?.scan_at; return !at || Date.now() - new Date(at).getTime() > 20 * 36e5; }).slice(0, 2);
  for (const a of stale) await scanApp(db, a.slug).catch(() => null);
  return NextResponse.json({ control, ...agent, rejets, analyses: stale.map((a) => a.slug) });
}
