// Where tests that write large folders put them: PRISMATIX_TEST_SCRATCH when
// it is set (a roomier drive than the system's), else the system temp folder.

import {mkdirSync} from "node:fs";
import {tmpdir} from "node:os";

/** The folder to make a test's temporary folders in (created when PRISMATIX_TEST_SCRATCH names one that is missing). */
export function scratchFolder(): string {
  const chosen = process.env.PRISMATIX_TEST_SCRATCH?.trim();
  if (!chosen) return tmpdir();
  mkdirSync(chosen, {recursive: true});
  return chosen;
}
