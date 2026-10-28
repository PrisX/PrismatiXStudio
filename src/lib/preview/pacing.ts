// How often an animated engine view draws (core.ts `animate`). Every frame
// costs a full engine tick and a canvas upload (tens of milliseconds of CPU
// for a large view), so a view that shows the same picture frame after frame
// (the game waiting for a click) slows down to a few frames a second and
// speeds up again the moment a frame differs or the author does something.
// A change that starts by itself while it is slow shows up at most
// `idleIntervalMs` late, and from then on every frame is drawn.

/** A view stays at full rate this long after its last change or input. */
export const settleMs = 1000;
/** Time between frames while nothing changes. */
export const idleIntervalMs = 250;

export class FramePacer {
  private lastChange = -Infinity;
  private lastWake = -Infinity;

  /** Input, a seek, a new build: draw every frame again for a while. */
  wake(now: number) {
    this.lastWake = now;
  }

  /** After a frame: 0 to draw the next one at once (the next display frame), else the wait in ms. */
  next(changed: boolean, now: number): number {
    if (changed) this.lastChange = now;
    return now - Math.max(this.lastChange, this.lastWake) < settleMs ? 0 : idleIntervalMs;
  }
}

/** True when two RGBA frames are pixel for pixel the same. */
export function sameFrame(previous: Uint8Array | Uint8ClampedArray | null, next: Uint8Array | Uint8ClampedArray): boolean {
  if (!previous || previous.length !== next.length) return false;
  // Four bytes at a time where both are aligned (wasm frames are).
  if (previous.byteOffset % 4 === 0 && next.byteOffset % 4 === 0 && next.length % 4 === 0) {
    const a = new Uint32Array(previous.buffer, previous.byteOffset, previous.length / 4);
    const b = new Uint32Array(next.buffer, next.byteOffset, next.length / 4);
    for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
    return true;
  }
  for (let index = 0; index < next.length; index += 1) if (previous[index] !== next[index]) return false;
  return true;
}
