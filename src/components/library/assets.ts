// The library's bundled files (logo, style art, rule images, the serif and
// its licence) by the key a plan names them with: "PrismatiXEngine_Logo.png",
// "skins/Washi/plate.png", "fonts/NotoSerifTC-Bold.ttf"...

const urls = import.meta.glob("../../lib/library/assets/**/*.{png,jpg,ttf,txt}", {eager: true, query: "?url", import: "default"}) as Record<string, string>;
const prefix = "../../lib/library/assets/";

export function libraryAssetUrl(key: string): string | undefined {
  return urls[`${prefix}${key}`];
}

/** The file's bytes as base64, for fs.writeBase64. */
export async function libraryAssetBase64(key: string): Promise<string> {
  const url = libraryAssetUrl(key);
  if (!url) throw new Error(`library asset ${key} is missing`);
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
