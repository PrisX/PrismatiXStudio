// Changing one Studio setting means reading the settings file and writing it
// back whole: every preference, consent and the recent-project list share it.
// So a change is only written on top of a read that succeeded. A read that
// failed is not "no settings yet", and writing after it would discard them
// all. Changes also run one after another, so two at once do not undo each
// other.

export type Settings = Record<string, unknown>;

export class SettingsUnreadableError extends Error {
  constructor(cause: unknown) {
    super(`The Studio settings could not be read, so nothing was changed: ${cause instanceof Error ? cause.message : String(cause)}`, {cause});
    this.name = "SettingsUnreadableError";
  }
}

/**
 * Whether `error` (or what caused it) is the bridge saying the settings file
 * exists but cannot be read or parsed (code `settings-unreadable`), as opposed
 * to the bridge being unreachable.
 */
export function isSettingsFileUnreadable(error: unknown): boolean {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    if ((at as Error & {code?: unknown}).code === "settings-unreadable") return true;
  }
  return false;
}

export function createSettingsUpdater(read: () => Promise<unknown>, write: (settings: Settings) => Promise<unknown>) {
  let queue: Promise<unknown> = Promise.resolve();
  /** Applies `change` to the settings as they are now and writes the result; rejects (writing nothing) when they cannot be read. */
  return function updateSettings(change: (current: Settings) => Settings): Promise<Settings> {
    const run = queue.then(async () => {
      let current: unknown;
      try {
        current = await read();
      } catch (error) {
        throw new SettingsUnreadableError(error);
      }
      if (current === null || typeof current !== "object" || Array.isArray(current)) throw new SettingsUnreadableError("not an object");
      const next = change(current as Settings);
      await write(next);
      return next;
    });
    queue = run.catch(() => undefined);
    return run;
  };
}
