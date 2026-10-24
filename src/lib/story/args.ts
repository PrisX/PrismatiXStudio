import type {StoryArg} from "./model.ts";

// Command arguments, split exactly as the Authoring SDK splits them: by ASCII
// whitespace outside quotes, `[...]` and `{...}`.

export function tokenize(value: string): {tokens: string[]; error?: string} {
  const tokens: string[] = [];
  let index = 0;
  while (index < value.length) {
    while (index < value.length && /[ \t\r\n]/u.test(value[index]!)) index += 1;
    if (index >= value.length) break;
    const start = index;
    let quote = "";
    let escaped = false;
    let square = 0;
    let object = 0;
    while (index < value.length) {
      const character = value[index]!;
      if (escaped) escaped = false;
      else if (character === "\\" && quote !== "") escaped = true;
      else if (quote !== "") {
        if (character === quote) quote = "";
      } else if (character === "\"" || character === "'") quote = character;
      else if (character === "[") square += 1;
      else if (character === "]") {
        square -= 1;
        if (square < 0) return {tokens, error: "unbalanced"};
      } else if (character === "{") object += 1;
      else if (character === "}") {
        object -= 1;
        if (object < 0) return {tokens, error: "unbalanced"};
      } else if (/[ \t\r\n]/u.test(character) && square === 0 && object === 0) break;
      index += 1;
    }
    if (quote !== "") return {tokens, error: "unterminated"};
    if (square !== 0 || object !== 0) return {tokens, error: "unbalanced"};
    tokens.push(value.slice(start, index));
  }
  return {tokens};
}

export function parseArgs(tokens: readonly string[], named = true): StoryArg[] {
  return tokens.map((token) => {
    const equals = named ? token.indexOf("=") : -1;
    return equals > 0 ? {name: token.slice(0, equals), raw: token.slice(equals + 1)} : {raw: token};
  });
}

/** The value an argument means: quotes removed and escapes resolved. */
export function decodeValue(raw: string): string {
  if (raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\"")) {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'"))
    return raw.slice(1, -1).replace(/\\'/gu, "'").replace(/\\\\/gu, "\\");
  return raw;
}

/** Writes a value so it reads back as one argument. */
export function encodeValue(value: string): string {
  if (value.length === 0) return "\"\"";
  if (/[\s"'\]\[{}]/u.test(value) && !/^[[{].*[\]}]$/u.test(value)) return JSON.stringify(value);
  return value;
}

export function formatArgs(args: readonly StoryArg[]): string {
  return args.map((arg) => (arg.name === undefined ? arg.raw : `${arg.name}=${arg.raw}`)).join(" ");
}

export function findNamed(args: readonly StoryArg[], name: string): StoryArg | undefined {
  return args.find((arg) => arg.name === name);
}

export function positionals(args: readonly StoryArg[]): StoryArg[] {
  return args.filter((arg) => arg.name === undefined);
}
