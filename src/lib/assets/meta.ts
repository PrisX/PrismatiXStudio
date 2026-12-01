import {useEffect} from "react";
import {create} from "zustand";
import {fileUrl, onBridgeEndpoint} from "@/lib/host/bridge";
import {mediaKind} from "./classify";
import {probe, type ProbeResult} from "./host";

// Media facts (image size and transparency, audio length, font family) read
// from file headers by the bridge, on demand: tiles and rows ask for the
// files they show, requests are batched, and results are kept per mtime.

export type MediaMeta = Omit<ProbeResult, "path">;

interface MetaState {
  meta: Map<string, MediaMeta>;
  /** Bumped when results arrive. */
  version: number;
  request(paths: {path: string; mtime: number}[]): void;
}

const queued = new Map<string, number>();
const inFlight = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

async function browserProbe(path: string, mtime: number): Promise<MediaMeta> {
  const kind = mediaKind(path);
  const url = fileUrl(path, mtime);
  if (kind === "image") {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve({size: 0, mtime, width: image.naturalWidth, height: image.naturalHeight});
      image.onerror = () => resolve({size: 0, mtime, error: "decode"});
      image.src = url;
    });
  }
  if (kind === "audio" || kind === "video") {
    return new Promise((resolve) => {
      const media = document.createElement(kind === "audio" ? "audio" : "video");
      media.preload = "metadata";
      media.onloadedmetadata = () => {
        const video = media as HTMLVideoElement;
        resolve({size: 0, mtime, duration: Number.isFinite(media.duration) ? media.duration : undefined,
          width: video.videoWidth || undefined, height: video.videoHeight || undefined});
        media.removeAttribute("src");
      };
      media.onerror = () => resolve({size: 0, mtime, error: "decode"});
      media.src = url;
    });
  }
  return {size: 0, mtime};
}

async function flush() {
  timer = undefined;
  const batch = [...queued.entries()].slice(0, 300);
  for (const [path] of batch) {
    queued.delete(path);
    inFlight.add(path);
  }
  if (batch.length === 0) return;
  let results: MediaMeta[] = [];
  try {
    const probed = await probe(batch.map(([path]) => path));
    if (probed) results = probed.map(({path: _path, ...rest}) => rest);
    else results = await Promise.all(batch.map(([path, mtime]) => browserProbe(path, mtime)));
  } catch {
    results = batch.map(([, mtime]) => ({size: 0, mtime, error: "probe"}));
  }
  const next = new Map(useAssetMeta.getState().meta);
  batch.forEach(([path, mtime], index) => {
    inFlight.delete(path);
    next.set(path, {...(results[index] ?? {size: 0}), mtime});
  });
  useAssetMeta.setState((state) => ({meta: next, version: state.version + 1}));
  if (queued.size > 0) timer = setTimeout(() => void flush(), 16);
}

export const useAssetMeta = create<MetaState>((_set, get) => ({
  meta: new Map(),
  version: 0,
  request(paths) {
    const known = get().meta;
    let added = false;
    for (const {path, mtime} of paths) {
      const kind = mediaKind(path);
      if (kind === "other" || kind === "portrait") continue;
      const existing = known.get(path);
      if ((existing && existing.mtime === mtime) || inFlight.has(path)) continue;
      queued.set(path, mtime);
      added = true;
    }
    if (added && !timer) timer = setTimeout(() => void flush(), 40);
  },
}));

// Files the browser could not read at a bridge address that has since changed are probed again when next shown.
onBridgeEndpoint(() => {
  const {meta} = useAssetMeta.getState();
  const next = new Map([...meta].filter(([, value]) => !value.error));
  if (next.size !== meta.size) useAssetMeta.setState((state) => ({meta: next, version: state.version + 1}));
});

/** Facts for one file, requested on first use. */
export function useMediaMeta(path: string | undefined, mtime: number | undefined): MediaMeta | undefined {
  const value = useAssetMeta((state) => (path ? state.meta.get(path) : undefined));
  useEffect(() => {
    if (path && mtime !== undefined) useAssetMeta.getState().request([{path, mtime}]);
  }, [path, mtime]);
  return value;
}
