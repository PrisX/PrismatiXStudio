// Translation by line ID (engine `prismatix l10n`, docs/localization.md): what
// the Studio's translation editor reads and writes, through the CLI so every
// line is checked as a translator's file is.
//
// l10n.units  {projectRoot, locale}               -> {units, records} or {result, csv, records}
//   Every line of `locale` with its source, translation and state: `l10n units`,
//   which reads only. An engine before it (no `units`) is read through
//   `l10n export` as a CSV (id, file, line, kind, speaker, before, source,
//   target, after, state, previous_source, max_characters); the export records
//   "what the translator got" for the next "only what changed" export, so that
//   record (Content/Localization/<locale>.l10n.json) is put back as it was.
// l10n.save   {projectRoot, locale, rows}          -> {code, result, records}
//   Imports the editor's lines ({id, source, target}) as a CSV through
//   `l10n import --clear-empty`: the same checks, stored as the Player reads
//   them, and a line the author emptied loses its translation (an engine
//   before --clear-empty leaves it as it was).
// l10n.stage  {projectRoot, name, text}            -> {path}
//   A file the author picked in a browser session (no path), written under
//   .prismatix/studio-l10n/incoming/ so `l10n import` can read it.
//
// All of it loads the project's code: the CLI's trust gate applies (cli.exec).

import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {methods as core, type BridgeContext} from "./methods.ts";

type Exec = (params: {projectRoot: string; cwd?: string; args: string[]; timeoutMs?: number}, context: BridgeContext) =>
  Promise<{code: number | null; stdout: string; stderr: string; records: Record<string, unknown>[]}>;
const exec = (context: BridgeContext, projectRoot: string, args: string[], timeoutMs = 180_000) =>
  (core["cli.exec"] as unknown as Exec)({projectRoot, cwd: projectRoot, args, timeoutMs}, context);

const localeTag = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;

function checked(params: {projectRoot?: unknown; locale?: unknown}): {root: string; locale: string} {
  const root = typeof params.projectRoot === "string" && path.isAbsolute(params.projectRoot) ? path.resolve(params.projectRoot) : null;
  if (!root) throw Object.assign(new Error("projectRoot must be an absolute path"), {code: "bad-params"});
  if (typeof params.locale !== "string" || !localeTag.test(params.locale)) throw Object.assign(new Error("locale must be a language tag"), {code: "bad-params"});
  return {root, locale: params.locale};
}

const workDir = (root: string) => path.join(root, ".prismatix", "studio-l10n");
const resultOf = (records: Record<string, unknown>[], key: string) => records.find((record) => key in record && !("severity" in record));

/** Whether the CLI refused an argument it does not know (an engine older than the Studio's). */
export function unknownToCli(records: readonly Record<string, unknown>[], what: string): boolean {
  return records.some((record) => record.code === "PXCLI0001" && `${String(record.message ?? "")} ${String(record.hint ?? "")}`.includes(what));
}

/** One CSV cell (RFC 4180): quoted when it holds a comma, a quote or a line break. */
export function csvCell(value: string): string {
  return /[",\r\n]/u.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value;
}

// One export or save at a time per project: the record is put back between them.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(root: string, run: () => Promise<T>): Promise<T> {
  const key = root.toLowerCase();
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(key, next);
  return next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
}

export const methods = {
  "l10n.units": async (params: {projectRoot: string; locale: string}, context: BridgeContext) => {
    const {root, locale} = checked(params);
    return serial(root, async () => {
      const read = await exec(context, root, ["l10n", "units", "--project", root, "--locale", locale, "--json"]);
      const listed = read.records.find((record) => Array.isArray(record.units) && !("severity" in record));
      if (listed) return {code: read.code, units: listed.units, records: read.records.filter((record) => "severity" in record)};
      // Refused for another reason than an engine before `l10n units`: that is the answer.
      if (!read.records.some((record) => record.code === "PXCLI0001"))
        return {code: read.code, units: null, csv: null, result: null, records: read.records.filter((record) => "severity" in record)};
      const recordPath = path.join(root, "Content", "Localization", `${locale}.l10n.json`);
      const before = await readFile(recordPath).catch(() => null);
      const output = path.join(workDir(root), `${locale}-units.csv`);
      await mkdir(path.dirname(output), {recursive: true});
      try {
        const run = await exec(context, root, ["l10n", "export", "--project", root, "--locale", locale, "--format", "csv", "--output", output, "--json"]);
        const result = resultOf(run.records, "exported") ?? null;
        const csv = result ? await readFile(output, "utf8").catch(() => null) : null;
        return {code: run.code, result, csv, records: run.records.filter((record) => "severity" in record)};
      } finally {
        // What the translator last got stays what it was.
        if (before) await writeFile(recordPath, before);
        else await rm(recordPath, {force: true});
        await rm(output, {force: true});
      }
    });
  },
  "l10n.save": async (params: {projectRoot: string; locale: string; rows: {id: string; source?: string; target: string}[]}, context: BridgeContext) => {
    const {root, locale} = checked(params);
    const rows = Array.isArray(params.rows) ? params.rows.filter((row) => row && typeof row.id === "string" && typeof row.target === "string") : [];
    if (rows.length === 0) throw Object.assign(new Error("Nothing to save"), {code: "bad-params"});
    return serial(root, async () => {
      const file = path.join(workDir(root), `${locale}-edit.csv`);
      await mkdir(path.dirname(file), {recursive: true});
      const lines = ["id,source,target", ...rows.map((row) => [row.id, row.source ?? "", row.target].map(csvCell).join(","))];
      await writeFile(file, `${lines.join("\r\n")}\r\n`, "utf8");
      try {
        let run = await exec(context, root, ["l10n", "import", file, "--project", root, "--locale", locale, "--clear-empty", "--json"]);
        if (run.code !== 0 && unknownToCli(run.records, "--clear-empty")) run = await exec(context, root, ["l10n", "import", file, "--project", root, "--locale", locale, "--json"]);
        return {code: run.code, result: resultOf(run.records, "locale") ?? null, records: run.records.filter((record) => "severity" in record)};
      } finally {
        await rm(file, {force: true});
      }
    });
  },
  // Any other `prismatix l10n` or `voice` command, in turn with the editor's reads and saves.
  "l10n.exec": async (params: {projectRoot: string; args: string[]; timeoutMs?: number}, context: BridgeContext) => {
    const root = typeof params.projectRoot === "string" && path.isAbsolute(params.projectRoot) ? path.resolve(params.projectRoot) : null;
    const args = Array.isArray(params.args) ? params.args.map(String) : [];
    if (!root || (args[0] !== "l10n" && args[0] !== "voice" && args[0] !== "ids")) throw Object.assign(new Error("l10n.exec runs l10n, voice and ids commands"), {code: "bad-params"});
    return serial(root, () => exec(context, root, args, typeof params.timeoutMs === "number" ? params.timeoutMs : 180_000));
  },
  "l10n.stage": async (params: {projectRoot: string; name: string; text: string}) => {
    const root = typeof params.projectRoot === "string" && path.isAbsolute(params.projectRoot) ? path.resolve(params.projectRoot) : null;
    if (!root || typeof params.text !== "string") throw Object.assign(new Error("projectRoot and text are required"), {code: "bad-params"});
    const name = path.basename(String(params.name || "translation.csv")).replace(/[^\p{L}\p{N}._-]+/gu, "_") || "translation.csv";
    const file = path.join(workDir(root), "incoming", name);
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, params.text, "utf8");
    return {path: file.replaceAll("\\", "/")};
  },
};
