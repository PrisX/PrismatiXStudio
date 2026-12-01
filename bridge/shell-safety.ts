// Starting other programs without a shell parsing what we pass them.
//
// cmd.exe treats & | ^ < > ( ) % ! as syntax, and Node only quotes an
// argument when it has a space in it, so `cmd /c start "" <target>` runs
// whatever follows an `&` in a URL from a remote README or in a file name.
// Here nothing a user, a project or a registry supplies is ever parsed by
// cmd.exe as a command line:
//
// - Opening with the default program goes through ShellExecute (what
//   Explorer does on double-click), driven by a fixed PowerShell script that
//   reads the target from an environment variable.
// - Programs run directly from their executable. A .cmd/.bat (VS Code's
//   `code.cmd`) can only run under cmd.exe, so its command line is quoted and
//   caret-escaped so every metacharacter stays literal.

import path from "node:path";

/** An http(s) URL in its normalised form, or an error for anything else. */
export function safeBrowserUrl(input: unknown): string {
  if (typeof input !== "string" || /[\u0000-\u001f\u007f]/u.test(input)) throw Object.assign(new Error("Only http(s) URLs open in the browser"), {code: "bad-url"});
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw Object.assign(new Error("Only http(s) URLs open in the browser"), {code: "bad-url"});
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw Object.assign(new Error("Only http(s) URLs open in the browser"), {code: "bad-url"});
  return url.href;
}

export interface Invocation {
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** Pass `args` to the process exactly as written (Windows). */
  verbatim?: boolean;
}

const startScript = [
  "$ErrorActionPreference = 'Stop'",
  "$info = New-Object System.Diagnostics.ProcessStartInfo",
  "$info.FileName = $env:PRISMATIX_OPEN_TARGET",
  "$info.UseShellExecute = $true",
  "if ($env:PRISMATIX_OPEN_ARGUMENTS) { $info.Arguments = $env:PRISMATIX_OPEN_ARGUMENTS }",
  "if ($env:PRISMATIX_OPEN_CWD) { $info.WorkingDirectory = $env:PRISMATIX_OPEN_CWD }",
].join("; ");

/**
 * ShellExecute `target` (a file, a folder, a program or a URL) on Windows,
 * with optional already-quoted `argumentsLine`. The values travel in the
 * environment; the script itself is constant. `dryRun` prints what would be
 * started instead (tests).
 */
export function windowsShellExecute(target: string, options: {argumentsLine?: string; cwd?: string; dryRun?: boolean; systemRoot?: string} = {}): Invocation {
  const systemRoot = options.systemRoot ?? process.env.SystemRoot ?? "C:\\Windows";
  const run = options.dryRun
    ? "[Console]::Out.Write((ConvertTo-Json -Compress @($info.FileName, $info.Arguments, $info.WorkingDirectory)))"
    : "[void][System.Diagnostics.Process]::Start($info)";
  const env: Record<string, string> = {PRISMATIX_OPEN_TARGET: target};
  if (options.argumentsLine) env.PRISMATIX_OPEN_ARGUMENTS = options.argumentsLine;
  if (options.cwd) env.PRISMATIX_OPEN_CWD = options.cwd;
  return {
    command: path.win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `${startScript}; ${run}`],
    env,
  };
}

/** How the platform opens `target` with its default program. */
export function openInvocation(target: string, platform: NodeJS.Platform, options: {cwd?: string} = {}): Invocation {
  if (platform === "win32") return windowsShellExecute(target, {cwd: options.cwd});
  if (platform === "darwin") return {command: "open", args: [target]};
  return {command: "xdg-open", args: [target]};
}

