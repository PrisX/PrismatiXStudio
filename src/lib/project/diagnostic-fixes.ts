// One-click fixes a problem's own text makes possible: a "did you mean"
// replaces the wrong name on its line; a missing image or sound opens the
// picker for that kind. No React: node tests run it.

import type {DiagnosticRecord} from "./diagnostic-wording";
import {storyPositionSuggestion, storyTransitionSuggestion} from "../story/sdk/story-staging.js";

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

/** A whole command line: `[name ...]` (with bracketed tags inside allowed). */
const wholeCommand = /^\[[^[\]]+(?:\[[^\]]*\][^[\]]*)*\]$/u;
const commandName = (text: string) => /^\[\s*([^\s\]]+)/u.exec(text)?.[1]?.normalize("NFKC");
/** Dashes an input method may type for the hyphen of an option. */
const dashes = /^[-－‐‑‒–—―−ー]/u;

/** `[a ...] [a ...]`: the commands of a hint that writes one line per value (PXSTORY1310), or null. */
function commandLines(hint: string): string[] | null {
  const lines: string[] = [];
  let rest = hint;
  while (rest !== "") {
    const match = /^\[(?:[^[\]"]|"(?:[^"\\]|\\.)*")+\]/u.exec(rest);
    if (!match) return null;
    lines.push(match[0]);
    rest = rest.slice(match[0].length).replace(/^ +/u, "");
  }
  return lines.length > 0 ? lines : null;
}

/**
 * The corrected line a problem's hint spells out, when it is one (the
 * engine's hints show the fixed text: `[var gold=0]` for a `[local]` outside
 * a subroutine, `[call shop item="sword"]` for an unquoted argument, `- C`
 * for an option whose `->` names no label, `- 雨` for a line an input method
 * started with `－`, `[set x = 1]` for full-width brackets, `- 行く -> shop`
 * for an arrow look-alike, `[endchoice]` then the comment it had on the next
 * line, `[endfor]` for the other loop's end, `*a_b` for a label with a
 * space). Advice in parentheses after the line is left out. Several lines
 * are joined with "\n" (a list
 * command with two values left over is one line per value). Null when the
 * hint is advice rather than a line, or holds a placeholder (`<condition>`).
 * `line` is the problem's line as written now.
 */
export function hintLine(record: DiagnosticRecord, line: string): string | null {
  let hint = typeof record.hint === "string" ? record.hint.trim() : "";
  // A command line with more after it (`[endchoice] ; done`): the command, then the rest on the next line.
  const split = record.code === "PXSTORY1012" ? /^A command line holds only the command; put the rest on the next line:\n(\[[^\n]*\])\n([^\n]+)$/u.exec(hint) : null;
  if (split) {
    const indent = /^[ \t　]*/u.exec(line)![0];
    return `${indent}${split[1]}\n${indent}${split[2]}`;
  }
  if (!hint || hint.includes("\n")) return null;
  // An unknown performance (rc.5): the hint is the nearest one's [perform name]. Only the name changes;
  // whom it plays on and its other values stay as written.
  if (record.code === "PXSTORY1451") {
    const nearest = /^\[perform ([^\s\]="]+)\]$/u.exec(hint)?.[1];
    if (!nearest) return null;
    const fixedLine = line.replace(/^([ \t\u3000]*[[\uFF3B]perform\s+(?:name=)?)("[^"]*"|[^\s\]\uFF3D"]+)/u, (_all, head: string) => `${head}${nearest}`);
    return fixedLine === line ? null : fixedLine;
  }
  // Staging hints keep the line's other arguments (engine dab90aef). A wipe without its picture names a
  // made-up one (the row's rule picker asks instead), and so does a hint that sets a value the author did
  // not write (`softness=0.2`): only a hint that names the style an argument goes with is a fix.
  if (record.code === "PXSTORY1287") return null;
  if (record.code === "PXSTORY1286" && !/^(?:rule|color|hold)= goes with /u.test(typeof record.message === "string" ? record.message : "")) return null;
  // An author-defined command's call written in full, every value by name (PXSTORY1195, 1198).
  // A missing value's hint holds a made-up example (`who=yuki`): the row's picker asks for it instead (missingMacroValue).
  if (record.code === "PXSTORY1195" && missingMacroValue(record) !== null) return null;
  if (record.code === "PXSTORY1195" || record.code === "PXSTORY1198") hint = hint.replace(/^Write the call as (\[.+\])$/u, "$1");
  const indent = /^[ \t　]*/u.exec(line)![0];
  const written = line.trim();
  let fixed: string[] | null = null;
  // [endchoice] with a comment after it (bfd31802): the line alone, the comment on the next line.
  const comment = record.code === "PXSTORY1241" ? /^(\[endchoice\]) {2,}\(put the comment on a line of its own: (;.*)\)$/u.exec(hint) : null;
  // A loop closed with the other loop's end: "Close it with [endfor]".
  const loopEnd = record.code === "PXSTORY1290" ? /^Close it with (\[end(?:while|for)\])$/u.exec(hint) : null;
  // The line as meant, then advice in parentheses (quote the text if the arrow is part of it; what else to write).
  hint = hint.replace(/ {2,}\((?:[^()]|\([^()]*\))+\)$/u, "");
  // An argument this language spells another way (`[bgm op then theme]: the first track plays once, ...`): the line, without why.
  if (record.code === "PXSTORY1017") hint = hint.replace(/^(\[[^\]]*\]): .+$/u, "$1");
  // An option missing its label: the hint offers both ways; the one that needs no label is the fix.
  const option = /^- .+? -> label, or (- .+?) \(without ->\)/u.exec(hint);
  if (comment && /^\[endchoice\]/u.test(written)) fixed = [comment[1]!, comment[2]!];
  else if (loopEnd && /^\[end(?:while|for)\]$/u.test(written)) fixed = [loopEnd[1]!];
  else if (option) fixed = [option[1]!];
  // An option line as it should be written, for an option line (or one an input method started with another dash).
  else if (/^- \S/u.test(hint) && !hint.includes("<condition>") && dashes.test(written) &&
    (record.code === "PXSTORY1240" || record.code === "PXSTORY1294")) fixed = [hint];
  // A whole command line, written the way it should be.
  else if (wholeCommand.test(hint) && (written.startsWith("[") || written.startsWith("［"))) {
    const shown = written.replace(/［/gu, "[").replace(/］/gu, "]");
    // Only for the same kind of line, or a [local] that becomes a [var].
    if (commandName(hint) === commandName(shown) || (commandName(shown) === "local" && commandName(hint) === "var") ||
      // A line holding only [w]: [wait] waits for a click (PXSTORY1179).
      (record.code === "PXSTORY1179" && commandName(shown) === "w" && hint === "[wait]")) fixed = [hint];
  } else if (/^\*\S+$/u.test(hint) && written.startsWith("*") && record.code === "PXSTORY1010") {
    // A label as it should be named (a space joined with _).
    fixed = [hint];
  } else if (written.startsWith("[")) {
    // One line per value: `[list.add L "a"] [list.add L "b"]`.
    const lines = commandLines(hint);
    if (lines && lines.length > 1 && lines.every((item) => commandName(item) === commandName(written))) fixed = lines;
  }
  if (fixed === null || (fixed.length === 1 && fixed[0] === written)) return null;
  return fixed.map((item) => indent + item).join("\n");
}

/** The parameter a custom command's call leaves out (PXSTORY1195 "greet needs who"), or null. */
export function missingMacroValue(record: DiagnosticRecord): string | null {
  const message = typeof record.message === "string" ? record.message.trim() : "";
  return record.code === "PXSTORY1195" ? /^\S+ needs (\S+?)(?:;.*)?$/u.exec(message)?.[1] ?? null : null;
}

/**
 * A position or transition the engine reads as another word (PXSTORY1128,
 * 1131, 1285): the word it means, for the fix's label. The fix itself is the
 * engine's corrected line (hintLine), which keeps the rest of the line.
 */
export interface StagingFix {
  from: string;
  to: string;
  /** The parameter it is: the position, or the transition's style. */
  argument: "position" | "transition";
}

export function stagingFix(record: DiagnosticRecord): StagingFix | null {
  const message = typeof record.message === "string" ? record.message.trim() : "";
  const hint = typeof record.hint === "string" ? record.hint.trim() : "";
  if (!/^\[[^\]]*\]$/u.test(hint)) return null;
  if (record.code === "PXSTORY1128" || record.code === "PXSTORY1131") {
    const from = /^Unknown character position: (\S+)$/u.exec(message)?.[1];
    const to = from === undefined ? undefined : storyPositionSuggestion(from);
    return from && to && from !== to ? {from, to, argument: "position"} : null;
  }
  if (record.code === "PXSTORY1285") {
    const from = /^Unknown transition (\S+)$/u.exec(message)?.[1];
    const to = from === undefined ? undefined : storyTransitionSuggestion(from);
    return from && to && to !== from ? {from, to, argument: "transition"} : null;
  }
  return null;
}
