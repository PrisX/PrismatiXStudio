// Installing the Web Player and other platforms' runtimes (src/lib/ship/
// install.ts). The installed-app test found both failing (nothing of engine
// 0.1.0-rc.1 was on npm) under a generic "打包遊戲時出了問題" with npm's raw
// output: a failed install now says what failed and why in a few words. The
// command lines pass the Studio's packages folder only when it holds the
// package at the project's engine version (an explicit --from is the only
// place the CLI looks); otherwise the CLI falls through to npm and then the
// engine's GitHub Release, and the run says what it is doing.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  carriedVersion, currentInstallStep, installCause, installFraction, installSize, installStep, installText, packTarballName,
  platformInstallArgs, refusedSettings, webPlayerInstallArgs,
} from "../../src/lib/ship/install.ts";

const carried = {directory: "C:/S/engine/packages", files: [
  "prisx-prismatix-cli-0.1.0-rc.2.tgz", "prisx-prismatix-authoring-sdk-0.1.0-rc.2.tgz", "prisx-prismatix-runtime-0.1.0-rc.2.tgz",
  "prisx-prismatix-native-win32-x64-0.1.0-rc.2.tgz", "prisx-prismatix-web-player-0.1.0-rc.2.tgz",
]};

test("npm pack's names for the engine's packages", () => {
  assert.equal(packTarballName("@prisx/prismatix-web-player", "0.1.0-rc.2"), "prisx-prismatix-web-player-0.1.0-rc.2.tgz");
  assert.equal(packTarballName("@prisx/prismatix-native-linux-x64", "0.1.0"), "prisx-prismatix-native-linux-x64-0.1.0.tgz");
  assert.equal(carriedVersion(carried.files), "0.1.0-rc.2");
  assert.equal(carriedVersion(["prismatix-cli-0.1.0-rc.1.tgz"]), null);
});

test("the Studio's packages folder goes with an install only when it holds that package at the project's version", () => {
  assert.deepEqual(webPlayerInstallArgs("C:/P", carried, "0.1.0-rc.2"),
    ["add", "web-player", "--project", "C:/P", "--from", "C:/S/engine/packages", "--json"]);
  assert.deepEqual(platformInstallArgs("C:/P", "win32-x64", carried, "0.1.0-rc.2"),
    ["add", "platform", "win32-x64", "--project", "C:/P", "--from", "C:/S/engine/packages", "--json"]);
  // Not carried (another platform), another engine version, or no folder (a development run): the CLI looks it up.
  assert.deepEqual(platformInstallArgs("C:/P", "linux-x64", carried, "0.1.0-rc.2"), ["add", "platform", "linux-x64", "--project", "C:/P", "--json"]);
  assert.deepEqual(webPlayerInstallArgs("C:/P", carried, "0.1.0"), ["add", "web-player", "--project", "C:/P", "--json"]);
  assert.deepEqual(webPlayerInstallArgs("C:/P", null, "0.1.0-rc.2"), ["add", "web-player", "--project", "C:/P", "--json"]);
  assert.deepEqual(webPlayerInstallArgs("C:/P", carried, null), ["add", "web-player", "--project", "C:/P", "--json"]);
});

test("a running install says what it is doing, from the CLI's progress lines", () => {
  const web = (message: string) => ({code: "PXCLI1241", message});
  const runtime = (message: string) => ({code: "PXCLI1274", message});
  assert.equal(installStep(web("Looking up @prisx/prismatix-web-player@0.1.0-rc.2 on https://registry.npmjs.org/")), "lookup");
  assert.equal(installStep(web("Looking for prisx-prismatix-web-player-0.1.0-rc.2.tgz in https://github.com/PrisX/PrismatiXEngine/releases/download/v0.1.0-rc.2")), "lookup");
  assert.equal(installStep(web("Downloading prisx-prismatix-web-player-0.1.0-rc.2.tgz from https://github.com/x")), "download");
  assert.equal(installStep(runtime("Using C:/S/engine/packages/prisx-prismatix-native-win32-x64-0.1.0-rc.2.tgz")), "local");
  assert.equal(installStep(runtime("Extracting the runtime")), "extract");
  assert.equal(installStep({code: "PXCLI1240", message: "Downloading"}), null);
  assert.equal(installSize("Downloading x.tgz (21.5 MB)"), Math.round(21.5 * 1024 ** 2));
  assert.equal(installSize("Downloading 123456 bytes"), 123456);
  assert.equal(installSize("Downloading x.tgz from https://github.com/x"), null);
  assert.deepEqual(currentInstallStep([{record: web("Looking up a")}, {}, {record: web("Downloading b.tgz from c")}, {record: {code: "PXCLI0001", message: "x"}}]),
    {step: "download", bytes: null});
  assert.equal(currentInstallStep([{}]), null);
});

