// Installing what Ship needs into a project: the Web Player
// (`prismatix add web-player`) and other platforms' runtimes (`prismatix add
// platform <id>`). The command lines, and what a failed install says in the
// author's words (the engine's text stays behind Details).
//
// Packages the Studio carries: a Studio built with the engine inside has the
// engine's npm tarballs in <resources>/engine/packages (the bridge reports the
// folder as app.info().packagesDir). `prismatix add` of engine 0.1.0-rc.1
// resolves the Web Player with npm and a runtime from the npm registry, where
// a release candidate is not published, so both fail in an installed Studio.
// The engine is to resolve them from a folder of tarballs first
// (`--from <folder>`), then npm, then the GitHub Release with a checksum.
// Until an engine that does is the one the Studio carries, `addTakesFolder`
// stays false: `add platform --from` of rc.1 takes ONE runtime (a tarball, an
// archive or a runtime folder), so passing the packages folder now would be
// read as a runtime folder. Switch it on (and drop this paragraph) with that
// engine; tests/ship/install.test.ts covers both settings.

/** Whether the engine's `prismatix add` takes `--from <folder of tarballs>` (planned; not in engine 0.1.0-rc.1). */
export const addTakesFolder = false;

/** `prismatix add web-player` for `root`, from the Studio's packages folder once the engine takes one. */
export function webPlayerInstallArgs(root: string, packagesDir: string | null, takesFolder = addTakesFolder): string[] {
  return ["add", "web-player", "--project", root, ...(takesFolder && packagesDir ? ["--from", packagesDir] : []), "--json"];
}

/** `prismatix add platform <id>` for `root`, from the Studio's packages folder once the engine takes one. */
export function platformInstallArgs(root: string, platform: string, packagesDir: string | null, takesFolder = addTakesFolder): string[] {
  return ["add", "platform", platform, "--project", root, ...(takesFolder && packagesDir ? ["--from", packagesDir] : []), "--json"];
}

/** Why an install failed, in a few words (lib/i18n/messages/ship.ts `install.cause.*`). */
export type InstallCause = "notPublished" | "offline" | "integrity" | "permission" | "disk" | "unknown";

/**
 * Reads the cause out of everything the failed install printed (its
 * diagnostics' text and its raw output, npm's included). The first that
 * matches wins, in the order a person would check them.
 */
export function installCause(text: string): InstallCause {
  if (/\bE404\b|\b404 Not Found\b|is not on https?:|is not in this registry|No matching version found|ETARGET/iu.test(text)) return "notPublished";
  if (/\bENOTFOUND\b|\bEAI_AGAIN\b|\bECONNREFUSED\b|\bECONNRESET\b|\bETIMEDOUT\b|fetch failed|network request|getaddrinfo/iu.test(text)) return "offline";
  if (/\bEINTEGRITY\b|does not match the integrity|integrity checksum failed|sha512.*mismatch/iu.test(text)) return "integrity";
  if (/\bEACCES\b|\bEPERM\b|permission denied|operation not permitted/iu.test(text)) return "permission";
  if (/\bENOSPC\b|no space left/iu.test(text)) return "disk";
  return "unknown";
}

/** All a task printed, for installCause. */
export function installText(task: {diagnostics: readonly {message?: string; details?: unknown; hint?: unknown}[]; lines: readonly {text: string}[]; error: string | null}): string {
  return [
    ...task.diagnostics.map((record) => [record.message, typeof record.details === "string" ? record.details : "", typeof record.hint === "string" ? record.hint : ""].join("\n")),
    ...task.lines.map((line) => line.text),
    task.error ?? "",
  ].join("\n");
}
