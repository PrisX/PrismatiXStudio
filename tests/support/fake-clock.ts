// A manual clock for tests of code that waits (debounced saves, retry
// backoff, change batching). `setTimeout`, `clearTimeout` and `Date.now` are
// replaced while it is installed; time only moves when the test calls
// `advance`, which runs every timer that falls due, in order, letting the
// promises each one sets going settle before the next fires.

interface Timer {
  id: number;
  due: number;
  run: () => void;
  order: number;
}

/** Lets every promise continuation that can run now run (real macrotasks: setImmediate is not replaced; Response bodies need several). */
export async function settle(rounds = 15): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await new Promise<void>((resolve) => setImmediate(resolve));
}

let nextEpoch = 1_700_000_000_000;

export class FakeClock {
  /** Virtual time in milliseconds (what `Date.now()` returns while installed). */
  now: number;
  private timers = new Map<number, Timer>();
  private counter = 0;
  private restore: (() => void) | null = null;

  constructor() {
    // Every clock starts an hour after the last one: module-level state that
    // remembers timestamps (the store's self-write marks) never looks recent.
    this.now = nextEpoch;
    nextEpoch += 3_600_000;
  }

  install(): void {
    if (this.restore) return;
    const real = {setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, now: Date.now};
    globalThis.setTimeout = ((run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => this.schedule(() => run(...args), ms)) as unknown as typeof setTimeout;
    globalThis.clearTimeout = ((id?: unknown) => void this.timers.delete(id as number)) as typeof clearTimeout;
    Date.now = () => this.now;
    this.restore = () => {
      globalThis.setTimeout = real.setTimeout;
      globalThis.clearTimeout = real.clearTimeout;
      Date.now = real.now;
    };
  }

  uninstall(): void {
    this.restore?.();
    this.restore = null;
    this.timers.clear();
  }

  private schedule(run: () => void, ms: number): number {
    const id = (this.counter += 1);
    this.timers.set(id, {id, due: this.now + Math.max(0, Number(ms) || 0), run, order: id});
    return id;
  }

  /** A promise that resolves after `ms` of virtual time. */
  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => void this.schedule(resolve, ms));
  }

  /** How many timers are waiting. */
  get pending(): number {
    return this.timers.size;
  }

  private nextDue(limit: number): Timer | undefined {
    let best: Timer | undefined;
    for (const timer of this.timers.values()) {
      if (timer.due > limit) continue;
      if (!best || timer.due < best.due || (timer.due === best.due && timer.order < best.order)) best = timer;
    }
    return best;
  }

  /** Moves time forward by `ms`, running what falls due on the way. */
  async advance(ms: number): Promise<void> {
    const target = this.now + ms;
    await settle();
    for (let timer = this.nextDue(target); timer; timer = this.nextDue(target)) {
      this.timers.delete(timer.id);
      this.now = Math.max(this.now, timer.due);
      timer.run();
      await settle();
    }
    this.now = target;
    await settle();
  }
}
