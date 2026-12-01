// Opening links, files and editors without cmd.exe parsing what we pass
// (bridge/shell-safety.ts). On Windows the invocations are also run for real,
// against a stand-in batch file and the ShellExecute script in dry-run mode,
// with payloads that would start a command if any of it reached cmd.exe.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {
  applicationInvocation, escapeCmdArgument, openInvocation, pickWindowsExecutable, programInvocation,
  quoteWindowsArgument, safeBrowserUrl, windowsShellExecute, type Invocation,
} from "../../bridge/shell-safety.ts";

const injection = "https://x.com/a&calc.exe";
const spacedPath = "C:\\Users\\My Name\\a&b.pxstory";

function run(invocation: Invocation, cwd?: string): Promise<{code: number | null; stdout: string; stderr: string}> {
  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env: {...process.env, ...invocation.env},
      windowsVerbatimArguments: invocation.verbatim ?? false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({code, stdout, stderr}));
  });
}

test("only http(s) URLs open, in their normalised form", () => {
  assert.equal(safeBrowserUrl(injection), injection);
  assert.equal(safeBrowserUrl("https://example.com/a b"), "https://example.com/a%20b");
  for (const bad of ["file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "ms-settings:", "C:\\Windows\\calc.exe",
    "\\\\server\\share", "https://x.com/\r\nfoo", "", 42, null]) {
    assert.throws(() => safeBrowserUrl(bad), {code: "bad-url"}, String(bad));
  }
});

test("the default-program route never puts the target on a command line", () => {
  for (const target of [injection, spacedPath, "C:\\a\" & calc & \"b"]) {
    const invocation = openInvocation(target, "win32", {cwd: "C:\\Users\\My Name"});
    assert.match(invocation.command, /powershell\.exe$/u);
    assert.ok(invocation.args.every((arg) => !arg.includes(target)), "the target is not an argument");
    assert.equal(invocation.env?.PRISMATIX_OPEN_TARGET, target);
    assert.equal(invocation.env?.PRISMATIX_OPEN_CWD, "C:\\Users\\My Name");
    assert.ok(!invocation.verbatim);
  }
  assert.deepEqual(openInvocation(injection, "darwin"), {command: "open", args: [injection]});
  assert.deepEqual(openInvocation(spacedPath, "linux"), {command: "xdg-open", args: [spacedPath]});
});

