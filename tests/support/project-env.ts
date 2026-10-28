// The browser the project store and the edit history expect, for `node --test`:
// a `window`, `localStorage`, an `EventSource`, a bridge behind `fetch`, a
// clock that only moves when told to, and a SHA-256 that settles in
// microtasks (the real one finishes on a worker thread, which a manual clock
// cannot wait for). Import this module before any module of src/ that reads
// them at load time (history.ts looks for `window`).
//
// `installEnv()` per test: it replaces the globals, `restore()` puts them back.

import {createHash} from "node:crypto";
import {FakeBridge, FakeEventSource} from "./fake-bridge.ts";
import {FakeClock, settle} from "./fake-clock.ts";

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  clear() {
    this.items.clear();
  }
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
}

const globals = globalThis as unknown as Record<string, unknown>;

// Present for the whole run: history.ts listens on `window` when it loads.
export const windowTarget = (globals.window ??= new EventTarget()) as EventTarget;
export const storage = (globals.localStorage ??= new MemoryStorage()) as MemoryStorage;
globals.EventSource ??= FakeEventSource;

export interface ProjectEnv {
  bridge: FakeBridge;
  clock: FakeClock;
  storage: MemoryStorage;
  /** Lets pending promises run without moving time. */
  settle(): Promise<void>;
  restore(): void;
}

export function installEnv(): ProjectEnv {
  const clock = new FakeClock();
  clock.install();
  const bridge = new FakeBridge(clock);
  const realFetch = globalThis.fetch;
  const subtle = globalThis.crypto.subtle as unknown as {digest: (algorithm: string, data: BufferSource) => Promise<ArrayBuffer>};
  const realDigest = Object.getOwnPropertyDescriptor(subtle, "digest");
  globalThis.fetch = bridge.fetch as unknown as typeof fetch;
  subtle.digest = async (algorithm, data) => {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const hash = createHash(algorithm.replace("-", "").toLowerCase()).update(bytes).digest();
    return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength) as ArrayBuffer;
  };
  storage.clear();
  return {
    bridge,
    clock,
    storage,
    settle,
    restore() {
      globalThis.fetch = realFetch;
      if (realDigest) Object.defineProperty(subtle, "digest", realDigest);
      else delete (subtle as {digest?: unknown}).digest;
      clock.uninstall();
    },
  };
}
