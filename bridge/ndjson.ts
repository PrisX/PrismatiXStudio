// The JSON records a CLI command printed (`--json`: one object per line,
// diagnostics on stderr), as `cli.exec` answers them: stdout's, then
// stderr's. Plain text between them (progress, a package manager's output)
// is skipped.

export function parseNdjson(text: string): unknown[] {
  const records: unknown[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // Plain progress text between JSON records is not ours to parse.
    }
  }
  return records;
}

export function cliRecords(stdout: string, stderr: string): unknown[] {
  return [...parseNdjson(stdout), ...parseNdjson(stderr)];
}
