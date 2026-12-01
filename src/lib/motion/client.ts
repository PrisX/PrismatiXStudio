import {useEffect, useState} from "react";
import {call, fileUrl, onBridgeEndpoint} from "@/lib/host/bridge";

// Typed wrappers for bridge/methods-motion.ts, and image metadata the
// editors need (natural sizes for atlas frames and "use image size").

export interface SdkDiagnostic {
  severity?: string;
  code?: string;
  message?: string;
  details?: string;
}

export interface SdkValidation {
  available: boolean;
  valid: boolean | null;
  diagnostics: SdkDiagnostic[];
  canonical: string | null;
}

export const motionBridge = {
  validateMotion: (projectRoot: string, document: unknown) =>
    call<SdkValidation>("motion.validate", {projectRoot, document}),
  validateDocument: (projectRoot: string, contract: "motion" | "effect" | "timeline" | "animation", document: unknown, path?: string) =>
    call<SdkValidation>("motion.validateDocument", {projectRoot, contract, document, path}),
};

const sizes = new Map<string, Promise<{width: number; height: number} | null>>();
const decoded = new Map<string, Promise<HTMLImageElement | null>>();

// Loads made at a bridge address that has since changed may have failed: ask again.
onBridgeEndpoint(() => {
  sizes.clear();
  decoded.clear();
});

/** Natural pixel size of an image file (cached per path and version). */
export function imageSize(path: string, version?: number): Promise<{width: number; height: number} | null> {
  const key = `${path}@${version ?? 0}`;
  let pending = sizes.get(key);
  if (!pending) {
    pending = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve({width: image.naturalWidth, height: image.naturalHeight});
      image.onerror = () => resolve(null);
      image.src = fileUrl(path, version);
    });
    sizes.set(key, pending);
  }
  return pending;
}

export function useImageSize(path: string | undefined, version?: number) {
  const [size, setSize] = useState<{width: number; height: number} | null>(null);
  useEffect(() => {
    let alive = true;
    setSize(null);
    if (path) void imageSize(path, version).then((value) => alive && setSize(value));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return size;
}

/** A decoded <img> for drawing onto canvases (same-origin through the bridge). */
export function loadImage(path: string): Promise<HTMLImageElement | null> {
  let pending = decoded.get(path);
  if (!pending) {
    pending = new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = fileUrl(path);
    });
    decoded.set(path, pending);
  }
  return pending;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
