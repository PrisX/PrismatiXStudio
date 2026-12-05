// Random Stories for the block-editor fuzz test (fuzz.test.ts): choices
// nested in option lines, timed choices, [if]/[else], [for], [while], speaker
// blocks, subroutines, labels the options jump to, every prose form the
// language has, untidy indentation, mixed line endings and a BOM. Seeded, so
// a failure names a seed that reproduces it. Lines that carry a number are
// unique in a story, so a check can follow each of them through an edit.

export interface Rng {
  next(): number;
  int(n: number): number;
  pick<T>(list: readonly T[]): T;
  chance(p: number): boolean;
}

/** xorshift32: the same sequence for the same seed, everywhere. */
export function rng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (list) => list[Math.floor(next() * list.length)]!,
    chance: (p) => next() < p,
  };
}

const indents = ["", "", "", "  ", "    ", "\t", "　", "　　", " \t　", "      "];
const trails = ["", "", "", "", " ", "\t", "　"];

export interface GenerateOptions {
  /** A choice left without [endchoice]. */
  unclosed?: boolean;
  /** A line the compiler rejects. */
  error?: boolean;
  canonical?: boolean;
  eol?: "\n" | "\r\n" | "mixed";
  bom?: boolean;
}

interface Context {
  level: number;
  sub?: boolean;
}

