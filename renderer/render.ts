/**
 * Rendu local d'une créa : node --import tsx render.ts <props.json> <sortie.mp4> [apercu.jpg]
 * Les mêmes composants servent au serveur de rendu (server.ts).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

export const browserExecutable = process.env.CHROME_PATH || undefined;
let served: string | null = null;
export async function serveUrl() {
  served ??= await bundle({ entryPoint: path.resolve(import.meta.dirname, "src/index.ts") });
  return served;
}

/**
 * Télécharge les fichiers distants des props (tableaux, musique, captures) et les sert en local :
 * Chrome n'a plus besoin du réseau pendant le rendu, et chaque fichier n'est lu qu'une fois.
 */
async function localize(props: Record<string, unknown>) {
  const dir = mkdtempSync(path.join(tmpdir(), "crea-"));
  const files = new Map<string, string>();
  const server = createServer((req, res) => {
    const f = files.get(decodeURIComponent((req.url ?? "/").slice(1)));
    if (!f) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "access-control-allow-origin": "*" }).end(readFileSync(path.join(dir, f)));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const urls = new Set<string>();
  JSON.stringify(props, (_k, v) => { if (typeof v === "string" && /^https?:\/\//.test(v)) urls.add(v); return v; });
  const map = new Map<string, string>();
  let i = 0;
  for (const u of urls) {
    const res = await fetch(u);
    if (!res.ok) throw new Error(`Fichier introuvable (${res.status}) : ${u.split("?")[0]}`);
    const ext = path.extname(new URL(u).pathname) || "";
    const name = `f${i++}${ext}`;
    writeFileSync(path.join(dir, name), Buffer.from(await res.arrayBuffer()));
    files.set(name, name);
    map.set(u, `${base}/${name}`);
  }
  const local = JSON.parse(JSON.stringify(props), (_k, v) => (typeof v === "string" && map.has(v) ? map.get(v) : v)) as Record<string, unknown>;
  return { props: local, close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/** Rend la vidéo MP4 (H.264 + AAC) et une image d'aperçu. */
export async function renderCrea(remote: Record<string, unknown>, out: string, poster?: string) {
  const { props, close } = await localize(remote);
  try {
    await renderLocal(props, out, poster);
  } finally {
    close();
  }
}

async function renderLocal(props: Record<string, unknown>, out: string, poster?: string) {
  const url = await serveUrl();
  const composition = await selectComposition({ serveUrl: url, id: "Crea", inputProps: props, browserExecutable });
  await renderMedia({ composition, serveUrl: url, codec: "h264", audioCodec: "aac", outputLocation: out, inputProps: props, browserExecutable, crf: 20, pixelFormat: "yuv420p", chromiumOptions: { gl: "angle" } });
  if (poster) await renderStill({ composition, serveUrl: url, output: poster, inputProps: props, frame: Math.min(composition.durationInFrames - 1, Math.round(composition.durationInFrames * 0.55)), imageFormat: "jpeg", jpegQuality: 85, browserExecutable });
}

if (process.argv[1]?.endsWith("render.ts") && process.argv[2]) {
  const props = JSON.parse(readFileSync(process.argv[2], "utf8"));
  await renderCrea(props, process.argv[3] ?? "out.mp4", process.argv[4]);
  console.log("ok", process.argv[3]);
}
