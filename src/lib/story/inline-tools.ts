import {canWaitAt, closingTags, tokenizeMarkup, type MarkupToken} from "./markup.ts";
import {snap} from "./text-style.ts";
import {formulaValue} from "./value.ts";

// What the line editor's text tools write (no React: node tests run it).
// Every tool writes a whole, closed piece of markup around or at the
// selection, and never across a tag already there, so the "left open on
// this line" problems (PXSTORY1188, PXSTORY1189) cannot come from them. The
// author picks; nothing here is typed as syntax.

// Links ---------------------------------------------------------------------------------------

export type LinkKind = "tips" | "action" | "web" | "name";

/** The Player actions a link may run (docs/ui-reference.md, Player actions), the common ones first. */
export const linkActions = [
  "backlog.open", "mode.auto", "mode.skip", "save.open", "load.open", "settings.open", "save.quick", "load.quick", "hud.hide",
] as const;

export type LinkProblem = "empty" | "space" | "web";

/** The `[link=…]` target for what the author picked, or why it cannot be one. */
export function linkTarget(kind: LinkKind, value: string): {target: string} | {problem: LinkProblem} {
  const typed = value.trim();
  if (typed === "") return {problem: "empty"};
  // A target with a space or a bracket is PXSTORY1187.
  if (/[\s[\]]/u.test(typed)) return {problem: "space"};
  if (kind === "web") return /^https?:\/\/\S+$/u.test(typed) ? {target: typed} : {problem: "web"};
  if (kind === "tips") return {target: `tips:${typed}`};
  if (kind === "action") return {target: `action:${typed}`};
  return {target: typed};
}

/** What a written target means, for the link tool to show it again. */
export function readLinkTarget(target: string): {kind: LinkKind; value: string} {
  if (target.startsWith("tips:")) return {kind: "tips", value: target.slice(5)};
  if (target.startsWith("action:")) return {kind: "action", value: target.slice(7)};
  if (/^https?:\/\//u.test(target)) return {kind: "web", value: target};
  return {kind: "name", value: target};
}

// Wrapping ------------------------------------------------------------------------------------

/** Text an author typed, written so that it shows as typed (`[` and `{` doubled). */
export function literalText(typed: string): string {
  return typed.replace(/\[/gu, "[[").replace(/\{/gu, "{{");
}

/**
 * The selection moved out of tags and shrunk until every paired tag inside
 * it has its partner inside it too: a new pair around it never crosses one.
 */
export function balancedSelection(text: string, start: number, end: number): [number, number] {
  [start, end] = snap(text, start, end);
  const tokens = tokenizeMarkup(text);
  for (let changed = true; changed && start < end;) {
    changed = false;
    const inside = tokens.filter((token) => token.start >= start && token.end <= end);
    const open: Extract<MarkupToken, {type: "tag"}>[] = [];
    let strayClose: MarkupToken | undefined;
    let strayElse: MarkupToken | undefined;
    for (const token of inside) {
      if (token.type !== "tag") continue;
      // An [else] of an [if] that opens before the selection splits it: the selection stays on its own side.
      if (token.name === "else" && !token.close && !open.some((item) => item.name === "if")) {
        strayElse ??= token;
        continue;
      }
      if (!closingTags.has(token.name)) continue;
      if (!token.close) open.push(token);
      else {
        const at = open.map((item) => item.name).lastIndexOf(token.name);
        if (at >= 0) open.splice(at, 1);
        else strayClose ??= token;
      }
    }
    if (strayElse && (!strayClose || strayElse.start < strayClose.start)) {
      end = strayElse.start;
      changed = true;
    } else if (strayClose) {
      start = strayClose.end;
      changed = true;
    } else if (open.length > 0) {
      end = open[0]!.start;
      changed = true;
    }
  }
  return [start, Math.max(start, end)];
}

function wrapSelection(text: string, start: number, end: number, open: string, close: string): {text: string; start: number; end: number} {
  [start, end] = balancedSelection(text, start, end);
  return {
    text: text.slice(0, start) + open + text.slice(start, end) + close + text.slice(end),
    start: start + open.length,
    end: end + open.length,
  };
}

/** The selected text made a link. */
export function wrapLink(text: string, start: number, end: number, target: string): {text: string; start: number; end: number} {
  return wrapSelection(text, start, end, `[link=${target}]`, "[/link]");
}

/**
 * Whether a condition can go inside a line's `[if …]`: a `[` or `]` in it
 * (text in quotes too) would end the tag early, so the tool says so instead.
 */
export function conditionFits(condition: string): boolean {
  return condition.trim() !== "" && !/[[\]]/u.test(condition);
}

/** The selected text shown only while `condition` holds, and `otherwise` (typed text) when it does not; null when the condition cannot go in a line (conditionFits). */
export function wrapCondition(text: string, start: number, end: number, condition: string, otherwise = ""): {text: string; start: number; end: number} | null {
  if (!conditionFits(condition)) return null;
  const rest = otherwise.trim() === "" ? "" : `[else]${literalText(otherwise)}`;
  return wrapSelection(text, start, end, `[if ${condition.trim()}]`, `${rest}[/if]`);
}

// Conditions ----------------------------------------------------------------------------------

export type ConditionOp = "==" | "!=" | ">" | ">=" | "<" | "<=" | "true" | "false" | "has" | "lacks";

/** The operators that fit a variable of this type. */
export function conditionOps(type: string | undefined): ConditionOp[] {
  if (type === "boolean") return ["true", "false"];
  if (type === "integer" || type === "number") return [">=", ">", "==", "!=", "<", "<="];
  if (type === "list" || type === "table") return ["has", "lacks"];
  return ["==", "!="];
}

/** A condition from a variable, an operator and a value (text is quoted for the author). */
export function conditionText(variable: string, op: ConditionOp, value: string, variables: ReadonlySet<string>): string {
  if (op === "true") return variable;
  if (op === "false") return `!${variable}`;
  const written = formulaValue(value, variables);
  if (op === "has") return `has(${variable}, ${written})`;
  if (op === "lacks") return `!has(${variable}, ${written})`;
  return `${variable} ${op} ${written}`;
}

// Values in text ------------------------------------------------------------------------------

export type CalcOp = "+" | "-" | "*" | "/";

/** `{…}` for a variable, `count(list)`, or one calculation on two values. Never `.count`. */
export function valueMark(choice: {kind: "variable"; name: string} | {kind: "count"; name: string} | {kind: "calc"; left: string; op: CalcOp; right: string}, variables: ReadonlySet<string>): string {
  if (choice.kind === "variable") return `{${choice.name}}`;
  if (choice.kind === "count") return `{count(${choice.name})}`;
  const side = (value: string) => {
    const written = formulaValue(value, variables);
    // A calculation inside a calculation keeps its own order.
    return /[+\-*/]/u.test(written.replace(/^-/u, "")) && !written.startsWith("\"") ? `(${written})` : written;
  };
  return `{${side(choice.left)} ${choice.op} ${side(choice.right)}}`;
}

/** Inserts `mark` at `caret`, moved out of any tag the caret is inside. */
export function insertMark(text: string, caret: number, mark: string): {text: string; caret: number} {
  const [at] = snap(text, caret, caret);
  return {text: text.slice(0, at) + mark + text.slice(at), caret: at + mark.length};
}

/** `[w]` at the caret, or null where a click wait cannot go (the line's start, inside a tag). */
export function insertClickWait(text: string, caret: number): {text: string; caret: number} | null {
  if (!canWaitAt(text, caret)) return null;
  return {text: text.slice(0, caret) + "[w]" + text.slice(caret), caret: caret + 3};
}