export function generate(seed: number, opts: GenerateOptions = {}): string {
  const r = rng(seed);
  let k = 0;
  const id = () => (k += 1);
  const lines: string[] = [];
  const labelsAfter: string[] = [];
  const canonical = opts.canonical ?? r.chance(0.3);
  const ind = (depth: number) => (canonical ? "  ".repeat(depth) : r.pick(indents));
  const tr = () => (r.chance(0.15) ? r.pick(trails) : "");
  const push = (depth: number, text: string) => lines.push(ind(depth) + text + tr());

  const prose = () => {
    const n = id();
    const forms = [
      () => `ナレーション${n}。`,
      () => `Narration line ${n}.`,
      () => `-- dash text ${n}`,
      () => `--- double dash ${n}`,
      () => `-->矢印${n}`,
      () => `--->二重矢印${n}`,
      () => `-3度の朝${n}`,
      () => `――${n}`,
      () => `[b]太字${n}[/b]と普通。`,
      () => `好感度は{好感度}、${n}。`,
      () => `待って[w]まだ${n}。`,
      () => `[ruby=よみ]読${n}[/ruby]む。`,
      () => `値段は{{gold}${n}。`,
      () => `[[括弧${n}]]`,
      () => `${"很長的一行".repeat(40)}${n}`,
      () => `[u]下線${n}[/u][s]消${n}[/s]`,
      () => `[if 好感度 > 2]高い${n}[else]低い${n}[/if]`,
      () => `[link=tips:用語${n}]用語${n}[/link]`,
    ];
    return r.pick(forms)();
  };

  const simple = (depth: number) => {
    const n = id();
    const t = r.int(10);
    if (t < 4 && r.chance(0.25)) {
      // A line continued with "\": its next line is written like a first line ("-- ", "-->" escaped).
      push(depth, `続く${n}\\`);
      push(depth, r.pick([`-- 続きのダッシュ${n}`, `-->続きの矢印${n}`, `--- 続き${n}`, `続き${n}`]));
    } else if (t < 4) push(depth, prose());
    else if (t < 6) push(depth, r.chance(0.5) ? `@湊 台詞${n}。` : `@湊「台詞${n}」`);
    else if (t === 6) push(depth, `; コメント${n}`);
    else if (t === 7) lines.push(r.chance(0.5) ? "" : r.pick(["  ", "　", "\t"]));
    else if (t === 8) push(depth, r.chance(0.5) ? `[set 好感度 = 好感度 + ${n}]` : `[add 好感度 ${n}]`);
    else {
      // A speaker block, sometimes with lines of theirs after a command.
      push(depth, "@guide");
      push(depth, `ガイド${n}の一行目。`);
      if (r.chance(0.5)) push(depth, `ガイド${n}の二行目。`);
      if (r.chance(0.4)) {
        push(depth, `[wait ${n}ms]`);
        push(depth, `ガイド${n}の続き。`);
      }
      lines.push("");
    }
  };

  const section = (depth: number, ctx: Context, budget: number) => {
    const count = 1 + r.int(budget);
    for (let i = 0; i < count; i += 1) {
      const t = r.int(12);
      if (t < 7 || ctx.level > 3) simple(depth);
      else if (t < 9) choice(depth, ctx);
      else if (t === 9) {
        push(depth, `[if 好感度 > ${id()}]`);
        section(depth, {...ctx, level: ctx.level + 1}, 2);
        if (r.chance(0.4)) {
          push(depth, "[else]");
          section(depth, {...ctx, level: ctx.level + 1}, 2);
        }
        push(depth, "[endif]");
      } else if (t === 10) {
        const v = `もの${id()}`;
        push(depth, `[for ${v} in 所持品]`);
        push(depth, `{${v}}を持っている。`);
        section(depth, {...ctx, level: ctx.level + 1}, 1);
        push(depth, "[endfor]");
      } else {
        push(depth, "[while 回数 < 3]");
        push(depth, "[add 回数 1]");
        section(depth, {...ctx, level: ctx.level + 1}, 1);
        push(depth, "[endwhile]");
      }
    }
  };

  const choice = (depth: number, ctx: Context) => {
    const options = 1 + r.int(3);
    const timed = r.chance(0.2);
    push(depth, timed ? `[choice duration=5s default=${1 + r.int(options)}]` : "[choice]");
    if (r.chance(0.15)) push(depth, `; 選択肢の前のコメント${id()}`);
    for (let o = 0; o < options; o += 1) {
      const n = id();
      let line = `- 選択${n}`;
      const t = r.int(8);
      if (t === 0 && !ctx.sub) {
        const label = `行き先${n}`;
        labelsAfter.push(label);
        line += ` -> ${label}`;
      } else if (t === 1) line += ` -> if 好感度 > ${n}`;
      else if (t === 2 && !ctx.sub) {
        const label = `灰色${n}`;
        labelsAfter.push(label);
        line += ` -> ${label} if 好感度 > 3 else disabled "まだ${n}"`;
      } else if (t === 3) line = `- [b]太字の選択${n}[/b]`;
      push(depth, line);
      if (r.chance(0.8)) section(depth + 1, {...ctx, level: ctx.level + 1}, 3);
    }
    if (!(opts.unclosed && depth === 0 && r.chance(0.3))) push(depth, "[endchoice]");
    // Something between this choice and the next one (two choices in a row read as one menu).
    push(depth, `[set 結果 = ${id()}]`);
  };

  lines.push("; @prismatix-ids");
  lines.push("[var 好感度=0]");
  lines.push("[var 回数=0]");
  lines.push("[var 結果=0]");
  lines.push('[var 所持品=["薬草", "古い鍵"]]');
  lines.push("*start");
  section(0, {level: 0}, 8);
  if (r.chance(0.4)) lines.push(`[call 計算 n=${id()} -> 結果]`);
  lines.push("[end]");
  for (const label of labelsAfter) {
    lines.push("");
    lines.push(`*${label}`);
    section(0, {level: 2}, 2);
    lines.push(r.chance(0.5) ? "[jump start]" : "[end]");
  }
  lines.push("");
  lines.push("*計算 n=1");
  lines.push("[local t=0]");
  section(0, {level: 2, sub: true}, 2);
  lines.push("[return n + t]");
  if (opts.unclosed) {
    lines.push("[choice]");
    lines.push("- 最後の選択");
    lines.push("最後の行");
  }
  if (opts.error && r.chance(0.5)) lines.splice(6 + r.int(lines.length - 6), 0, r.pick(["[set 好感度 = ]", "-text", "[choice]", "[endchoice]", "*公園　夜", "@"]));

  const eol = opts.eol ?? r.pick(["\n", "\r\n", "mixed"] as const);
  let text = "";
  lines.forEach((line, i) => {
    const e = eol === "mixed" ? (r.chance(0.5) ? "\r\n" : "\n") : eol;
    text += line + (i < lines.length - 1 || r.chance(0.8) ? e : "");
  });
  if (opts.bom ?? r.chance(0.05)) text = `﻿${text}`;
  return text;
}
