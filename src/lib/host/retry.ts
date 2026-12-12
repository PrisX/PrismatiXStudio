// Retrying a bridge call that failed on the way, not on its merits. On a
// slow or busy machine the bridge can miss a request: the dev server's proxy
// answers 502 when it cannot reach it in time, a gateway 503/504, the
// browser's fetch rejects when the connection drops, a CLI command runs
// into its time limit. Those are worth another try a moment later; a refusal
// (untrusted, conflict, ENOENT, a command that failed) is the answer and is
// never repeated. Only calls that are safe to repeat go through here: reads,
// whole-file writes, `ids --sync --write` (it only adds what is missing).

/** A failure in reaching the bridge, or a command cut off by its time limit. */
export function isTransient(error: unknown): boolean {
  if (error instanceof TypeError) return /fetch|network|load failed|connection/iu.test(error.message);
  const code = (error as {code?: unknown} | null)?.code;
  return typeof code === "string" && /^(?:http-(?:0|502|503|504)|timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EPIPE)$/u.test(code);
}

/** An error that marks a command cut off by its time limit (retried as transient). */
export function timeoutError(message: string): Error & {code: "timeout"} {
  return Object.assign(new Error(message), {code: "timeout" as const});
}

export interface RetryOptions {
  /** How long to wait before each further try (ms); its length is how many retries there are. */
  delays?: readonly number[];
  /** Waits `ms` (tests pass their clock's). */
  wait?: (ms: number) => Promise<void>;
  isTransient?: (error: unknown) => boolean;
}

export const defaultRetryDelays: readonly number[] = [800, 2000, 5000];

/** Runs `work`, again after a pause while it fails transiently, up to the given number of retries. */
export async function withRetry<T>(work: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const delays = options.delays ?? defaultRetryDelays;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const transient = options.isTransient ?? isTransient;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= delays.length || !transient(error)) throw error;
      await wait(delays[attempt]!);
    }
  }
}