/** One argument quoted the way the C runtime (and Node, Python, Electron) splits a Windows command line. */
export function quoteWindowsArgument(value: string): string {
  if (value !== "" && !/[\s"]/u.test(value)) return value;
  return `"${value.replace(/(\\*)"/gu, "$1$1\\\"").replace(/(\\*)$/u, "$1$1")}"`;
}

const cmdMeta = /[()%!^"<>&|]/gu;

/** One argument for a command line cmd.exe parses: C-runtime quoting, then every cmd metacharacter caret-escaped. */
export function escapeCmdArgument(value: string): string {
  const quoted = `"${value.replace(/(\\*)"/gu, "$1$1\\\"").replace(/(\\*)$/u, "$1$1")}"`;
  return quoted.replace(cmdMeta, "^$&");
}

/** The batch file's own path on that command line: spaces and metacharacters caret-escaped. */
export function escapeCmdCommand(value: string): string {
  return value.replace(/[()\][%!^"`<>&|;, *?]/gu, "^$&");
}

const batchFile = /\.(?:cmd|bat)$/iu;

/**
 * How to run `executable` with `args` without a shell interpreting them. A
 * .cmd/.bat runs under `cmd.exe /d /s /c` with an escaped command line (cmd
 * is the only thing that can run one); anything else runs directly.
 */
export function programInvocation(executable: string, args: readonly string[], platform: NodeJS.Platform, options: {systemRoot?: string} = {}): Invocation {
  if (platform === "win32" && batchFile.test(executable)) {
    // cmd.exe reads a batch file's %* a second time, and its quoting does not know
    // backslash escapes, so a quote inside an argument could expose what follows.
    // Windows paths never contain one.
    if (args.some((arg) => arg.includes("\""))) throw Object.assign(new Error("An argument for a batch file cannot contain a double quote"), {code: "bad-argument"});
    const systemRoot = options.systemRoot ?? process.env.SystemRoot ?? "C:\\Windows";
    const line = [escapeCmdCommand(executable), ...args.map(escapeCmdArgument)].join(" ");
    return {command: path.win32.join(systemRoot, "System32", "cmd.exe"), args: ["/d", "/s", "/c", `"${line}"`], verbatim: true};
  }
  return {command: executable, args: [...args]};
}

/** Extensions Windows runs from PATH, in the order `where` would try them. */
const runnable = [".exe", ".com", ".cmd", ".bat"];

/**
 * The executable to run from `where <command>` output: the first match that
 * Windows can start (`where code` lists VS Code's extensionless shell script
 * before `code.cmd`).
 */
export function pickWindowsExecutable(whereOutput: string): string | null {
  const candidates = whereOutput.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  return candidates.find((candidate) => runnable.includes(path.win32.extname(candidate).toLowerCase())) ?? null;
}

/**
 * How to open `file` with an application the user picked (an image or audio
 * editor): an .exe directly, a .cmd/.bat through the escaped cmd line, a
 * shortcut (.lnk) through ShellExecute, a macOS .app with `open -a`.
 */
export function applicationInvocation(application: string, file: string, platform: NodeJS.Platform): Invocation {
  if (platform === "win32" && /\.lnk$/iu.test(application)) return windowsShellExecute(application, {argumentsLine: quoteWindowsArgument(file)});
  if (platform === "darwin" && /\.app\/?$/iu.test(application)) return {command: "open", args: ["-a", application, file]};
  return programInvocation(application, [file], platform);
}

// Opening a file with the system's default program is safe for a picture or
// a sound, and runs the file for a program, a script or a shortcut. Those
// are shown in their folder instead (shell.open, bridge/methods.ts), on
// every system, whatever the extension's case. Code the author opens on
// purpose goes to their code editor (shell.edit with an editor).

const launchingExtensions = new Set([
  // Windows programs, scripts, installers and shortcuts
  ".exe", ".com", ".scr", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".msi", ".msp",
  ".lnk", ".url", ".reg", ".cpl", ".msc", ".application", ".jar", ".pif", ".gadget", ".appref-ms", ".settingcontent-ms",
  // macOS
  ".app", ".command", ".terminal", ".pkg", ".dmg", ".workflow", ".scpt", ".scptd", ".tool",
  // Linux
  ".desktop", ".sh", ".run", ".appimage", ".bash", ".zsh",
  // Code a default program might run
  ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".mts", ".cts", ".py", ".pyw", ".rb", ".pl", ".php",
  // Native libraries
  ".dll", ".so", ".dylib", ".node",
]);

/**
 * Whether opening `file` with the system's default program could run it:
 * its type is a program, script, shortcut or code, or (outside Windows) it
 * is marked executable (`mode`, from stat).
 */
export function launchesCode(file: string, platform: NodeJS.Platform, mode?: number): boolean {
  const name = file.replaceAll("\\", "/").split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : "";
  if (launchingExtensions.has(extension)) return true;
  // A macOS bundle is a folder that ends in .app.
  if (/\.app\/?$/iu.test(file)) return true;
  return platform !== "win32" && mode !== undefined && (mode & 0o111) !== 0 && (mode & 0o170000) === 0o100000;
}
