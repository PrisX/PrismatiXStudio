// The library's bundled files (logo, style art, rule images, the serif and
// its licence) by the key a plan names them with: "PrismatiXEngine_Logo.png",
// "skins/Washi/plate.png", "fonts/NotoSerifTC-Bold.ttf"...

const urls = import.meta.glob("../../lib/library/assets/**/*.{png,jpg,ttf,txt}", {eager: true, query: "?url", import: "default"}) as Record<string, string>;
const prefix = "../../lib/library/assets/";

export function libraryAssetUrl(key: string): string | undefined {
  return urls[`${prefix}${key}`];
}

/**
 * The file's bytes, for fs.writeBytes. The library ships inside the app (it
 * is not a folder on disk the bridge could copy from), so the page sends it.
 */
export async function libraryAssetBlob(key: string): Promise<Blob> {
  const url = libraryAssetUrl(key);
  if (!url) throw new Error(`library asset ${key} is missing`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`library asset ${key} could not be read (${response.status})`);
  return response.blob();
}
