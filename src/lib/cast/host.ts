import {call, fileUrl, fs} from "@/lib/host/bridge";
import {basename, join, useProject} from "@/lib/project/store";
import {serializePortrait, type PortraitLayer} from "./portrait";

// Typed wrappers for bridge/methods-cast.ts. Each one falls back to an
// in-app equivalent when the running bridge predates that file.

export type ImageSize = {width: number; height: number};
const sizeCache = new Map<string, ImageSize | null>();

function measureInBrowser(path: string): Promise<ImageSize | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({width: image.naturalWidth, height: image.naturalHeight});
    image.onerror = () => resolve(null);
    image.src = fileUrl(path);
  });
}

/** Pixel sizes of image files (absolute paths). */
export async function imageSizes(paths: readonly string[], options: {fresh?: boolean} = {}): Promise<Record<string, ImageSize | null>> {
  const wanted = [...new Set(paths)].filter((path) => options.fresh || !sizeCache.has(path));
  if (wanted.length > 0) {
    let result: Record<string, ImageSize | null> | null = null;
    try {
      result = await call<Record<string, ImageSize | null>>("cast.imageSizes", {paths: wanted});
    } catch {
      result = null;
    }
    if (result) for (const path of wanted) sizeCache.set(path, result[path] ?? null);
    // Formats the header reader does not know (SVG, AVIF) are measured by the browser.
    await Promise.all(wanted.filter((path) => !sizeCache.get(path)).map(async (path) => sizeCache.set(path, await measureInBrowser(path))));
  }
  return Object.fromEntries(paths.map((path) => [path, sizeCache.get(path) ?? null]));
}

export async function imageSize(path: string): Promise<ImageSize | null> {
  return (await imageSizes([path]))[path] ?? null;
}

export interface SdkDiagnostic {
  code?: string;
  message?: string;
  details?: string;
  path?: string;
}

/**
 * The canonical `.pxportrait` text: from the project's SDK when the bridge can
 * load it (so the bytes are exactly what the SDK writes), else the local mirror.
 */
export async function portraitText(input: {width: number; height: number; layers: readonly PortraitLayer[]}): Promise<{text: string; sdk: boolean; diagnostics: SdkDiagnostic[]}> {
  const local = serializePortrait(input);
  try {
    const root = useProject.getState().root ?? undefined;
    const result = await call<{valid: boolean; value?: string; diagnostics: SdkDiagnostic[]} | null>("cast.serializePortrait", {projectRoot: root, input});
    if (!result) return {text: local, sdk: false, diagnostics: []};
    if (result.valid && result.value) return {text: result.value, sdk: true, diagnostics: []};
    return {text: local, sdk: true, diagnostics: result.diagnostics};
  } catch {
    return {text: local, sdk: false, diagnostics: []};
  }
}

/** A file to bring into the project: a path (desktop) or a browser File. */
export type IncomingFile = {kind: "path"; path: string} | {kind: "file"; file: File};

export function incomingName(item: IncomingFile): string {
  return item.kind === "path" ? basename(item.path) : item.file.name;
}

export function incomingPreview(item: IncomingFile): string {
  return item.kind === "path" ? fileUrl(item.path) : URL.createObjectURL(item.file);
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/u, ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Copies files into `destination` (absolute) without overwriting, and returns
 * where each one landed. Files already inside the project stay where they are.
 */
export async function bringIntoProject(items: readonly IncomingFile[], destination: string): Promise<{item: IncomingFile; path: string; copied: boolean}[]> {
  const root = useProject.getState().root ?? "";
  const results: {item: IncomingFile; path: string; copied: boolean}[] = [];
  const outside = items.filter((item): item is {kind: "path"; path: string} => item.kind === "path" && !item.path.startsWith(`${root}/`));
  const inside = items.filter((item) => item.kind === "path" && item.path.startsWith(`${root}/`));
  const browserFiles = items.filter((item): item is {kind: "file"; file: File} => item.kind === "file");
  for (const item of inside) results.push({item, path: (item as {path: string}).path, copied: false});
  if (outside.length > 0) {
    const imported = await fs.import(outside.map((item) => item.path), destination);
    outside.forEach((item, index) => results.push({item, path: imported[index]?.path ?? join(destination, basename(item.path)), copied: true}));
  }
  if (browserFiles.length > 0) {
    await fs.mkdir(destination);
    const contents = await Promise.all(browserFiles.map((item) => toBase64(item.file)));
    const written = await fs.writeBase64Many(browserFiles.map((item, index) => ({path: join(destination, item.file.name), content: contents[index]!})));
    browserFiles.forEach((item, index) => results.push({item, path: written[index] ?? join(destination, item.file.name), copied: true}));
  }
  const order = new Map(items.map((item, index) => [item, index]));
  return results.sort((a, b) => (order.get(a.item) ?? 0) - (order.get(b.item) ?? 0));
}

export const imageExtensions = ["png", "webp", "jpg", "jpeg", "gif", "bmp", "avif"];

export function isImageName(name: string): boolean {
  return new RegExp(`\\.(?:${imageExtensions.join("|")})$`, "iu").test(name);
}
