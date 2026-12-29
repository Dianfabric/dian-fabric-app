/**
 * Shrink a photo in the browser before upload: shorter side ≤ 1024px, JPEG, EXIF rotation baked in.
 * The embedding works on 448px inputs, so rankings do not change (cosine ≥ 0.99 vs the original), while a 3–12 MB
 * phone photo no longer hits the 4.5 MB request limit or a slow mobile uplink. Falls back to the original file.
 */
const SHORT_SIDE = 1024;

export async function shrinkImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, SHORT_SIDE / Math.min(bitmap.width, bitmap.height));
    if (scale === 1 && file.type === "image/jpeg" && file.size < 600 * 1024) { bitmap.close(); return file; }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); return file; }
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff"; // transparent PNGs would otherwise turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
