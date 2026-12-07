// Installing what Ship needs into a project: the Web Player
// (`prismatix add web-player`) and other platforms' runtimes (`prismatix add
// platform <id>`). The command lines, what the run is doing while it runs,
// and what a failed install says in the author's words (the engine's text
// stays behind Details).
//
// Where the package comes from (the CLI decides, docs/web-export.md and
// docs/shipping.md of the engine): `--from <tarball or folder>`, else a
// tarball beside the ones the project's package.json references (a project
// the Studio made points at the Studio's packages folder) or in
// PRISMATIX_PACKAGES (the bridge sets it to that folder), then the npm
// registry, then the engine's GitHub Release, checked against its
// SHA256SUMS; a Web Player from the Release is kept in the project's
// vendor/prismatix/. An explicit `--from` is the only place the CLI looks,
// so the Studio's packages folder (app.info().packagesDir) is passed only
// when it holds that package at the project's engine version. The installer
// carries the CLI, the Authoring SDK, the runtime and this computer's native
// package; the Web Player and the other platforms' runtimes are not in it,
// so those are downloaded (npm, then the Release): the install needs the
// network, and says so while it runs.

/** The engine's npm package for `kind`: `web-player`, `native-linux-x64`... */
export function enginePackage(kind: string): string {
  return `@prisx/prismatix-${kind}`;
}

/** The file name `npm pack` gives `name@version`: @prisx/prismatix-web-player 0.1.0 is prisx-prismatix-web-player-0.1.0.tgz. */
export function packTarballName(name: string, version: string): string {
  return `${name.replace(/^@/u, "").replace("/", "-")}-${version}.tgz`;
}

/** The folder of engine tarballs the Studio carries, with the names in it. */
export interface CarriedPackages {
  directory: string;
  files: readonly string[];
}

/** `--from <folder>` when the Studio's folder holds `name` at `version` (the project's engine); nothing otherwise. */
export function fromCarried(carried: CarriedPackages | null, name: string, version: string | null): string[] {
  if (!carried || !version) return [];
  return carried.files.includes(packTarballName(name, version)) ? ["--from", carried.directory] : [];
}

/** `prismatix add web-player` for `root`. */
export function webPlayerInstallArgs(root: string, carried: CarriedPackages | null = null, version: string | null = null): string[] {
  return ["add", "web-player", "--project", root, ...fromCarried(carried, enginePackage("web-player"), version), "--json"];
}

/** `prismatix add platform <id>` for `root`. */
export function platformInstallArgs(root: string, platform: string, carried: CarriedPackages | null = null, version: string | null = null): string[] {
  return ["add", "platform", platform, "--project", root, ...fromCarried(carried, enginePackage(`native-${platform}`), version), "--json"];
}

/** The engine version of a folder's CLI tarball (prisx-prismatix-cli-<version>.tgz), or null. */
export function carriedVersion(files: readonly string[]): string | null {
  for (const file of files) {
    const match = /^prisx-prismatix-cli-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/u.exec(file);
    if (match) return match[1]!;
  }
  return null;
}

// While it runs --------------------------------------------------------------------

// The CLI says what it is doing in records of code PXCLI1241 (the Web Player)
// and PXCLI1274 (a runtime). From engine 0.1.0 on they are structured
// (docs/cli.md, "Progress records"): `add-source` names where the package
// comes from (`source` local, registry or release, with `totalBytes` when
// known), then `add-download` records count the bytes of a download the CLI
// makes itself (`bytes`, `total` when the server states it). An older engine
// (0.1.0-rc.2) only writes readable messages ("Looking up…",
// "Downloading…"), read as before.

/**
 * What an install is doing: from the Studio's own packages ("local"), from the
 * npm registry or the engine's GitHub Release (both downloads), or, from an
 * older engine's messages, looking it up, downloading or unpacking;
 * "install" once a download has arrived.
 */
export type InstallStep = "local" | "registry" | "release" | "lookup" | "download" | "extract" | "install";

const progressCodes = new Set(["PXCLI1241", "PXCLI1274"]);

type ProgressRecord = {code?: unknown; message?: unknown; phase?: unknown; source?: unknown; location?: unknown; totalBytes?: unknown; bytes?: unknown; current?: unknown; total?: unknown; done?: unknown};

const byteCount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const sourceStep = (source: unknown): InstallStep | null => (source === "local" || source === "registry" || source === "release" ? source : null);

/** The step a progress record names, or null for any other record. */
export function installStep(record: ProgressRecord): InstallStep | null {
  if (typeof record.code !== "string" || !progressCodes.has(record.code)) return null;
  if (record.phase === "add-source" || record.phase === "add-download") return sourceStep(record.source);
  if (typeof record.message !== "string") return null;
  const message = record.message;
  if (/^Downloading\b/u.test(message)) return "download";
  if (/^Extracting\b/u.test(message)) return "extract";
  if (/^Using\b/u.test(message)) return "local";
  if (/^Looking (?:up|for)\b/u.test(message)) return "lookup";
  return null;
}

