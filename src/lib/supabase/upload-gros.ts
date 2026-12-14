"use client";
import { Upload } from "tus-js-client";
import { supabaseBrowser } from "./client";
import { supabaseEnv } from "./env";

/**
 * Envoi d'un gros fichier par morceaux de 6 Mo (protocole TUS de Supabase) : il reprend tout seul après une coupure.
 * En dessous de 6 Mo, l'envoi normal suffit.
 */
export async function uploadGros(bucket: string, path: string, file: File, onProgress?: (pct: number) => void): Promise<string | null> {
  const db = supabaseBrowser();
  if (file.size < 6 * 1024 * 1024) {
    const { error } = await db.storage.from(bucket).upload(path, file, { contentType: file.type });
    return error?.message ?? null;
  }
  const { data } = await db.auth.getSession();
  const { url, key } = supabaseEnv();
  return new Promise((ok) => {
    const up = new Upload(file, {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${data.session?.access_token ?? ""}`, apikey: key, "x-upsert": "true" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: { bucketName: bucket, objectName: path, contentType: file.type || "video/mp4", cacheControl: "3600" },
      chunkSize: 6 * 1024 * 1024,
      onError: (e) => ok(String((e as { originalResponse?: { getBody(): string } }).originalResponse?.getBody?.() || e.message)),
      onProgress: (sent, total) => onProgress?.(Math.round((sent / total) * 100)),
      onSuccess: () => ok(null),
    });
    void up.findPreviousUploads().then((prev) => { if (prev.length) up.resumeFromPreviousUpload(prev[0]); up.start(); });
  });
}
