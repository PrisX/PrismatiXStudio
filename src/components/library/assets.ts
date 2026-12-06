// The library's bundled files (logo, style art, rule images, the serif and
// its licence) by the key a plan names them with: "PrismatiXEngine_Logo.png",
// "skins/Washi/plate.png", "fonts/NotoSerifTC-Bold.ttf"...

import {libraryFiles} from "@/lib/library/library-files";
import {previewKey} from "@/lib/library/preview-font";

const urls = import.meta.glob("../../lib/library/assets/**/*.{png,jpg,ttf,woff2,txt}", {eager: true, query: "?url", import: "default"}) as Record<string, string>;
const prefix = "../../lib/library/assets/";

export function libraryAssetUrl(key: string): string | undefined {
  return urls[`${prefix}${key}`];
}

/**
 * The file for showing in a preview: a font's small subset (built by
 * `pnpm subset-fonts`; the whole font until it exists), else the file itself.
 */
export function libraryPreviewUrl(key: string): string | undefined {
  return urls[`${prefix}${previewKey(key)}`] ?? libraryAssetUrl(key);
}

/**
 * The library's files as bytes or text. The library ships inside the app (it
 * is not a folder on disk the bridge could copy from), so the page sends
 * them; a small file the build inlined is decoded, never fetched
 * (lib/library/library-files.ts).
 */
export const library = libraryFiles(libraryAssetUrl, (url) => fetch(url));

/** The file's bytes, for fs.writeBytes. */
export async function libraryAssetBlob(key: string): Promise<Blob> {
  return new Blob([(await library.bytes(key)) as Uint8Array<ArrayBuffer>]);
}