test("from engine 0.1.0 on, an install says where the package comes from and how much of it has arrived", () => {
  // What `add web-player --json` writes (engine 1864b144, docs/cli.md "Progress records"), its readable records beside them.
  const location = "https://github.com/PrisX/PrismatiXEngine/releases/download/v0.1.0/prisx-prismatix-web-player-0.1.0.tgz";
  const common = {event: "progress", severity: "information", code: "PXCLI1241", package: "@prisx/prismatix-web-player", version: "0.1.0"};
  const source = {...common, phase: "add-source", source: "release", location, totalBytes: 20_000_000, message: "Taking … from the GitHub Release"};
  const download = (bytes: number, done = false, total: number | null = 20_000_000) =>
    ({...common, phase: "add-download", source: "release", location, current: bytes, bytes, ...(total === null ? {} : {total}), done, message: "Downloading …"});
  const readable = {severity: "information", code: "PXCLI1241", message: "Downloading prisx-prismatix-web-player-0.1.0.tgz from the release"};
  assert.equal(installStep(source), "release");
  assert.deepEqual(currentInstallStep([{record: source}]), {step: "release", bytes: 20_000_000});
  assert.equal(installFraction(currentInstallStep([{record: source}])), null, "nothing has arrived yet: no fraction");
  assert.equal(currentInstallStep([{record: source}, {record: readable}])!.step, "release", "the readable record beside it says less");
  const halfway = currentInstallStep([{record: source}, {record: readable}, {record: download(0)}, {record: download(10_000_000)}]);
  assert.deepEqual(halfway, {step: "release", bytes: 20_000_000, received: 10_000_000});
  assert.equal(installFraction(halfway), 0.5);
  // A server that states no size: the size the source record gave, else no fraction (the bar shows activity).
  assert.equal(installFraction(currentInstallStep([{record: source}, {record: download(5_000_000, false, null)}])), 0.25);
  const unsized = {...source, totalBytes: undefined};
  assert.equal(installFraction(currentInstallStep([{record: unsized}, {record: download(5_000_000, false, null)}])), null);
  // Arrived: it is being installed now.
  assert.equal(currentInstallStep([{record: source}, {record: download(20_000_000, true)}])!.step, "install");
  // The npm registry (the package manager downloads; no byte counts) and the Studio's own packages.
  assert.deepEqual(currentInstallStep([{record: {...source, source: "registry", location: "https://registry.npmjs.org/", totalBytes: undefined}}]), {step: "registry", bytes: null});
  const runtime = {...source, code: "PXCLI1274", platform: "linux-x64", source: "local", location: "C:/S/engine/packages/prisx-prismatix-native-linux-x64-0.1.0.tgz", totalBytes: 9_000_000};
  assert.deepEqual(currentInstallStep([{record: runtime}]), {step: "local", bytes: 9_000_000});
  // Another command's progress record is not an install's.
  assert.equal(installStep({...source, code: "PXCLI1505"}), null);
});

test("a failed install says why in a few words", () => {
  // What the installed app printed for `add web-player` (npm E404) and `add platform` (not on the registry).
  const npm404 = installText({
    diagnostics: [{message: "add failed", details: "Error: npm install -D --save-exact @prisx/prismatix-web-player@0.1.0-rc.1 failed (exit 1)"}],
    lines: [{text: "npm error code E404"}, {text: "npm error 404 Not Found - GET https://registry.npmjs.org/@prisx%2fprismatix-web-player - Not found"}],
    error: null,
  });
  assert.equal(installCause(npm404), "notPublished");
  assert.equal(installCause("TypeError: fetch failed"), "offline");
  assert.equal(installCause("Error: EPERM: operation not permitted, rename"), "permission");
  assert.equal(installCause("Error: ENOSPC: no space left on device, write"), "disk");
  assert.equal(installCause("Error: something new"), "unknown");

  // The engine's own words (package-sources.ts PackageUnavailable): every source tried, then advice.
  const release = "https://github.com/PrisX/PrismatiXEngine/releases/download/v0.1.0-rc.2";
  const missing = "@prisx/prismatix-web-player@0.1.0-rc.2 was not found. @prisx/prismatix-web-player@0.1.0-rc.2 is not on the npm registry https://registry.npmjs.org/. "
    + `${release} has no prisx-prismatix-web-player-0.1.0-rc.2.tgz. Pass --from <tarball or folder>.`;
  assert.equal(installCause(missing), "notPublished");
  const offline = "@prisx/prismatix-web-player@0.1.0-rc.2 was not found. The npm registry https://registry.npmjs.org/ could not be reached (getaddrinfo ENOTFOUND). "
    + `${release} could not be reached (fetch failed). Pass --from <tarball or folder>.`;
  assert.equal(installCause(offline), "offline");
  // One reachable source said it has no such package: the package is missing, not the network.
  const half = "x was not found. The npm registry https://registry.npmjs.org/ could not be reached (ETIMEDOUT). "
    + `${release} has no prisx-prismatix-web-player-0.1.0-rc.2.tgz.`;
  assert.equal(installCause(half), "notPublished");
  assert.equal(installCause(`prisx-prismatix-web-player-0.1.0-rc.2.tgz from ${release} does not match its SHA256SUMS (ab, listed cd); nothing was installed`), "integrity");
  assert.equal(installCause("https://x/y.tgz does not match the integrity sha512-abc the registry lists; nothing was installed"), "integrity");
});

test("a project with its own package manager settings is refused, and the Studio names the files", () => {
  const refusal = "C:/P has its own package manager settings (.npmrc, .pnpmfile.cjs, pnpm-workspace.yaml (configDependencies or pnpmfile)), "
    + "which pnpm would follow: they can point it at another registry or run code from the project. Review them, then add the package "
    + "yourself with `pnpm add -D @prisx/prismatix-web-player@0.1.0-rc.2` in the project folder.";
  // The refusal wins even though its text mentions a registry.
  assert.equal(installCause(refusal), "settings");
  assert.deepEqual(refusedSettings(refusal), [".npmrc", ".pnpmfile.cjs", "pnpm-workspace.yaml"]);
  assert.deepEqual(refusedSettings("C:/P has its own package manager settings (.npmrc), which npm would follow"), [".npmrc"]);
  assert.deepEqual(refusedSettings("Error: something new"), []);
});
