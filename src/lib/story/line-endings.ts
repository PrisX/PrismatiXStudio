// A file keeps its own line endings and byte order mark whatever edits it.
// The text editor (CodeMirror) always joins lines with "\n"; restoreEndings
// puts the file's own endings back on what the author did not change, so
// opening a file in text mode, or leaving it, never rewrites it, and a line
// the author did change takes the ending the file mostly uses.
// No React: node tests run it.

export type LineEnding = "\n" | "\r\n";

/** The lines of `text` and the ending after each ("" after the last when it has none). */
export function splitLines(text: string): {lines: string[]; ends: string[]} {
  const lines: string[] = [];
  const ends: string[] = [];
  const pattern = /\r\n|\n|\r/gu;
  let start = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    lines.push(text.slice(start, match.index));
    ends.push(match[0]);
    start = match.index + match[0].length;
  }
  lines.push(text.slice(start));
  ends.push("");
  return {lines, ends};
}

/** The ending most lines of `text` use ("\n" when it has none, or as many of each). */
export function prevailingEnding(text: string): LineEnding {
  const crlf = text.match(/\r\n/gu)?.length ?? 0;
  const lf = (text.match(/\n/gu)?.length ?? 0) - crlf;
  return crlf > lf ? "\r\n" : "\n";
}

/** The ending most of `texts` use (a project's scenes), for a new file among them. */
export function prevailingEndingOf(texts: Iterable<string>): LineEnding {
  let crlf = 0;
  let lf = 0;
  for (const text of texts) {
    const pairs = text.match(/\r\n/gu)?.length ?? 0;
    crlf += pairs;
    lf += (text.match(/\n/gu)?.length ?? 0) - pairs;
  }
  return crlf > lf ? "\r\n" : "\n";
}

/** `text` written with `ending` between its lines (whatever it used). */
export function withEnding(text: string, ending: LineEnding): string {
  return text.replace(/\r\n|\n|\r/gu, ending);
}

/**
 * `edited` (lines joined with "\n", as a text editor holds them) written with
 * `original`'s endings: lines the edit left alone at the start and the end
 * keep their own ending, the lines in between take the file's prevailing one.
 * When nothing changed but the endings, this is `original` itself.
 */
export function restoreEndings(original: string, edited: string): string {
  const before = splitLines(original);
  const after = edited.split("\n");
  if (before.lines.length === after.length && before.lines.every((line, at) => line === after[at])) return original;
  const ending = prevailingEnding(original);
  let head = 0;
  while (head < after.length && head < before.lines.length && after[head] === before.lines[head]) head += 1;
  let tail = 0;
  while (
    tail < after.length - head && tail < before.lines.length - head &&
    after[after.length - 1 - tail] === before.lines[before.lines.length - 1 - tail]
  ) tail += 1;
  let text = "";
  after.forEach((line, at) => {
    text += line;
    if (at === after.length - 1) return;
    if (at < head) text += before.ends[at] || ending;
    else if (at >= after.length - tail) text += before.ends[before.lines.length - (after.length - at)] || ending;
    else text += ending;
  });
  return text;
}
