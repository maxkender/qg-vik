import { NextResponse } from "next/server";
import { ascUploadShot, playShotsEnd, playShotsStart, playShotUpload } from "@/lib/dev/captures";
import { adminDb } from "@/lib/sync/admin";
import { requireMember } from "@/lib/sync/guard";

export const maxDuration = 120;

/**
 * Captures d'écran vers les stores, sur un clic d'un membre (une image par requête) :
 * - store=asc : app, locale, size (6.9 | 6.5), reset (1 pour la première image), file ;
 * - store=play : step=debut (app, locale) → edit ; step=image (edit, locale, file) ; step=fin (edit, commit).
 */
export async function POST(request: Request) {
  const denied = await requireMember();
  if (denied) return denied;
  const form = await request.formData();
  const get = (k: string) => String(form.get(k) ?? "");
  const app = get("app");
  const locale = get("locale");
  const db = adminDb();
  const file = form.get("file");
  const bytes = file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null;
  try {
    if (!app) return NextResponse.json({ error: "App manquante." }, { status: 400 });
    if (get("store") === "asc") {
      if (!bytes || !locale) return NextResponse.json({ error: "Image ou langue manquante." }, { status: 400 });
      return NextResponse.json(await ascUploadShot(db, app, { locale, size: get("size"), reset: get("reset") === "1", name: get("name") || "capture.jpg", bytes }));
    }
    if (get("store") === "play") {
      const step = get("step");
      if (step === "debut" && locale) return NextResponse.json(await playShotsStart(db, app, locale));
      if (step === "image" && bytes && locale && get("edit")) return NextResponse.json(await playShotUpload(db, app, get("edit"), locale, bytes, (file as Blob).type || "image/jpeg"));
      if (step === "fin" && get("edit")) return NextResponse.json(await playShotsEnd(db, app, get("edit"), get("commit") === "1"));
    }
    return NextResponse.json({ error: "Requête incomplète." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 400) : "Erreur." }, { status: 502 });
  }
}
