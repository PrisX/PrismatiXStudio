import {isPlainObject} from "./manifest";

// The Player settings prismatix.json `settings` can hold, as documented in
// docs/ui-reference.md and checked by Contracts/project.schema.json.

export const optionBinds = [
  "textSpeed", "autoWait", "skipUnread", "messageWindowOpacity", "dimReadText", "uiEffects", "font",
  "keepSkipAfterChoice", "keepAutoAfterChoice", "cursorHideDelay", "dialogCursorWarp", "dockPinned", "messageFace",
] as const;
export type OptionBind = typeof optionBinds[number];

export interface PlayerOption {
  default?: number;
  min?: number;
  max?: number;
  choices?: number[];
  binds?: OptionBind;
  scale?: number;
  offset?: number;
}

export const optionNamePattern = /^[A-Za-z0-9_]{1,48}$/u;
export const kindPattern = /^[A-Za-z0-9_]{1,48}$/u;

export const confirmationOperations = [
  "quickSave", "quickLoad", "save", "overwrite", "load", "returnToTitle", "exit", "backlogJump",
  "previousChoice", "nextChoice", "resetSettings", "deleteSave", "copySave", "moveSave",
] as const;
export type ConfirmationOperation = typeof confirmationOperations[number];

export interface Confirmation {
  kind?: string;
  dontAskOption?: string;
}

export const volumeChannels = ["master", "bgm", "se", "voice"] as const;

export const transitionPresets = ["none", "fade", "crossfade", "slide-left", "slide-right"] as const;

export interface VoiceProfiles {
  ids?: string[];
  fallbackByFilePrefix?: Record<string, string>;
}
export const voiceProfilePattern = /^[A-Za-z0-9_-]{1,64}$/u;

export interface Splash {
  scene: string;
  audio?: string;
  audioVariants?: string[];
  audioDelay?: number;
  minimumDuration?: number;
  transitionPreset?: typeof transitionPresets[number];
  transitionDuration?: number;
  skippable?: boolean;
  skipAllowedAfter?: number;
  enterAnimation?: string;
  exitAnimation?: string;
  [key: string]: unknown;
}

// Profile conditions -----------------------------------------------------------

/** A flag name, or all/any/not of conditions. */
export type ProfileCondition = string | {all: ProfileCondition[]} | {any: ProfileCondition[]} | {not: ProfileCondition};

export interface TitleBgmRule {
  when?: ProfileCondition;
  path: string;
}

export interface CasesRule {
  cases: {when: ProfileCondition; value: number}[];
  default?: number;
}

/**
 * Writes a condition as a short expression: `a & b`, `a | b`, `!a`, with
 * parentheses where needed. The Studio edits conditions in this form and
 * stores the JSON the engine reads.
 */
export function formatCondition(condition: ProfileCondition | undefined, parent: "all" | "any" | "not" | null = null): string {
  if (condition === undefined) return "";
  if (typeof condition === "string") return condition;
  if ("not" in condition) return `!${formatCondition(condition.not, "not")}`;
  const [operator, items] = "all" in condition ? ["all" as const, condition.all] : ["any" as const, condition.any];
  const inner = items.map((item) => formatCondition(item, operator)).join(operator === "all" ? " & " : " | ");
  const wrap = items.length > 1 && (parent === "not" || (parent !== null && parent !== operator));
  return wrap ? `(${inner})` : inner;
}

/** Parses `a & (b | !c)`; throws with a short reason when malformed. */
export function parseCondition(source: string): ProfileCondition {
  const tokens = source.match(/\(|\)|&&?|\|\|?|!|[^\s()&|!]+/gu) ?? [];
  let index = 0;
  const peek = () => tokens[index];
  const next = () => tokens[index++];

  const primary = (): ProfileCondition => {
    const token = next();
    if (token === undefined) throw new Error("expected a flag");
    if (token === "!") return {not: primary()};
    if (token === "(") {
      const inner = anyExpression();
      if (next() !== ")") throw new Error("missing )");
      return inner;
    }
    if (token === ")" || token.startsWith("&") || token.startsWith("|")) throw new Error(`unexpected ${token}`);
    if (token.length > 256) throw new Error("flag too long");
    return token;
  };
  const allExpression = (): ProfileCondition => {
    const items = [primary()];
    while (peek() === "&" || peek() === "&&") {
      next();
      items.push(primary());
    }
    return items.length === 1 ? items[0]! : {all: items};
  };
  const anyExpression = (): ProfileCondition => {
    const items = [allExpression()];
    while (peek() === "|" || peek() === "||") {
      next();
      items.push(allExpression());
    }
    return items.length === 1 ? items[0]! : {any: items};
  };

  if (tokens.length === 0) throw new Error("empty");
  const result = anyExpression();
  if (index < tokens.length) throw new Error(`unexpected ${tokens[index]}`);
  return result;
}

export function isCasesRule(value: unknown): value is CasesRule {
  return isPlainObject(value) && Array.isArray(value.cases);
}

/** Flags a condition reads, for hints and cross-checks. */
export function conditionFlags(condition: ProfileCondition | undefined, into = new Set<string>()): Set<string> {
  if (condition === undefined) return into;
  if (typeof condition === "string") into.add(condition);
  else if ("not" in condition) conditionFlags(condition.not, into);
  else for (const item of "all" in condition ? condition.all : condition.any) conditionFlags(item, into);
  return into;
}

export const uiDataKeyPattern = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/u;
