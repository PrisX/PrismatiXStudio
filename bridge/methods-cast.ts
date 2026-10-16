import {open} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {methods as core, type BridgeContext} from "./methods.ts";

// Cast workspace methods: layered portraits through the project's own
// Authoring SDK, and image sizes read from file headers (fast for hundreds
// of layers, no decoding).

type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<{sdk: string | null}>;

interface PortraitResult {
  valid: boolean;
  value?: string;
  diagnostics: {code?: string; message?: string; path?: string; details?: string; severity?: string}[];
}

async function loadSdk(projectRoot: string | undefined, context: BridgeContext) {
  const located = await (core["cli.locate"] as unknown as Locate)({projectRoot}, context);
  if (!located.sdk) return null;
  return await import(pathToFileURL(located.sdk).href) as Record<string, unknown>;
}

function header(buffer: Buffer): {width: number; height: number} | null {
  // PNG
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47 && buffer.toString("ascii", 12, 16) === "IHDR")
    return {width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20)};
  // GIF
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF")
    return {width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8)};
  // BMP
  if (buffer.length >= 26 && buffer.toString("ascii", 0, 2) === "BM")
    return {width: Math.abs(buffer.readInt32LE(18)), height: Math.abs(buffer.readInt32LE(22))};
  // WebP
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") return {width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3)};
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return {width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1};
    }
    if (chunk === "VP8 ") return {width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff};
  }
  // JPEG: walk the markers to the first SOFn.
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return {width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5)};
      offset += 2 + length;
    }
  }
  return null;
}

async function imageSize(file: string): Promise<{width: number; height: number} | null> {
  const handle = await open(file, "r");
  try {
    const {size} = await handle.stat();
    // JPEG metadata can push the frame header far in; other formats need a few bytes.
    const length = file.toLowerCase().match(/\.jpe?g$/u) ? Math.min(size, 4 * 1024 * 1024) : Math.min(size, 64);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, 0);
    return header(buffer);
  } finally {
    await handle.close();
  }
}

export const methods = {
  /** serializeLayeredPortrait from the project's SDK; null when no SDK is found. */
  "cast.serializePortrait": async (params: {projectRoot?: string; input: unknown}, context: BridgeContext): Promise<PortraitResult | null> => {
    const sdk = await loadSdk(params.projectRoot, context);
    const serialize = sdk?.serializeLayeredPortrait;
    if (typeof serialize !== "function") return null;
    return (serialize as (input: unknown) => PortraitResult)(params.input);
  },
  /** Pixel sizes of image files, read from their headers. */
  "cast.imageSizes": async (params: {paths: string[]}) => {
    const result: Record<string, {width: number; height: number} | null> = {};
    await Promise.all(params.paths.map(async (file) => {
      if (typeof file !== "string" || !path.isAbsolute(file)) return;
      result[file] = await imageSize(file).catch(() => null);
    }));
    return result;
  },
};
