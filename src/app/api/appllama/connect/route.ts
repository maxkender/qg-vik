import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APPLLAMA } from "@/lib/integrations/appllama";
import { requireMember } from "@/lib/sync/guard";

/**
 * Départ de la connexion Appllama (OAuth avec PKCE). Si le QG n'a pas encore d'identifiant client,
 * il s'enregistre auprès d'Appllama ; l'identifiant voyage dans un cookie de 10 minutes, jamais en base.
 */
export async function GET(request: Request) {
  const denied = await requireMember();
  if (denied) return denied;
  const origin = new URL(request.url).origin;
  const redirect = `${origin}/api/appllama/callback`;
  let client = process.env.APPLLAMA_CLIENT_ID && process.env.APPLLAMA_CLIENT_SECRET ? { id: process.env.APPLLAMA_CLIENT_ID.trim(), secret: process.env.APPLLAMA_CLIENT_SECRET.trim() } : null;
  if (!client) {
    const res = await fetch(`${APPLLAMA}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "QG Vik Studios", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "client_secret_post", scope: "appllama" }),
    });
    if (!res.ok) return NextResponse.json({ error: `Appllama refuse l'enregistrement (${res.status}).` }, { status: 502 });
    const out = (await res.json()) as { client_id: string; client_secret?: string };
    client = { id: out.client_id, secret: out.client_secret ?? "" };
  }
  const state = randomBytes(16).toString("hex");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  (await cookies()).set("qg_appllama", JSON.stringify({ state, verifier, id: client.id, secret: client.secret }), { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/appllama" });
  const q = new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: "code", scope: "appllama", state, code_challenge: challenge, code_challenge_method: "S256", resource: `${APPLLAMA}/mcp` });
  return NextResponse.redirect(`${APPLLAMA}/authorize?${q}`);
}
