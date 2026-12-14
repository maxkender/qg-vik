import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/sync/admin";
import { checkWorker, takeRenderJob } from "@/lib/pubs/recording";

/** Appelée par le serveur de montage (Railway) toutes les quelques secondes : y a-t-il un rendu à faire ? */
export async function POST(request: NextRequest) {
  if (!checkWorker(request.headers.get("x-worker-secret"))) return NextResponse.json({ error: "Refusé." }, { status: 401 });
  const job = await takeRenderJob(adminDb());
  return NextResponse.json(job ?? { rien: true });
}
