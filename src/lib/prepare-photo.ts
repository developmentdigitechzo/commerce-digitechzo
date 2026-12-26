const MAX_SIDE = 2400;
export const UPLOAD_LIMIT = 8 * 1024 * 1024;

/** Phone photos are large: shrink in the browser first so the upload is quick on mobile data. Falls back to the original file. */
export async function prepareFile(file: File): Promise<Blob> {
  if (file.size <= 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff"; // JPEG has no transparency: without this a cut-out photo gets a black background
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    return blob ?? file;
  } catch {
    return file;
  }
}
