// Installing the Web Player and other platforms' runtimes (src/lib/ship/
// install.ts). The installed-app test found both failing (nothing of engine
// 0.1.0-rc.1 is on npm) under a generic "打包遊戲時出了問題" with npm's raw
// output: a failed install now says what failed and why in a few words, and
// the command lines carry the Studio's packages folder once the engine's
// `prismatix add` takes one (`--from <folder>`, planned; off for rc.1).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {addTakesFolder, installCause, installText, platformInstallArgs, webPlayerInstallArgs} from "../../src/lib/ship/install.ts";

test("the engine of this Studio is not told about the packages folder yet", () => {
  assert.equal(addTakesFolder, false);
  assert.deepEqual(webPlayerInstallArgs("C:/P", "C:/S/engine/packages"), ["add", "web-player", "--project", "C:/P", "--json"]);
  assert.deepEqual(platformInstallArgs("C:/P", "linux-x64", "C:/S/engine/packages"), ["add", "platform", "linux-x64", "--project", "C:/P", "--json"]);
});

test("the seam: once the engine takes a folder, the Studio's packages folder goes with every install", () => {
  assert.deepEqual(webPlayerInstallArgs("C:/P", "C:/S/engine/packages", true), ["add", "web-player", "--project", "C:/P", "--from", "C:/S/engine/packages", "--json"]);
  assert.deepEqual(platformInstallArgs("C:/P", "darwin-arm64", "C:/S/engine/packages", true),
    ["add", "platform", "darwin-arm64", "--project", "C:/P", "--from", "C:/S/engine/packages", "--json"]);
  // A development run carries no packages: the engine resolves them itself.
  assert.deepEqual(webPlayerInstallArgs("C:/P", null, true), ["add", "web-player", "--project", "C:/P", "--json"]);
});

test("a failed install says why in a few words", () => {
  // What the installed app printed for `add web-player` (npm E404) and `add platform` (not on the registry).
  const npm404 = installText({
    diagnostics: [{message: "add failed", details: "Error: npm install -D --save-exact @prismatix/web-player@0.1.0-rc.1 failed (exit 1)"}],
    lines: [{text: "npm error code E404"}, {text: "npm error 404 Not Found - GET https://registry.npmjs.org/@prismatix%2fweb-player - Not found"}],
    error: null,
  });
  assert.equal(installCause(npm404), "notPublished");
  assert.equal(installCause("Error: @prismatix/native-linux-x64@0.1.0-rc.1 is not on https://registry.npmjs.org/; it is published with each release"), "notPublished");
  assert.equal(installCause("npm error code ENOTFOUND\nnpm error network request to https://registry.npmjs.org failed"), "offline");
  assert.equal(installCause("TypeError: fetch failed"), "offline");
  assert.equal(installCause("https://x/y.tgz does not match the integrity sha512-abc the registry lists; nothing was installed"), "integrity");
  assert.equal(installCause("Error: EPERM: operation not permitted, rename"), "permission");
  assert.equal(installCause("Error: ENOSPC: no space left on device, write"), "disk");
  assert.equal(installCause("Error: something new"), "unknown");
});