test("a .cmd editor runs under cmd.exe with every metacharacter escaped; an .exe runs directly", () => {
  const cmd = programInvocation("C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd", ["-g", `${spacedPath}:12:1`], "win32", {systemRoot: "C:\\Windows"});
  assert.equal(cmd.command, "C:\\Windows\\System32\\cmd.exe");
  assert.ok(cmd.verbatim);
  assert.deepEqual(cmd.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(cmd.args[3], "\"C:\\Program^ Files\\Microsoft^ VS^ Code\\bin\\code.cmd ^\"-g^\" ^\"C:\\Users\\My Name\\a^&b.pxstory:12:1^\"\"");
  assert.throws(() => programInvocation("C:\\e\\code.cmd",["a\"b", "x&calc"], "win32"), {code: "bad-argument"});
  assert.equal(escapeCmdArgument("100% a|b <c> (d) ^e !f"), "^\"100^% a^|b ^<c^> ^(d^) ^^e ^!f^\"");

  assert.deepEqual(programInvocation("C:\\Tools\\zed.exe", [spacedPath], "win32"), {command: "C:\\Tools\\zed.exe", args: [spacedPath]});
  assert.deepEqual(programInvocation("/usr/bin/code", ["-g", "a&b:1:1"], "linux"), {command: "/usr/bin/code", args: ["-g", "a&b:1:1"]});
});

test("the editor is the first runnable match of `where`, not VS Code's extensionless shell script", () => {
  const output = "C:\\Program Files\\Microsoft VS Code\\bin\\code\r\nC:\\Program Files\\Microsoft VS Code\\bin\\code.cmd\r\n";
  assert.equal(pickWindowsExecutable(output), "C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd");
  assert.equal(pickWindowsExecutable("C:\\Zed\\zed.exe\r\nC:\\Zed\\zed.cmd"), "C:\\Zed\\zed.exe");
  assert.equal(pickWindowsExecutable(""), null);
});

test("a picked application opens the file as one argument", () => {
  assert.deepEqual(applicationInvocation("C:\\Krita\\krita.exe", spacedPath, "win32"), {command: "C:\\Krita\\krita.exe", args: [spacedPath]});
  const shortcut = applicationInvocation("C:\\Users\\Me\\Desktop\\Krita.lnk", spacedPath, "win32");
  assert.equal(shortcut.env?.PRISMATIX_OPEN_TARGET, "C:\\Users\\Me\\Desktop\\Krita.lnk");
  assert.equal(shortcut.env?.PRISMATIX_OPEN_ARGUMENTS, quoteWindowsArgument(spacedPath));
  assert.deepEqual(applicationInvocation("/Applications/Krita.app", "/a b/c.png", "darwin"), {command: "open", args: ["-a", "/Applications/Krita.app", "/a b/c.png"]});
  assert.equal(quoteWindowsArgument("C:\\a b\\"), "\"C:\\a b\\\\\"");
  assert.equal(quoteWindowsArgument("plain"), "plain");
});

test("Windows: a batch editor receives paths with spaces and & intact, and nothing runs", {skip: process.platform !== "win32"}, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "studio shell & test "));
  try {
    // Prints its arguments as JSON, as Node (and Electron) split them.
    const script = path.join(directory, "print args.cjs");
    await writeFile(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)))");
    const shim = path.join(directory, "fake editor.cmd");
    await writeFile(shim, `@"${process.execPath}" "%~dp0print args.cjs" %*\r\n`);
    const args = ["-g", `${spacedPath}:12:1`, "x&echo INJECTED", "100%PATH%", "a|b", "C:\\trailing\\"];
    const result = await run(programInvocation(shim, args, "win32"));
    assert.equal(result.code, 0, result.stderr);
    assert.ok(!result.stdout.includes("INJECTED\r\n") && !/^INJECTED/mu.test(result.stdout), "no command ran");
    assert.deepEqual(JSON.parse(result.stdout), args);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test("Windows: the ShellExecute script gets the URL and path exactly, through the environment", {skip: process.platform !== "win32"}, async () => {
  for (const target of [injection, spacedPath, "C:\\a\" & calc & \"b"]) {
    const result = await run(windowsShellExecute(target, {cwd: "C:\\Users\\My Name", argumentsLine: "\"x & y\"", dryRun: true}));
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [target, "\"x & y\"", "C:\\Users\\My Name"]);
  }
});

test("programs, scripts, shortcuts and code are shown in their folder, never run by the default program", async () => {
  const {launchesCode} = await import("../../bridge/shell-safety.ts");
  for (const file of ["C:/x/setup.EXE", "C:/x/run.bat", "C:/x/a.cmd", "C:/x/b.ps1", "C:/x/c.vbs", "C:/x/d.js", "C:/x/e.hta", "C:/x/f.lnk", "C:/x/g.url",
    "C:/x/h.reg", "C:/x/i.msi", "C:/x/j.jar", "/Applications/Game.app", "/x/run.command", "/x/k.pkg", "/x/l.scpt", "/x/m.desktop", "/x/n.sh",
    "/x/o.AppImage", "/x/p.run", "/x/screen.tsx", "/x/lib.dll", "/x/lib.dylib"]) {
    assert.equal(launchesCode(file, "win32"), true, file);
  }
  for (const file of ["C:/x/bg.png", "C:/x/song.ogg", "C:/x/movie.mp4", "C:/x/font.ttf", "C:/x/readme.txt", "C:/x/Story/main.pxstory"]) {
    assert.equal(launchesCode(file, "win32"), false, file);
  }
  // Outside Windows a file marked executable runs whatever its name.
  assert.equal(launchesCode("/x/tool", "linux", 0o100755), true);
  assert.equal(launchesCode("/x/notes", "linux", 0o100644), false);
  assert.equal(launchesCode("/x/folder", "darwin", 0o040755), false, "a folder opens in the file manager");
  assert.equal(launchesCode("/x/tool", "win32", 0o100755), false, "Windows has no exec bit");
});
