import { NextResponse, type NextRequest } from "next/server";
import { releverRadar } from "@/lib/pubs/radar";
import { adminDb } from "@/lib/sync/admin";

export const maxDuration = 300;

/** Toutes les 4 h (vercel.json), protégé par CRON_SECRET : le radar des pubs concurrentes. Lecture seule chez Meta. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  return NextResponse.json(await releverRadar(adminDb(), "cron"));
}
