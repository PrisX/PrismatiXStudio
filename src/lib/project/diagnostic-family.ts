// What kind of problem stopped an export, read from the engine's diagnostic
// code, so the Studio can say the one thing that fixes it (Ship's failure
// banner) and give an untranslated problem a sentence of its own kind in the
// author's language. The codes are the engine's (paths in the engine repository, packages/):
//   PXCLI1204  Runtime tools (Packager, Player) not found       cli/src/project/pack.ts
//   PXCLI1270  this platform's Player not added to the project   cli/src/project/pack.ts
//   PXCLI1262  the Web Player not installed                      cli/src/commands/pack.ts
//   PXCLI1250/1254  the Android / iOS build failed (SDK, Gradle) cli/src/commands/pack.ts
//   PXCLI0002, PXSTUDIOUI1002  the project's CLI missing or another version
//   PXCLI1290/1291  Windows / macOS signing                      cli/src/project/pack.ts
//   PXCLI1221  distribution.android (keystore) settings          cli/src/commands/pack.ts
//   PXPKG1520–1523  update signing keys                          Packager
//   PXBUILD1041–1044  a file the game uses is missing or unsafe  authoring-sdk resources.ts, project.ts
//   PXSTORY1160/1161  no / several files of that name            authoring-sdk story.ts
//   PXPKG1214–1216, 1305  a file missing or changed while packing  Packager validation
//   PXCLI1060, PXCLI1225  fonts without glyphs, a small icon     cli
//   PXPKG…, other PXCLI1xxx/12xx  the Packager and the CLI's own steps
//   PXSDKIR, PXSDKMAP, PXSDKJSON  the compiled game the Packager reads (runtime-binary.ts)
//   PXSTORY, PXBUILD, PXSDK…, PXLOC, PXMOTION, PXCLIJSX, PXCLIEXT, PXEXT…, TS…  the game's own files
// No React: node tests run it.

export type DiagnosticFamily = "platform" | "signing" | "assets" | "story" | "packaging";

const platformCodes = new Set(["PXCLI1204", "PXCLI1270", "PXCLI1262", "PXCLI1250", "PXCLI1254", "PXCLI0002", "PXSTUDIOUI1002"]);
const signingCodes = new Set(["PXCLI1290", "PXCLI1291", "PXCLI1221", "PXPKG1520", "PXPKG1521", "PXPKG1522", "PXPKG1523"]);
const assetCodes = new Set([
  "PXBUILD1041", "PXBUILD1042", "PXBUILD1043", "PXBUILD1044", "PXSTORY1160", "PXSTORY1161",
  "PXPKG1214", "PXPKG1215", "PXPKG1216", "PXPKG1305", "PXCLI1060", "PXCLI1225",
]);

/** The kind of problem `code` reports; null for a code the Studio does not know. */
export function diagnosticFamily(code: string | undefined): DiagnosticFamily | null {
  if (!code) return null;
  if (platformCodes.has(code)) return "platform";
  if (signingCodes.has(code)) return "signing";
  if (assetCodes.has(code)) return "assets";
  // The compiled game's own files (Runtime IR, source maps): what the build made, not what the author wrote.
  // PXSDKJSON is a document (the project's manifest, an extension's) that does not match its format: the author's file, so "story".
  if (/^PXSDK(?:IR|MAP)\d{4}$/u.test(code)) return "packaging";
  if (/^PX(?:STORY|BUILD|SDK[A-Z]*|LOC|MOTION|CLIJSX|CLIEXT|EXT[A-Z]+|IMPORT|STUDIOUI)\d{4}$/u.test(code) || /^TS\d+$/u.test(code)) return "story";
  if (/^PXPKG\d{4}$/u.test(code) || /^PXCLI1[0-9]\d\d$/u.test(code)) return "packaging";
  return null;
}

/** Which family's advice comes first when a failed step reports several: the one an author can act on most directly. */
const order: readonly DiagnosticFamily[] = ["platform", "signing", "story", "assets", "packaging"];

export interface FailureAdvice<T> {
  /** null: no error the Studio can place; the log says what happened. */
  family: DiagnosticFamily | null;
  /** The first error of that family (an asset problem: the file to open). */
  record?: T;
}

/** The advice for a failed export step from its problems: errors only, most actionable family first. */
export function failureAdvice<T extends {code?: string; severity?: string}>(records: readonly T[]): FailureAdvice<T> {
  const errors = records.filter((record) => record.severity === "error");
  for (const family of order) {
    const record = errors.find((item) => diagnosticFamily(item.code) === family);
    if (record) return {family, record};
  }
  return {family: null};
}
