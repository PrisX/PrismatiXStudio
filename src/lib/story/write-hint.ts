// The line above the Story editor that shows the two keys that write a scene
// ("/ 插入指令", "@ 選說話者", both clickable). Once the author has used each
// list a few times, or closed the line, it folds into two small toolbar
// buttons; Preferences brings the line back. The state lives in the
// onboarding flags of the Studio settings (lib/prefs.ts), so "Reset
// preferences" brings it back too. No React: node tests run it.

import type {LineTrigger} from "./line-triggers.ts";

/** Uses of each list after which the line folds away on its own. */
export const learnedAfter = 3;

/** The onboarding entries: the line's state, and how often each list was opened. */
export const hintFlag = "writeHint";
export const useKeys: Record<LineTrigger, string> = {"/": "writeHint.insert", "@": "writeHint.speaker"};

type Flags = Readonly<Record<string, string>> | undefined;

function count(flags: Flags, trigger: LineTrigger): number {
  const value = Number(flags?.[useKeys[trigger]] ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** "line": the hint line above the editor; "buttons": two small toolbar buttons instead. */
export function writeHintMode(flags: Flags): "line" | "buttons" {
  const flag = flags?.[hintFlag];
  if (flag === "dismissed" || flag === "learned") return "buttons";
  return count(flags, "/") >= learnedAfter && count(flags, "@") >= learnedAfter ? "buttons" : "line";
}

/**
 * The onboarding entries to write after the author opened a list (null:
 * nothing to record, the line has already folded away). Reaching the count
 * for both lists folds it ("learned").
 */
export function afterUse(flags: Flags, trigger: LineTrigger): Record<string, string> | null {
  if (writeHintMode(flags) === "buttons") return null;
  const next = {[useKeys[trigger]]: String(count(flags, trigger) + 1)};
  const uses = {"/": count(flags, "/"), "@": count(flags, "@"), [trigger]: count(flags, trigger) + 1};
  return uses["/"] >= learnedAfter && uses["@"] >= learnedAfter ? {...next, [hintFlag]: "learned"} : next;
}

/** The entries that bring the line back (Preferences): its state and the counts cleared. */
export const showLineAgain: Record<string, undefined> = {[hintFlag]: undefined, [useKeys["/"]]: undefined, [useKeys["@"]]: undefined};
