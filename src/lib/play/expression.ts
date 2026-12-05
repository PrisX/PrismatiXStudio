// Story condition expressions (`[if affection > 3]`, `-> label if met`),
// evaluated the way the Authoring SDK parses them (story-expression.ts):
// `|| or`, `&& and`, `== !=`, `< <= > >=`, `+ -`, `* / %`, unary `! not -`,
// literals (numbers, quoted strings, true/false/null) and `$name` or `name`
// variables. An unknown name compared with a string is that string (the
// SDK's legacy literal rule). Anything the storyboard cannot evaluate is
// reported, never guessed silently.

export type StoryValue = string | number | boolean | null;

type Node =
  | {kind: "literal"; value: StoryValue}
  | {kind: "variable"; name: string}
  | {kind: "unary"; op: "not" | "negate"; operand: Node}
  | {kind: "binary"; op: string; left: Node; right: Node}
  | {kind: "call"; name: string; args: Node[]};

interface Token {
  kind: "identifier" | "literal" | "operator" | "left" | "right" | "comma" | "end";
  text: string;
  value?: StoryValue;
}

const precedence: Record<string, number> = {
  "||": 1, or: 1, "&&": 2, and: 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4,
  "+": 5, "-": 5, "*": 6, "/": 6, "%": 6,
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let offset = 0;
  while (offset < source.length) {
    const character = source[offset]!;
    if (/\s/u.test(character)) {
      offset += 1;
      continue;
    }
    if (character === ",") {
      tokens.push({kind: "comma", text: character});
      offset += 1;
      continue;
    }
    if (character === "(" || character === ")") {
      tokens.push({kind: character === "(" ? "left" : "right", text: character});
      offset += 1;
      continue;
    }
    const pair = source.slice(offset, offset + 2);
    if (["&&", "||", "==", "!=", "<=", ">="].includes(pair)) {
      tokens.push({kind: "operator", text: pair});
      offset += 2;
      continue;
    }
    if ("!-+*/%<>".includes(character)) {
      tokens.push({kind: "operator", text: character});
      offset += 1;
      continue;
    }
    if (character === "\"" || character === "'") {
      let value = "";
      offset += 1;
      let closed = false;
      while (offset < source.length) {
        const current = source[offset]!;
        if (current === character) {
          closed = true;
          offset += 1;
          break;
        }
        if (current === "\\" && offset + 1 < source.length) {
          const escaped = source[offset + 1]!;
          value += ({n: "\n", r: "\r", t: "\t"} as Record<string, string>)[escaped] ?? escaped;
          offset += 2;
          continue;
        }
        value += current;
        offset += 1;
      }
      if (!closed) throw new Error("unterminated string");
      tokens.push({kind: "literal", text: value, value});
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u.exec(source.slice(offset))?.[0];
    if (number) {
      tokens.push({kind: "literal", text: number, value: Number(number)});
      offset += number.length;
      continue;
    }
    // Names in any script, read as the SDK reads them (no `-` or `.`: `hp-1` is a subtraction).
    const word = /^\$?[\p{ID_Start}_][\p{ID_Continue}]*/u.exec(source.slice(offset))?.[0];
    if (word) {
      const name = word.startsWith("$") ? word.slice(1) : word;
      if (name === "true" || name === "false") tokens.push({kind: "literal", text: name, value: name === "true"});
      else if (name === "null") tokens.push({kind: "literal", text: name, value: null});
      else if (name === "and" || name === "or" || name === "not") tokens.push({kind: "operator", text: name});
      else tokens.push({kind: "identifier", text: name});
      offset += word.length;
      continue;
    }
    throw new Error(`unexpected "${character}"`);
  }
  tokens.push({kind: "end", text: ""});
  return tokens;
}

export function parseExpression(source: string): Node {
  if (source.trim() === "") throw new Error("empty condition");
  const tokens = tokenize(source);
  let index = 0;
  const current = () => tokens[index]!;
  const unary = (): Node => {
    const token = current();
    if (token.kind === "operator" && (token.text === "!" || token.text === "not" || token.text === "-")) {
      index += 1;
      return {kind: "unary", op: token.text === "-" ? "negate" : "not", operand: unary()};
    }
    if (token.kind === "left") {
      index += 1;
      const inner = binary(1);
      if (current().kind !== "right") throw new Error("missing )");
      index += 1;
      return inner;
    }
    if (token.kind === "literal") {
      index += 1;
      return {kind: "literal", value: token.value ?? null};
    }
    if (token.kind === "identifier") {
      index += 1;
      if (current().kind === "left") {
        index += 1;
        const args: Node[] = [];
        while (current().kind !== "right") {
          args.push(binary(1));
          if (current().kind === "comma") index += 1;
          else if (current().kind !== "right") throw new Error("missing )");
        }
        index += 1;
        return {kind: "call", name: token.text, args};
      }
      return {kind: "variable", name: token.text};
    }
    throw new Error(token.kind === "end" ? "incomplete condition" : `unexpected "${token.text}"`);
  };
  const binary = (minimum: number): Node => {
    let left = unary();
    for (;;) {
      const token = current();
      const level = token.kind === "operator" ? precedence[token.text] : undefined;
      if (level === undefined || level < minimum) break;
      index += 1;
      const right = binary(level + 1);
      left = {kind: "binary", op: token.text === "and" ? "&&" : token.text === "or" ? "||" : token.text, left, right};
    }
    return left;
  };
  const node = binary(1);
  if (current().kind !== "end") throw new Error(`unexpected "${current().text}"`);
  return node;
}

export class UnknownVariable extends Error {
  readonly variable: string;
  constructor(variable: string) {
    super(`unknown variable ${variable}`);
    this.variable = variable;
  }
}

const comparisons = new Set(["==", "!=", "<", "<=", ">", ">="]);

function truthy(value: StoryValue): boolean {
  return value !== null && value !== false && value !== 0 && value !== "";
}

function evaluateNode(node: Node, variables: ReadonlyMap<string, StoryValue>): StoryValue {
  switch (node.kind) {
    case "literal":
      return node.value;
    case "variable":
      if (!variables.has(node.name)) throw new UnknownVariable(node.name);
      return variables.get(node.name)!;
    case "call": {
      // The number functions only: random draws, lists and tables are the Player's to work out.
      const args = node.args.map((arg) => Number(evaluateNode(arg, variables)));
      const one = args[0] ?? Number.NaN;
      switch (node.name) {
        case "min": return args.length > 0 ? Math.min(...args) : Number.NaN;
        case "max": return args.length > 0 ? Math.max(...args) : Number.NaN;
        case "abs": return Math.abs(one);
        case "floor": return Math.floor(one);
        case "ceil": return Math.ceil(one);
        case "round": return Math.sign(one) * Math.round(Math.abs(one));
        default: throw new Error(`function ${node.name}`);
      }
    }
    case "unary": {
      const value = evaluateNode(node.operand, variables);
      return node.op === "not" ? !truthy(value) : -Number(value);
    }
    case "binary": {
      if (node.op === "&&") return truthy(evaluateNode(node.left, variables)) && truthy(evaluateNode(node.right, variables));
      if (node.op === "||") return truthy(evaluateNode(node.left, variables)) || truthy(evaluateNode(node.right, variables));
      // The SDK's legacy rule: `route == aoi` compares with the string "aoi".
      const side = (child: Node, peer: Node): StoryValue => {
        if (comparisons.has(node.op) && child.kind === "variable" && !variables.has(child.name)) {
          const other = peer.kind === "variable" ? variables.get(peer.name) : peer.kind === "literal" ? peer.value : undefined;
          if (typeof other === "string") return child.name;
        }
        return evaluateNode(child, variables);
      };
      const left = side(node.left, node.right);
      const right = side(node.right, node.left);
      switch (node.op) {
        case "==": return left === right;
        case "!=": return left !== right;
        case "<": return (left as number) < (right as number);
        case "<=": return (left as number) <= (right as number);
        case ">": return (left as number) > (right as number);
        case ">=": return (left as number) >= (right as number);
        case "+": return typeof left === "string" || typeof right === "string" ? `${left ?? ""}${right ?? ""}` : Number(left) + Number(right);
        case "-": return Number(left) - Number(right);
        case "*": return Number(left) * Number(right);
        case "/": return Number(right) === 0 ? 0 : Number(left) / Number(right);
        case "%": return Number(right) === 0 ? 0 : Number(left) % Number(right);
        default: throw new Error(`operator ${node.op}`);
      }
    }
  }
}

/** True/false, or the reason the condition cannot be decided here. */
export function evaluateCondition(source: string, variables: ReadonlyMap<string, StoryValue>): {value: boolean} | {error: string} {
  try {
    return {value: truthy(evaluateNode(parseExpression(source), variables))};
  } catch (error) {
    return {error: (error as Error).message};
  }
}

/** A `{…}` value or a calculation, or the reason it cannot be worked out here. */
export function evaluateValue(source: string, variables: ReadonlyMap<string, StoryValue>): {value: StoryValue} | {error: string} {
  try {
    return {value: evaluateNode(parseExpression(source), variables)};
  } catch (error) {
    return {error: (error as Error).message};
  }
}

/** A `[set]`/`[var]` value as the SDK decodes it: numbers, booleans, else text. */
export function decodeStoryValue(raw: string): StoryValue {
  const trimmed = raw.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(trimmed)) return Number(trimmed);
  return raw;
}

export function formatStoryValue(value: StoryValue | undefined): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}
