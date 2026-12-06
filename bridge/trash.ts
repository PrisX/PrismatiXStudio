import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import path from "node:path";
import type {Invocation} from "./shell-safety.ts";
import {readText} from "./text-stream.ts";

// Moves a folder to the system's recycle bin or trash, the way the file
// manager does: the folder is moved whole, so a junction or symbolic link
// inside it (a project's node_modules/@prisx/prismatix-* point into an engine
// checkout) goes with it as a link and what it points at is never touched.
// Nothing here deletes recursively. When no trash is available the call fails
// and the folder stays.

// Windows: SHFileOperation with "allow undo" (recycle) and "nuke warning", so
// a folder that cannot be recycled (too big for the bin, a network drive) is
// never deleted for good without the person saying so. The path travels in
// the environment; the script is constant.
const windowsScript = [
  "$ErrorActionPreference = 'Stop'",
  `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PrismatixTrash {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Operation {
    public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags;
    [MarshalAs(UnmanagedType.Bool)] public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref Operation operation);
  public static int Recycle(string target) {
    // FO_DELETE; FOF_SILENT | FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_WANTNUKEWARNING
    var operation = new Operation { wFunc = 3, pFrom = target + "\\0\\0", fFlags = 0x0004 | 0x0010 | 0x0040 | 0x4000 };
    int result = SHFileOperation(ref operation);
    if (result == 0 && operation.fAnyOperationsAborted) return 1223;
    return result;
  }
}
'@`,
  "exit [PrismatixTrash]::Recycle($env:PRISMATIX_TRASH_TARGET)",
].join("\n");

/** The ways to move `target` to the trash on this platform, best first. */
export function trashInvocations(target: string, platform: NodeJS.Platform = process.platform, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): Invocation[] {
  if (platform === "win32") {
    return [{
      command: path.win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", windowsScript],
      env: {PRISMATIX_TRASH_TARGET: path.win32.normalize(target).replace(/\\+$/u, "")},
    }];
  }
  if (platform === "darwin") {
    return [{command: "osascript", args: [
      "-e", "on run argv", "-e", 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', "-e", "end run", target,
    ]}];
  }
  return [{command: "gio", args: ["trash", "--", target]}, {command: "trash-put", args: ["--", target]}, {command: "kioclient5", args: ["move", target, "trash:/"]}];
}

function run(invocation: Invocation): Promise<{ok: boolean; detail: string}> {
  return new Promise((resolve) => {
    const child = spawn(invocation.command, invocation.args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
      env: invocation.env ? {...process.env, ...invocation.env} : process.env,
    });
    let detail = "";
    readText(child.stderr, (text) => (detail += text));
    child.on("error", (error) => resolve({ok: false, detail: error.message}));
    child.on("close", (code) => resolve({ok: code === 0, detail: detail.trim() || `exit code ${code}`}));
  });
}

/** Moves `target` (an absolute folder) to the trash; fails with `trash-failed` and leaves it when that is not possible. */
export async function moveToTrash(target: string): Promise<void> {
  const failures: string[] = [];
  for (const invocation of trashInvocations(target)) {
    const outcome = await run(invocation);
    if (outcome.ok && !existsSync(target)) return;
    failures.push(`${path.basename(invocation.command)}: ${outcome.detail}`);
  }
  throw Object.assign(new Error(`${target} could not be moved to the trash (${failures.join("; ")})`), {code: "trash-failed"});
}
