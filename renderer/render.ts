/**
 * Rendu local d'une créa : node --import tsx render.ts <props.json> <sortie.mp4> [apercu.jpg]
 * Les mêmes composants servent au serveur de rendu (server.ts).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

export const browserExecutable = process.env.CHROME_PATH || undefined;
let served: string | null = null;
export async function serveUrl() {
  served ??= await bundle({ entryPoint: path.resolve(import.meta.dirname, "src/index.ts") });
  return served;
}

/** Rend la vidéo MP4 (H.264 + AAC) et une image d'aperçu. */
export async function renderCrea(props: Record<string, unknown>, out: string, poster?: string) {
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
