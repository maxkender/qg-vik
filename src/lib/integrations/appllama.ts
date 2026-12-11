import "server-only";

/**
 * Appllama (bibliothèque d'écrans des apps qui gagnent le plus) via son serveur MCP, en lecture seule.
 * Connexion OAuth faite une fois depuis le QG (/api/appllama/connect) ; les valeurs vont dans Vercel :
 * APPLLAMA_CLIENT_ID, APPLLAMA_CLIENT_SECRET, APPLLAMA_REFRESH_TOKEN. Rien n'est gardé en base.
 * Chaque appel d'outil coûte 1 crédit Appllama ; les images expirent au bout d'une heure : on ne les stocke pas.
 */
export const APPLLAMA = "https://mcp.appllama.io";
export const appllamaReady = () => Boolean(process.env.APPLLAMA_CLIENT_ID && process.env.APPLLAMA_CLIENT_SECRET && process.env.APPLLAMA_REFRESH_TOKEN);

let access: { token: string; until: number } | null = null;
let refresh: string | null = null;
let session: string | null = null;

async function token(): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  const res = await fetch(`${APPLLAMA}/token`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh ?? process.env.APPLLAMA_REFRESH_TOKEN!.trim(), client_id: process.env.APPLLAMA_CLIENT_ID!.trim(), client_secret: process.env.APPLLAMA_CLIENT_SECRET!.trim() }),
  });
  if (!res.ok) throw new Error(`Appllama : autorisation refusée (${res.status}). Reconnecte Appllama depuis la page Concurrents.`);
  const out = (await res.json()) as { access_token: string; expires_in?: number; refresh_token?: string };
  // Si Appllama fait tourner l'autorisation, on garde la nouvelle en mémoire le temps de cette instance.
  if (out.refresh_token) refresh = out.refresh_token;
  access = { token: out.access_token, until: Date.now() + Math.max(60, (out.expires_in ?? 3600) - 120) * 1000 };
  return access.token;
}

async function rpc(body: Record<string, unknown>, withSession = true) {
  const res = await fetch(`${APPLLAMA}/mcp`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(withSession && session ? { "Mcp-Session-Id": session } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", ...body }),
  });
  if (!res.ok) throw new Error(`Appllama : réponse ${res.status} (${(await res.text()).slice(0, 160)})`);
  const sid = res.headers.get("mcp-session-id");
  if (sid) session = sid;
  const text = await res.text();
  if (!text.trim()) return null;
  // Réponse JSON, ou flux SSE dont on garde le dernier message.
  const json = (res.headers.get("content-type") ?? "").includes("event-stream")
    ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean).at(-1)
    : text;
  return json ? (JSON.parse(json) as { result?: { content?: { type: string; text?: string }[]; isError?: boolean }; error?: { message: string } }) : null;
}

async function init() {
  session = null;
  await rpc({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "qg-vik", version: "1.0" } } }, false);
  await rpc({ method: "notifications/initialized" });
}

/** Appelle un outil Appllama et rend son JSON. */
export async function appllama<T>(tool: string, args: Record<string, unknown>): Promise<T> {
  if (!appllamaReady()) throw new Error("Appllama n'est pas connecté.");
  if (!session) await init();
  let out = await rpc({ id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } }).catch(async (e) => {
    // Session expirée : on la recrée une fois.
    if (!/40[04]/.test(String(e))) throw e;
    await init();
    return rpc({ id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } });
  });
  if (out?.error) throw new Error(`Appllama : ${out.error.message}`);
  const text = out?.result?.content?.find((c) => c.type === "text")?.text ?? "";
  if (out?.result?.isError) throw new Error(`Appllama : ${text.slice(0, 200)}`);
  out = null;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Appllama : réponse illisible");
  }
}

export type AppllamaApp = {
  app_id: string; name: string; publisher?: string; revenue?: { display: string; monthly_usd: number | null; as_of?: string } | null; downloads?: { display: string; value: number | null } | null;
  rating?: { average: number; count: number } | null; in_app_purchases?: { title: string; duration: string; price: string }[]; flows?: { name: string; screens: number }[]; launched?: string; category_rank?: { rank: number | null; category: string | null } | null;
  top_countries?: unknown; screens_count?: number;
};
export type AppllamaScreen = { screen_id: string; name?: string; flow?: string; kind?: string; media_url?: string; compatible_media_url?: string | null; ui_elements?: string[] };

/** La fiche d'une app (son identifiant App Store). Null si Appllama ne l'a pas. */
export async function appllamaApp(storeId: string): Promise<AppllamaApp | null> {
  try {
    const out = await appllama<AppllamaApp & { app?: AppllamaApp }>("get_app", { app_id: storeId });
    return out.app ?? out;
  } catch (e) {
    if (/not found|introuvable|unknown app|no app/i.test(String(e))) return null;
    throw e;
  }
}

/** Les écrans d'une section (welcome-screen | onboarding | paywall), dans l'ordre du parcours. Les liens expirent en ~1 h. */
export async function appllamaScreens(storeId: string, section: string, pages = 1) {
  const screens: { id: string; nom: string | null; parcours: string | null; url: string; video: boolean; elements: string[] }[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < pages; i++) {
    const out: { screens?: AppllamaScreen[]; next_cursor?: string | null } = await appllama("list_app_screens", { app_id: storeId, section, ...(cursor ? { cursor } : {}) });
    for (const s of out.screens ?? []) {
      const url = s.compatible_media_url || s.media_url;
      if (url) screens.push({ id: s.screen_id, nom: s.name ?? null, parcours: s.flow ?? null, url, video: s.kind === "video", elements: (s.ui_elements ?? []).slice(0, 8) });
    }
    cursor = out.next_cursor ?? null;
    if (!cursor) break;
  }
  return screens;
}