/** The size a progress line names ("… (21.3 MB)", "12345678 bytes"), in bytes; null when it names none. */
export function installSize(message: string): number | null {
  const bytes = /\b(\d+) bytes\b/u.exec(message);
  if (bytes) return Number(bytes[1]);
  const sized = /\b(\d+(?:\.\d+)?) ?(KB|MB|GB|KiB|MiB|GiB)\b/u.exec(message);
  if (!sized) return null;
  const unit = sized[2]!.replace("i", "").toUpperCase();
  return Math.round(Number(sized[1]) * 1024 ** (unit === "KB" ? 1 : unit === "MB" ? 2 : 3));
}

/**
 * The latest step of a running install. `bytes`: the package's size when the
 * CLI said it; `received`: how much of a download has arrived (structured
 * records only), so a bar can show `received` of `bytes`.
 */
export function currentInstallStep(lines: readonly {record?: ProgressRecord | undefined}[]): {step: InstallStep; bytes: number | null; received?: number} | null {
  // An engine that writes structured records says more in them than in its readable ones, written beside them.
  const structured = lines.some((line) => line.record && installStep(line.record) !== null && typeof line.record.phase === "string");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const record = lines[index]!.record;
    if (!record) continue;
    const step = installStep(record);
    if (!step || (structured && typeof record.phase !== "string")) continue;
    if (record.phase === "add-download") {
      const received = byteCount(record.bytes) ?? byteCount(record.current) ?? 0;
      const bytes = byteCount(record.total) ?? sourceSize(lines, index, record.location);
      return {step: record.done === true ? "install" : step, bytes, received};
    }
    if (record.phase === "add-source") return {step, bytes: byteCount(record.totalBytes)};
    return {step, bytes: installSize(String(record.message))};
  }
  return null;
}

/** The size the `add-source` record before `before` gave the package at `location`. */
function sourceSize(lines: readonly {record?: ProgressRecord | undefined}[], before: number, location: unknown): number | null {
  for (let index = before - 1; index >= 0; index -= 1) {
    const record = lines[index]!.record;
    if (record?.phase === "add-source" && record.location === location) return byteCount(record.totalBytes);
  }
  return null;
}

/** How far along a download is, 0 to 1; null when its size is not known. */
export function installFraction(current: {bytes: number | null; received?: number} | null): number | null {
  if (!current || current.received === undefined || !current.bytes) return null;
  return Math.min(1, current.received / current.bytes);
}

// When it failed -------------------------------------------------------------------

/** Why an install failed, in a few words (lib/i18n/messages/ship.ts `install.cause.*`). */
export type InstallCause = "settings" | "notPublished" | "offline" | "integrity" | "permission" | "disk" | "unknown";

/**
 * Reads the cause out of everything the failed install printed (its
 * diagnostics' text and its raw output, npm's included). The first that
 * matches wins, in the order a person would check them. "settings": the
 * project has its own package manager settings (an .npmrc, a pnpmfile...),
 * which the CLI refuses before it looks anything up.
 */
export function installCause(text: string): InstallCause {
  if (/has its own package manager settings/iu.test(text)) return "settings";
  if (/\bEINTEGRITY\b|does not match the integrity|does not match its SHA256SUMS|integrity checksum failed|sha512.*mismatch/iu.test(text)) return "integrity";
  // No source had it: offline when neither the registry nor the Release could be reached.
  const unreachable = /could not be reached/iu.test(text);
  if (unreachable && !/is not on the npm registry|has no \S+\.tgz|does not list/iu.test(text)) return "offline";
  if (/\bE404\b|\b404 Not Found\b|is not on https?:|is not on the npm registry|is not in this registry|No matching version found|ETARGET|was not found\./iu.test(text)) return "notPublished";
  if (unreachable || /\bENOTFOUND\b|\bEAI_AGAIN\b|\bECONNREFUSED\b|\bECONNRESET\b|\bETIMEDOUT\b|fetch failed|network request|getaddrinfo/iu.test(text)) return "offline";
  if (/\bEACCES\b|\bEPERM\b|permission denied|operation not permitted/iu.test(text)) return "permission";
  if (/\bENOSPC\b|no space left/iu.test(text)) return "disk";
  return "unknown";
}

/** The settings files a refused install names (".npmrc", ".pnpmfile.cjs"...), for the author to look at. */
export function refusedSettings(text: string): string[] {
  const match = /has its own package manager settings \(([^()]*(?:\([^()]*\)[^()]*)*)\)/u.exec(text);
  return match ? match[1]!.split(/,\s*/u).map((item) => item.replace(/\s*\(.*\)$/u, "").trim()).filter(Boolean) : [];
}

/** All a task printed, for installCause. */
export function installText(task: {diagnostics: readonly {message?: string; details?: unknown; hint?: unknown}[]; lines: readonly {text: string}[]; error: string | null}): string {
  return [
    ...task.diagnostics.map((record) => [record.message, typeof record.details === "string" ? record.details : "", typeof record.hint === "string" ? record.hint : ""].join("\n")),
    ...task.lines.map((line) => line.text),
    task.error ?? "",
  ].join("\n");
}
