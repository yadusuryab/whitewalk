// lib/compress-image.ts
const MAX_PIXELS = 16_000_000; // safe for iOS Safari
const SCALE_STEPS = [1, 0.85, 0.7, 0.55, 0.4]; // progressively shrink if still too big
const QUALITY_STEPS = [0.7, 0.6, 0.5, 0.4];

type Source = { src: CanvasImageSource; w: number; h: number; close: () => void };

async function loadSource(file: File): Promise<Source> {
  try {
    const bmp = await createImageBitmap(file);
    return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch {
    // Fallback for formats createImageBitmap can't handle
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    // Keep the URL alive until we've drawn; revoke on close()
    return {
      src: img,
      w: img.naturalWidth,
      h: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, type, q);
    } catch {
      resolve(null);
    }
  });
}

let webpSupported: boolean | undefined;
function supportsWebp(): boolean {
  if (webpSupported === undefined) {
    try {
      webpSupported = document
        .createElement("canvas")
        .toDataURL("image/webp")
        .startsWith("data:image/webp");
    } catch {
      webpSupported = false;
    }
  }
  return webpSupported;
}

function render(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // White background so transparent PNGs don't turn black as JPEG
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function compressImage(
  file: File,
  maxW = 1000,
  maxH = 4000, // limits tall screenshots
  q = 0.7,
  maxBytes = 900 * 1024 // target upload size; tune to your server limit
): Promise<File> {
  let source: Source | null = null;
  try {
    source = await loadSource(file);
    const { src, w, h } = source;
    if (!w || !h) return file;

    let baseScale = Math.min(1, maxW / w, maxH / h);
    if (w * baseScale * h * baseScale > MAX_PIXELS) {
      baseScale = Math.sqrt(MAX_PIXELS / (w * h));
    }

    const type = supportsWebp() ? "image/webp" : "image/jpeg";
    const ext = type === "image/webp" ? "webp" : "jpg";
    const qualities = [q, ...QUALITY_STEPS.filter((v) => v < q)];

    let best: Blob | null = null;

    for (const step of SCALE_STEPS) {
      const canvas = render(src, w * baseScale * step, h * baseScale * step);
      if (!canvas) break;

      for (const quality of qualities) {
        const blob = await toBlob(canvas, type, quality);
        if (!blob || blob.type !== type) continue;
        if (!best || blob.size < best.size) best = blob;
        if (blob.size <= maxBytes) {
          canvas.width = canvas.height = 0; // free memory
          return new File([blob], `payment.${ext}`, { type });
        }
      }
      canvas.width = canvas.height = 0;
    }

    // Never reached the target: use the smallest result, but never something bigger than the original
    if (best && best.size < file.size) {
      return new File([best], `payment.${ext}`, { type });
    }
    return file;
  } catch (err) {
    console.warn("compressImage failed, using original", err);
    return file;
  } finally {
    source?.close();
  }
}