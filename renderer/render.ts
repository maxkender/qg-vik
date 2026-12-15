/**
 * Rendu local d'une créa : node --import tsx render.ts <props.json> <sortie.mp4> [apercu.jpg]
 * Les mêmes composants servent au serveur de rendu (server.ts).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";

export const browserExecutable = process.env.CHROME_PATH || undefined;
// Une seule mise en paquet, partagée par les rendus qui démarrent en même temps.
let served: Promise<string> | null = null;
export function serveUrl() {
  served ??= bundle({ entryPoint: path.resolve(import.meta.dirname, "src/index.ts") });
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
  let beats: number[] | null = null;
  let i = 0;
  for (const u of urls) {
    // Quelques essais : un fichier en cours de réécriture répond 400 un court instant.
    let res = await fetch(u);
    for (let essai = 0; !res.ok && essai < 3; essai++) { await new Promise((r) => setTimeout(r, 3000 * (essai + 1))); res = await fetch(u); }
    if (!res.ok) throw new Error(`Fichier introuvable (${res.status}) : ${u.split("?")[0]}`);
    const ext = path.extname(new URL(u).pathname) || "";
    const name = `f${i++}${ext}`;
    writeFileSync(path.join(dir, name), Buffer.from(await res.arrayBuffer()));
    let served = name;
    if (/\.(mov|m4v|hevc)$/i.test(ext)) {
      // Vidéos d'iPhone (HEVC, cadence variable) : le moteur de rendu perd des images. Conversion en H.264 à cadence fixe.
      served = `f${i - 1}-h264.mp4`;
      execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-loglevel", "error", "-y", "-i", path.join(dir, name), "-vf", "scale='min(1080,iw)':-2,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", path.join(dir, served)]);
    } else if (u === props.musique || /\.(mp3|ogg|oga|wav|flac|m4a)$/i.test(ext)) {
      // Musique : on coupe le silence du début et on ramène le volume au niveau des réseaux sociaux (-16 LUFS).
      served = `f${i - 1}-norm.m4a`;
      execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-loglevel", "error", "-y", "-i", path.join(dir, name), "-t", "40", "-af", "silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", path.join(dir, served)]);
    }
    if (u === props.musique) beats = detectBeats(path.join(dir, served));
    files.set(served, served);
    map.set(u, `${base}/${served}`);
  }
  const local = JSON.parse(JSON.stringify(props), (_k, v) => (typeof v === "string" && map.has(v) ? map.get(v) : v)) as Record<string, unknown>;
  if (beats && !local.beats) local.beats = beats;
  return { props: local, close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/**
 * Les temps forts de la musique (s) : montées brusques d'énergie, avec un seuil qui suit le niveau du morceau.
 * Suffit pour caler les coupes d'un montage, y compris sur du piano ou des cordes.
 */
export function detectBeats(file: string): number[] {
  const RATE = 11025, HOP = 256, WIN = 1024;
  const pcm = execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-loglevel", "error", "-i", file, "-t", "40", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const env: number[] = [];
  for (let s = 0; s + WIN < x.length; s += HOP) {
    let e = 0, d = 0;
    for (let j = s; j < s + WIN; j++) { e += x[j] * x[j]; if (j > s) d += Math.abs(x[j] - x[j - 1]); }
    env.push(Math.log1p(1000 * e / WIN) + 0.5 * Math.log1p(100 * d / WIN));
  }
  const flux = env.map((v, i) => Math.max(0, v - (env[i - 1] ?? v)));
  const dt = HOP / RATE, out: number[] = [];
  const W = Math.round(0.6 / dt);
  for (let i = 1; i < flux.length - 1; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(flux.length, i + W);
    let m = 0; for (let j = lo; j < hi; j++) m += flux[j];
    const mean = m / (hi - lo);
    if (flux[i] > mean * 1.8 + 0.01 && flux[i] >= flux[i - 1] && flux[i] > flux[i + 1]) {
      const t = i * dt;
      if (!out.length || t - out[out.length - 1] > 0.25) out.push(Math.round(t * 1000) / 1000);
    }
  }
  return out;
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

/** Onglets Chrome par rendu : les cœurs de la machine partagés entre les rendus qui tournent en même temps. */
const PAR_RENDU = Math.max(1, Math.floor(cpus().length / Math.max(1, Number(process.env.RENDER_CONCURRENCY) || 1)));

/**
 * Un seul Chrome pour tous les rendus (des onglets par rendu) : en ouvrir trois par créa, à plusieurs créas
 * en même temps, saturait la machine (« Timed out … trying to connect to the browser »).
 */
const chromiumOptions = { gl: "angle" as const };
let navigateur: ReturnType<typeof openBrowser> | null = null;
const chrome = () => (navigateur ??= openBrowser("chrome", { browserExecutable, chromiumOptions }).catch((e) => { navigateur = null; throw e; }));
async function relancerChrome() {
  const b = navigateur;
  navigateur = null;
  await b?.then((x) => x.close({ silent: true })).catch(() => {});
}

async function renderLocal(props: Record<string, unknown>, out: string, poster?: string) {
  try {
    await renderOnce(props, out, poster);
  } catch (e) {
    // Chrome planté ou injoignable : on en relance un neuf et on réessaie une fois.
    if (!/browser|Target closed|Session closed|Protocol error|crashed/i.test(String(e))) throw e;
    await relancerChrome();
    await renderOnce(props, out, poster);
  }
}

async function renderOnce(props: Record<string, unknown>, out: string, poster?: string) {
  const url = await serveUrl();
  const puppeteerInstance = await chrome();
  const composition = await selectComposition({ serveUrl: url, id: "Crea", inputProps: props, puppeteerInstance, browserExecutable, chromiumOptions, timeoutInMilliseconds: 180_000 });
  await renderMedia({ composition, serveUrl: url, codec: "h264", audioCodec: "aac", outputLocation: out, inputProps: props, puppeteerInstance, browserExecutable, crf: 20, pixelFormat: "yuv420p", chromiumOptions, concurrency: PAR_RENDU, timeoutInMilliseconds: 180_000, offthreadVideoCacheSizeInBytes: 512 * 1024 * 1024 });
  if (poster) await renderStill({ composition, serveUrl: url, output: poster, inputProps: props, puppeteerInstance, frame: Math.min(composition.durationInFrames - 1, Math.round(composition.durationInFrames * 0.55)), imageFormat: "jpeg", jpegQuality: 85, browserExecutable, chromiumOptions });
}

if (process.argv[1]?.endsWith("render.ts") && process.argv[2]) {
  const props = JSON.parse(readFileSync(process.argv[2], "utf8"));
  await renderCrea(props, process.argv[3] ?? "out.mp4", process.argv[4]);
  console.log("ok", process.argv[3]);
}
