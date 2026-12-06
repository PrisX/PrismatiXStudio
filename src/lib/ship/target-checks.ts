import {cli} from "@/lib/host/bridge";
import {loadWithCode} from "@/lib/project/trust";

// What Ship → Targets asks the engine when it opens: which desktop runtimes
// are installed (`add platform --check`) and whether the Web Player is
// (`add web-player --check`). Both run the project's engine, so while the
// project is not trusted they are "paused" (lib/project/trust.ts): nothing
// runs, no toast, and the card shows the calm paused line instead.

type Json = Record<string, unknown>;

function asObject(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}

/** One row of `prismatix add platform --check --json`. */
export interface PlatformStatus {
  platform: string;
  label: string;
  host: boolean;
  installed: boolean;
  source?: string;
  directory?: string;
  problem?: string;
  /** The command that installs it. */
  install: string;
}

/** What `prismatix add web-player --check` reports. */
export interface WebPlayerStatus {
  installed: boolean;
  /** The version the project needs: its CLI's (engine 0.1.0-rc.2 on). */
  required?: string;
  version?: string;
  directory?: string;
  /** The command that installs it into this project. */
  install: string;
}

/** The desktop platforms and their runtimes; null when the check failed; "paused" while not trusted. */
export async function checkPlatforms(root: string): Promise<PlatformStatus[] | null | "paused"> {
  try {
    const loaded = await loadWithCode(root, () => cli.exec(["add", "platform", "--check", "--project", root, "--json"], {projectRoot: root, timeoutMs: 60_000}));
    if (loaded.paused) return "paused";
    const record = loaded.value.records.map(asObject).find((item) => Array.isArray(item.platforms));
    return record ? record.platforms as PlatformStatus[] : null;
  } catch {
    return null;
  }
}

/** Whether the project's Web Player is installed; null when the check failed; "paused" while not trusted. */
export async function checkWebPlayer(root: string): Promise<WebPlayerStatus | null | "paused"> {
  try {
    const loaded = await loadWithCode(root, () => cli.exec(["add", "web-player", "--check", "--project", root, "--json"], {projectRoot: root, timeoutMs: 60_000}));
    if (loaded.paused) return "paused";
    const record = loaded.value.records.map(asObject).find((item) => item.webPlayer !== undefined);
    const status = record ? asObject(record.webPlayer) : null;
    return status && typeof status.installed === "boolean" ? status as unknown as WebPlayerStatus : null;
  } catch {
    return null;
  }
}
