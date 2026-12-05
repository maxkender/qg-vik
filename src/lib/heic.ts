/** Une photo d'iPhone (HEIC/HEIF) : Chrome ne sait pas la lire, on la convertit en JPEG dans le navigateur. */
export const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || /\.(heic|heif)$/i.test(file.name);

/** L'image d'un fichier, prête à dessiner, y compris une photo HEIC. */
export async function toBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (e) {
    if (!isHeic(file)) throw e;
    const { heicTo } = await import("heic-to/next");
    const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.9 });
    return createImageBitmap(jpeg);
  }
}
