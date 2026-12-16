/**
 * The browser's half of the bill photo (BILL_PHOTO): the chosen photo, HEIC included where the browser can show it, drawn
 * again on a canvas and saved as a new JPEG. A canvas keeps only pixels, so the location and every other tag the camera
 * wrote are gone before anything is sent; the server checks again (src/lib/server/billPhoto.ts).
 */

/** Under the server's MAX_PHOTO_BYTES (3.5 MB), leaving room for the form around it inside Vercel's 4.5 MB. */
export const TARGET_BYTES = 3_000_000;

/** The long side and quality of each try, largest first; a bill stays readable at 1,600 pixels. */
export const STEPS: ReadonlyArray<{ side: number; quality: number }> = [
  { side: 2400, quality: 0.85 },
  { side: 2000, quality: 0.8 },
  { side: 1600, quality: 0.75 },
  { side: 1200, quality: 0.7 },
];

/** Width and height that fit `side` on the long edge, never larger than the photo. */
export function fit(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The photo as a JPEG under TARGET_BYTES, or null when the browser cannot open it. */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    // an <img> applies the photo's own orientation, as the person saw it
    await img.decode();
    for (const step of STEPS) {
      const size = fit(img.naturalWidth, img.naturalHeight, step.side);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(img, 0, 0, size.width, size.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", step.quality));
      if (blob && blob.size <= TARGET_BYTES) return blob;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
