// Small copies of large images, made in the browser the first time a tile
// shows them, so scrolling back through thousands of backgrounds decodes a
// 320 px picture instead of the full-size file again.

const MAX_EDGE = 320;
const LIMIT = 2500;
const cache = new Map<string, string>();
const pending = new Set<string>();

export function thumbKey(path: string, mtime: number): string {
  return `${path}@${mtime}`;
}

export function cachedThumb(key: string): string | undefined {
  const url = cache.get(key);
  if (url) {
    // Keep recently used thumbnails at the end of the map (LRU).
    cache.delete(key);
    cache.set(key, url);
  }
  return url;
}

/** Called when a full-size image has loaded in a tile. */
export function rememberThumb(key: string, image: HTMLImageElement) {
  if (cache.has(key) || pending.has(key)) return;
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height || Math.max(width, height) <= MAX_EDGE * 1.5) return;
  const scale = MAX_EDGE / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  try {
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } catch {
    return;
  }
  pending.add(key);
  try {
    canvas.toBlob((blob) => {
      pending.delete(key);
      if (!blob) return;
      cache.set(key, URL.createObjectURL(blob));
      while (cache.size > LIMIT) {
        const [oldest, url] = cache.entries().next().value!;
        cache.delete(oldest);
        URL.revokeObjectURL(url);
      }
    }, "image/webp", 0.85);
  } catch {
    // A canvas tainted by a cross-origin image cannot be read; keep the original.
    pending.delete(key);
  }
}
