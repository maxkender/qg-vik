import { NextResponse, type NextRequest } from "next/server";
import { veoEnFile } from "@/lib/pubs/veo-file";
import { adminDb } from "@/lib/sync/admin";
import { checkWorker, takeRenderJob } from "@/lib/pubs/recording";

/** Appelée par le serveur de montage (Railway) toutes les quelques secondes : y a-t-il un rendu à faire ? */
export async function POST(request: NextRequest) {
  if (!checkWorker(request.headers.get("x-worker-secret"))) return NextResponse.json({ error: "Refusé." }, { status: 401 });
  const db = adminDb();
  await veoEnFile(db);
  const job = await takeRenderJob(db);
  return NextResponse.json(job ?? { rien: true });
}
