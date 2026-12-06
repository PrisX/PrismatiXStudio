// What the Studio's problem list holds after a full check (`prismatix
// validate --json`, lib/project/store.ts validate): the errors and warnings
// among the records the bridge read from its output (bridge/ndjson.ts). The
// tests that make projects with the real engine ask the same of a new
// project: none at all (tests/project/new-project-matrix.test.ts).

/** The records the problem list shows, in order. */
export function problemRecords<T extends {severity?: unknown}>(records: readonly T[]): T[] {
  return records.filter((record) => record.severity === "error" || record.severity === "warning");
}

/** Whether the check passed: what `validate` said, else no error among the problems. */
export function validationPassed(records: readonly {severity?: unknown; valid?: unknown}[]): boolean {
  const summary = records.find((record) => "valid" in record);
  return typeof summary?.valid === "boolean" ? summary.valid : !records.some((record) => record.severity === "error");
}
