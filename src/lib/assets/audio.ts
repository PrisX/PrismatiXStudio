import {create} from "zustand";
import {bridgeEndpointVersion, fileUrl} from "@/lib/host/bridge";

// One preview player for the whole workspace (starting another file stops
// the last), and waveform peaks decoded with WebAudio only for files the
// author selects. Peaks are kept for recently seen files so tiles can show
// them afterwards.

interface PlayerState {
  path: string | null;
  playing: boolean;
  time: number;
  duration: number;
  loop: boolean;
  play(path: string, version?: number): void;
  toggle(path: string, version?: number): void;
  seek(seconds: number): void;
  setLoop(loop: boolean): void;
  stop(): void;
}

let element: HTMLAudioElement | null = null;
/** The bridge endpoint version the player's file URL was made with. */
let loadedAt = -1;

function audio(): HTMLAudioElement {
  if (element) return element;
  element = new Audio();
  element.preload = "auto";
  element.addEventListener("timeupdate", () => usePreviewPlayer.setState({time: element!.currentTime}));
  element.addEventListener("durationchange", () => usePreviewPlayer.setState({duration: Number.isFinite(element!.duration) ? element!.duration : 0}));
  element.addEventListener("play", () => usePreviewPlayer.setState({playing: true}));
  element.addEventListener("pause", () => usePreviewPlayer.setState({playing: false}));
  element.addEventListener("ended", () => usePreviewPlayer.setState({playing: false, time: 0}));
  return element;
}

export const usePreviewPlayer = create<PlayerState>((set, get) => ({
  path: null,
  playing: false,
  time: 0,
  duration: 0,
  loop: false,
  play(path, version) {
    const player = audio();
    // The same file again keeps its place, unless its URL now points at a bridge address that is gone.
    if (get().path !== path || loadedAt !== bridgeEndpointVersion()) {
      loadedAt = bridgeEndpointVersion();
      player.src = fileUrl(path, version);
      player.loop = get().loop;
      set({path, time: 0, duration: 0});
    }
    void player.play().catch(() => set({playing: false}));
  },
  toggle(path, version) {
    if (get().path === path && get().playing) audio().pause();
    else get().play(path, version);
  },
  seek(seconds) {
    const player = audio();
    if (Number.isFinite(seconds)) player.currentTime = Math.max(0, seconds);
    set({time: player.currentTime});
  },
  setLoop(loop) {
    audio().loop = loop;
    set({loop});
  },
  stop() {
    if (!element) return;
    element.pause();
    element.removeAttribute("src");
    element.load();
    set({path: null, playing: false, time: 0, duration: 0});
  },
}));

const peaksCache = new Map<string, Float32Array>();
const inflight = new Map<string, Promise<Float32Array | null>>();
let context: AudioContext | null = null;

export function cachedPeaks(path: string, mtime: number): Float32Array | undefined {
  return peaksCache.get(`${path}@${mtime}`);
}

/** Decodes the file and reduces it to `buckets` peak values (0..1). */
export function loadPeaks(path: string, mtime: number, buckets = 600): Promise<Float32Array | null> {
  const key = `${path}@${mtime}`;
  const cached = peaksCache.get(key);
  if (cached) return Promise.resolve(cached);
  const running = inflight.get(key);
  if (running) return running;
  const task = (async () => {
    try {
      const response = await fetch(fileUrl(path, mtime));
      if (!response.ok) return null;
      const data = await response.arrayBuffer();
      context ??= new AudioContext();
      const buffer = await context.decodeAudioData(data);
      const peaks = new Float32Array(buckets);
      const channels = Array.from({length: buffer.numberOfChannels}, (_, index) => buffer.getChannelData(index));
      const size = Math.max(1, Math.floor(buffer.length / buckets));
      let max = 0;
      for (let bucket = 0; bucket < buckets; bucket += 1) {
        let peak = 0;
        const start = bucket * size;
        const end = Math.min(buffer.length, start + size);
        // Sample at most ~2000 points per bucket: plenty for a picture.
        const step = Math.max(1, Math.floor((end - start) / 2000));
        for (const channel of channels) {
          for (let index = start; index < end; index += step) {
            const value = Math.abs(channel[index]!);
            if (value > peak) peak = value;
          }
        }
        peaks[bucket] = peak;
        if (peak > max) max = peak;
      }
      if (max > 0) for (let bucket = 0; bucket < buckets; bucket += 1) peaks[bucket] = peaks[bucket]! / max;
      peaksCache.set(key, peaks);
      if (peaksCache.size > 400) peaksCache.delete(peaksCache.keys().next().value!);
      return peaks;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}
