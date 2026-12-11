import { cookies } from "next/headers";
import { APPLLAMA } from "@/lib/integrations/appllama";
import { requireMember } from "@/lib/sync/guard";

const esc = (v: string) => v.replace(/[<>&"]/g, "");
const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="robots" content="noindex"><title>${title}</title>
<body style="font:15px/1.5 system-ui,sans-serif;max-width:680px;margin:8vh auto;padding:0 20px;color:#111">
<h1 style="font-size:22px">${title}</h1>${body}<p><a href="/concurrents">Retour au QG</a></p></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
const field = (name: string, value: string) => `<p style="margin:14px 0 4px"><code>${name}</code></p><textarea readonly rows="2" style="width:100%;font:13px ui-monospace,monospace;padding:8px" onclick="this.select()">${esc(value)}</textarea>`;

/** Retour d'Appllama. Les valeurs sont affichées une seule fois pour être rangées dans Vercel : ni base, ni code, ni journaux. */
export async function GET(request: Request) {
  const denied = await requireMember();
  if (denied) return denied;
  const url = new URL(request.url);
  const jar = await cookies();
  let saved: { state: string; verifier: string; id: string; secret: string } | null = null;
  try {
    saved = JSON.parse(jar.get("qg_appllama")?.value ?? "null");
  } catch {}
  jar.delete({ name: "qg_appllama", path: "/api/appllama" });
  const code = url.searchParams.get("code");
  if (!saved || !code || url.searchParams.get("state") !== saved.state) return page("Connexion interrompue", "<p>Recommence depuis la page Concurrents.</p>");
  const res = await fetch(`${APPLLAMA}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${url.origin}/api/appllama/callback`, code_verifier: saved.verifier, client_id: saved.id, client_secret: saved.secret, resource: `${APPLLAMA}/mcp` }),
  });
  if (!res.ok) return page("Appllama a refusé", `<p>Réponse ${res.status}. Recommence depuis la page Concurrents.</p>`);
  const out = (await res.json()) as { refresh_token?: string };
  if (!out.refresh_token) return page("Appllama n'a pas donné d'autorisation durable", "<p>Recommence depuis la page Concurrents.</p>");
  return page(
    "Appllama connecté",
    `<p>Copie ces trois valeurs dans Vercel (projet qg-vik → Settings → Environment Variables), puis redéploie. Elles ne s'afficheront plus : ferme cet onglet ensuite.</p>
${field("APPLLAMA_CLIENT_ID", saved.id)}${field("APPLLAMA_CLIENT_SECRET", saved.secret)}${field("APPLLAMA_REFRESH_TOKEN", out.refresh_token)}`,
  );
}
