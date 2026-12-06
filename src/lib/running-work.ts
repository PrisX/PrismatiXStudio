import type {PlayStatus} from "@/lib/play/flow";

// What is running that closing the Studio would stop: CLI tasks (build,
// pack, release, a project being created) and the game Play started. The
// window asks once before closing over them (components/shell/SaveGuard.tsx),
// and a task that ends in the background says so (lib/background-notice.ts).

export type WorkKind = "create" | "build" | "pack" | "release" | "verify" | "test" | "task" | "play";

/** The kind of work a CLI task does, from its command (`prismatix <args>`). */
export function taskKind(args: readonly string[]): WorkKind {
  switch (args[0]) {
    case "create": return "create";
    case "build": return "build";
    case "pack": return "pack";
    case "release": return "release";
    case "verify":
    case "verify-package": return "verify";
    case "test": return "test";
    default: return "task";
  }
}

/**
 * Each kind of work running now, once, in a stable order. The game counts
 * while it is being built or is on screen; one whose window was closed is
 * only kept hidden for the next Play ("ready"): closing the Studio ends it
 * without asking, as nothing the author sees would stop.
 */
export function runningWork(tasks: readonly {status: string; args: readonly string[]}[], play: PlayStatus): WorkKind[] {
  const kinds = new Set<WorkKind>();
  for (const task of tasks) if (task.status === "running") kinds.add(taskKind(task.args));
  if (play === "starting" || play === "running") kinds.add("play");
  const order: WorkKind[] = ["release", "pack", "build", "verify", "test", "create", "task", "play"];
  return order.filter((kind) => kinds.has(kind));
}
