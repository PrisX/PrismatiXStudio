// What `prismatix ids --write` did with a project's `[id]` lines (engine
// fdad6bc3): it moves each one into the save ID file beside its Story, or,
// when any line cannot move, writes nothing and reports each such line. The
// one-click fix "移到存檔 ID 檔" (components/studio/IdMovesDialog.tsx) runs
// it and shows these per line, with what the author can do about each.
// No React: node tests run it.

/** One line `ids --write` moved (its `movedIds[].moves`). */
interface MovedLine {
  line?: number;
  id?: string;
  result?: string;
}

/** The JSON `ids --write --json` prints. */
export interface IdsWriteValue {
  movedIds?: {path?: string; moves?: MovedLine[]}[];
  diagnostics?: IdsRecord[];
}

export interface IdsRecord {
  severity?: string;
  code?: string;
  message?: string;
  hint?: unknown;
  path?: unknown;
  span?: {path?: string; start?: {line?: number}};
}

/**
 * Why an `[id]` line did not move:
 * - taken (PXSTORY1422): the line it names already has a save position that
 *   saves made by earlier builds use; keep it (delete the `[id]` line) or use
 *   the name (`--replace-ids`);
 * - nameTaken (PXSTORY1423): another line already has the name;
 * - unplaced (PXSTORY1424): the save ID file is behind the Story and a
 *   problem elsewhere (`blocking`) keeps the line from being found in it.
 */
export type IdIssueKind = "taken" | "nameTaken" | "unplaced";

export interface IdLineIssue {
  kind: IdIssueKind;
  /** The Story, project-relative as the engine names it (`Story/main.pxstory`). */
  path: string;
  /** 1-based line of the `[id]` line. */
  line: number;
  /** The name the `[id]` line gives. */
  name: string;
  /** taken: the line it names. */
  target?: number;
  /** unplaced: the line whose problem stops it, and the engine's text for it. */
  blocking?: {line: number; message: string};
  /** The engine's records for the line (worded for display: lib/project/diagnostic-wording.ts). */
  records: IdsRecord[];
}

export type IdMoveOutcome =
  | {ok: true; moved: number}
  | {ok: false; issues: IdLineIssue[]; others: IdsRecord[]};

const codes: Record<string, IdIssueKind> = {PXSTORY1422: "taken", PXSTORY1423: "nameTaken", PXSTORY1424: "unplaced"};
/** When one line has several, the one that decides what can be done: a name another line has cannot be taken. */
const rank: Record<IdIssueKind, number> = {unplaced: 3, nameTaken: 2, taken: 1};

function pathOf(record: IdsRecord): string {
  return record.span?.path ?? (typeof record.path === "string" ? record.path : "");
}

/** The name, the named line and the blocking problem, read from the engine's text. */
function partsOf(record: IdsRecord): Pick<IdLineIssue, "name" | "target" | "blocking"> {
  const message = record.message ?? "";
  const hint = typeof record.hint === "string" ? record.hint : "";
  const taken = /\[id ([^\]]+)\] names line (\d+),/u.exec(message);
  if (taken) return {name: taken[1]!, target: Number(taken[2])};
  const other = /already gives (\S+) to operation \d+/u.exec(message);
  if (other) return {name: other[1]!};
  const unplaced = /\[id ([^\]]+)\] names cannot be found/u.exec(message);
  const blocking = / line (\d+) stops it being brought in line: (.+?)\. Fix that, then rerun/u.exec(hint);
  return {name: unplaced?.[1] ?? "", ...(blocking ? {blocking: {line: Number(blocking[1]), message: blocking[2]!}} : {})};
}

/**
 * What `ids --write` did: how many `[id]` lines moved, or the lines that
 * stopped it (one entry per `[id]` line) and its other errors.
 */
export function idMoveOutcome(code: number, value: unknown, records: readonly IdsRecord[]): IdMoveOutcome {
  const written = (value && typeof value === "object" ? value : {}) as IdsWriteValue;
  if (code === 0) return {ok: true, moved: (written.movedIds ?? []).reduce((sum, story) => sum + (story.moves?.length ?? 0), 0)};
  // The records come on stderr and again in the JSON: each once.
  const all = [...records, ...(written.diagnostics ?? [])].filter((record, index, list) => list.findIndex((other) =>
    other.code === record.code && other.message === record.message && pathOf(other) === pathOf(record)) === index);
  const byLine = new Map<string, IdLineIssue>();
  const others: IdsRecord[] = [];
  for (const record of all) {
    const kind = codes[record.code ?? ""];
    const line = record.span?.start?.line;
    if (!kind || !line) {
      if (record.severity === "error") others.push(record);
      continue;
    }
    const key = `${pathOf(record)}\n${line}`;
    const parts = partsOf(record);
    const known = byLine.get(key);
    if (!known) {
      byLine.set(key, {kind, path: pathOf(record), line, ...parts, records: [record]});
      continue;
    }
    known.records.push(record);
    if (rank[kind] > rank[known.kind]) Object.assign(known, {kind, ...parts, name: parts.name || known.name});
  }
  const issues = [...byLine.values()].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return {ok: false, issues, others};
}

/** What the author chose for a line: keep its save position (delete the `[id]` line) or use the name. */
export type IdChoice = "keep" | "use";

/** The choices a line offers in the dialog. */
export function choicesFor(issue: IdLineIssue): readonly IdChoice[] {
  return issue.kind === "taken" ? ["keep", "use"] : issue.kind === "nameTaken" ? ["keep"] : [];
}

/**
 * What applying the choices does: the `[id]` lines to delete per Story, and
 * whether to rerun with `--replace-ids` (only lines left with "use" are then
 * still in conflict, so the name wins exactly there). Null while a line that
 * can be settled here has no choice yet.
 */
export function planOf(issues: readonly IdLineIssue[], choices: ReadonlyMap<string, IdChoice>): {deletes: Map<string, number[]>; replace: boolean} | null {
  const deletes = new Map<string, number[]>();
  let replace = false;
  for (const issue of issues) {
    if (choicesFor(issue).length === 0) continue;
    const choice = choices.get(issueKey(issue));
    if (!choice) return null;
    if (choice === "use") replace = true;
    else deletes.set(issue.path, [...(deletes.get(issue.path) ?? []), issue.line]);
  }
  return {deletes, replace};
}

export function issueKey(issue: Pick<IdLineIssue, "path" | "line">): string {
  return `${issue.path}\n${issue.line}`;
}
