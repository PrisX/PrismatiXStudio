// A line diff for comparing two versions of a document (the conflict
// dialog): the common start and end are trimmed, the middle is matched by
// longest common subsequence while that stays small, and shown as one
// replaced block when it does not.

export interface DiffLine {
  kind: "same" | "removed" | "added";
  text: string;
  /** 1-based line in the old text (same/removed) or the new text (added). */
  line: number;
}

/** Cells of the LCS table beyond which the middle is shown as one replaced block. */
const maxCells = 4_000_000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/u);
  const b = after.split(/\r?\n/u);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const result: DiffLine[] = [];
  for (let index = 0; index < start; index += 1) result.push({kind: "same", text: a[index]!, line: index + 1});

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > maxCells) {
    midA.forEach((text, index) => result.push({kind: "removed", text, line: start + index + 1}));
    midB.forEach((text, index) => result.push({kind: "added", text, line: start + index + 1}));
  } else {
    // lengths[i][j]: LCS of midA[i..] and midB[j..].
    const width = midB.length + 1;
    const lengths = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        lengths[i * width + j] = midA[i] === midB[j]
          ? lengths[(i + 1) * width + j + 1]! + 1
          : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
        result.push({kind: "same", text: midA[i]!, line: start + i + 1});
        i += 1;
        j += 1;
      } else if (i < midA.length && (j >= midB.length || lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!)) {
        result.push({kind: "removed", text: midA[i]!, line: start + i + 1});
        i += 1;
      } else {
        result.push({kind: "added", text: midB[j]!, line: start + j + 1});
        j += 1;
      }
    }
  }

  for (let index = endA; index < a.length; index += 1) result.push({kind: "same", text: a[index]!, line: index + 1});
  return result;
}

/** How many lines each side changed. */
export function diffStats(lines: readonly DiffLine[]): {added: number; removed: number} {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "added") added += 1;
    else if (line.kind === "removed") removed += 1;
  }
  return {added, removed};
}
