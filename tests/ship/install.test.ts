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
  carriedVersion, currentInstallStep, installCause, installSize, installStep, installText, packTarballName,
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
