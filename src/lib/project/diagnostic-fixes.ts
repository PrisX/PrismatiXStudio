// One-click fixes a problem's own text makes possible: a "did you mean"
// replaces the wrong name on its line; a missing image or sound opens the
// picker for that kind. No React: node tests run it.

import type {DiagnosticRecord} from "./diagnostic-wording";

export interface Replacement {
  /** The name written in the line. */
  from: string;
  /** What the engine suggests instead. */
  to: string;
}

/** Message shapes whose first group is the wrong name, per code. */
const wrongName: Record<string, RegExp> = {
  PXSTORY1117: /^Unknown choice target: (.+)$/u,
  PXSTORY1118: /^Unknown jump target: (.+)$/u,
  PXSTORY1119: /^Unknown call target: (.+)$/u,
  PXSTORY1102: /^Unknown character alias: (.+)$/u,
  PXSTORY1113: /^Unknown character alias: (.+)$/u,
  PXSTORY1130: /^Unknown character alias: (.+)$/u,
  PXSTORY1114: /^Unknown expression (\S+) for .+$/u,
  PXSTORY1122: /^Unknown game variable: (.+)$/u,
  PXSTORY1133: /^Invalid (?:condition expression|choice condition): Unknown game variable '([^']+)'$/u,
  PXSTORY1160: /^No \S+ asset named (.+) under .+$/u,
  PXSTORY1199: /^Unknown Story command: (.+)$/u,
  PXSTORY1304: /^Unknown Story scene: (.+)$/u,
  PXSTORY1305: /^Story scene \S+ does not define label (.+)$/u,
};

const suggestion = [
  /^Did you mean scene=(.+)\?$/u,
  /^Did you mean \[(.+)\]\?$/u,
  /^Did you mean (.+?)\?(?: The labels of .+)?$/u,
];

/** The replacement a problem suggests ("did you mean …"), or null. */
export function suggestedReplacement(record: DiagnosticRecord): Replacement | null {
  const pattern = record.code ? wrongName[record.code] : undefined;
  const message = typeof record.message === "string" ? record.message.trim() : "";
  const hint = typeof record.hint === "string" ? record.hint.trim() : "";
  if (!pattern || !message || !hint) return null;
  const match = pattern.exec(message);
  if (!match) return null;
  for (const shape of suggestion) {
    const found = shape.exec(hint);
    if (!found) continue;
    const from = match[1]!.trim();
    const to = found[1]!.trim();
    if (!from || !to || from === to || /\s/u.test(to)) return null;
    return {from, to};
  }
  return null;
}

/**
 * The line with the first whole occurrence of `from` replaced by `to`, or null
 * when the line does not hold it (a name is whole when no identifier character
 * touches it on either side).
 */
export function replaceInLine(line: string, replacement: Replacement): string | null {
  const word = /[\p{L}\p{N}_.-]/u;
  let at = line.indexOf(replacement.from);
  while (at >= 0) {
    const before = at > 0 ? line[at - 1]! : "";
    const after = line[at + replacement.from.length] ?? "";
    if (!word.test(before) && !word.test(after)) return line.slice(0, at) + replacement.to + line.slice(at + replacement.from.length);
    at = line.indexOf(replacement.from, at + 1);
  }
  return null;
}

/** A missing file of a kind the Studio has a picker for: the asset category to pick from, or null. */
export function missingAssetCategory(record: DiagnosticRecord): string | null {
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (record.code === "PXSTORY1160") return /^No (\S+) asset named /u.exec(message)?.[1] ?? null;
  return null;
}
