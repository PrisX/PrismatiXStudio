// Files a native extension needs from the game's maker (src/lib/extensions/
// user-files.ts): read from a manifest, looked for where the CLI looks
// (resolveNativeUserFiles in the engine's extension-native.ts), checked
// against `sha256s`, and where a supplied file goes. Run: pnpm test

import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {
  acceptsDigest, checkUserFiles, environmentFolders, hostNativePlatform, joinPath, platformOrder, sha256Hex, supplyDestination,
  userFileCandidates, userFileProblems, userFileRequirements, type UserFileHost,
} from "../../src/lib/extensions/user-files.ts";

const root = "C:/Games/demo";
const rel = "Extensions/owenliu0924/live2d-cubism/live2d-cubism.pxextension";
const accepted = "d883c00d114fdf6cef61f439feb23e02d000fdf683e092803010470b80dfaf09";

/** The shape of the Live2D extension's manifest, with an allow list on Windows. */
const live2d = {
  id: "live2d-cubism",
  native: {
    abi: 1,
    services: ["live2d.core.load"],
    libraries: {
      "linux-x64": {path: "native/linux-x64/libpx_live2d.so", userFiles: [{name: "libLive2DCubismCore.so", hint: "From live2d.com."}]},
      "win32-x64": {path: "native/win32-x64/px_live2d.dll", userFiles: [{name: "Live2DCubismCore.dll", hint: "Core/dll/windows/x86_64.", sha256s: [accepted.toUpperCase()]}]},
      "android-arm64": {path: "native/android-arm64/libpx_live2d.so", userFiles: [{name: "libLive2DCubismCore.so"}]},
    },
  },
};

/** A disk of `files` (path -> SHA-256); folders are not files. */
function disk(files: Record<string, string>, folders: string[] = []): UserFileHost & {hashed: string[]} {
  const hashed: string[] = [];
  return {
    hashed,
    isFile: async (path) => path in files && !folders.includes(path),
    sha256: async (path) => {
      hashed.push(path);
      return files[path]!;
    },
  };
}

test("requirements come from every platform's userFiles, in platform order", () => {
  const requirements = userFileRequirements(rel, live2d);
  assert.deepEqual(requirements.map((item) => `${item.platform}/${item.name}`),
    ["win32-x64/Live2DCubismCore.dll", "linux-x64/libLive2DCubismCore.so", "android-arm64/libLive2DCubismCore.so"]);
  assert.equal(requirements[0]!.extension, "live2d-cubism");
  assert.equal(requirements[0]!.manifest, rel);
  assert.equal(requirements[0]!.hint, "Core/dll/windows/x86_64.");
  // The allow list compares lowercase hex, as the CLI's digests are.
  assert.deepEqual(requirements[0]!.sha256s, [accepted]);
  assert.equal(requirements[2]!.hint, undefined);
  assert.equal(requirements[2]!.sha256s, undefined);
});

test("manifests without native user files, or malformed ones, need nothing", () => {
  assert.deepEqual(userFileRequirements(rel, {id: "plain", entry: "index.js"}), []);
  assert.deepEqual(userFileRequirements(rel, null), []);
  assert.deepEqual(userFileRequirements(rel, {native: {libraries: {"win32-x64": {userFiles: [{name: "a.dll"}]}}}}), [], "no id");
  assert.deepEqual(userFileRequirements(rel, {id: "x", native: {libraries: {
    "win32-x64": {userFiles: [{name: "../evil.dll"}, {name: 3}, {name: "ok.dll", sha256s: []}]},
    "web": {userFiles: [{name: "web.dll"}]},
  }}}).map((item) => [item.name, item.sha256s]), [["ok.dll", undefined]]);
});

test("candidates follow the CLI's order: environment folders, then NativeUserFiles, each by id, platform, name", () => {
  const candidates = userFileCandidates(root, {extension: "owner/live2d", platform: "win32-x64", name: "Core.dll"}, ["D:/vendor"]);
  assert.deepEqual(candidates.map((item) => `${item.origin} ${item.path}`), [
    "environment D:/vendor/owner/live2d/win32-x64/Core.dll",
    "environment D:/vendor/win32-x64/Core.dll",
    "environment D:/vendor/Core.dll",
    "project C:/Games/demo/NativeUserFiles/owner/live2d/win32-x64/Core.dll",
    "project C:/Games/demo/NativeUserFiles/win32-x64/Core.dll",
    "project C:/Games/demo/NativeUserFiles/Core.dll",
  ]);
});

test("environment folders drop blanks and resolve relative ones against the project", () => {
  assert.deepEqual(environmentFolders(root, ["D:\\vendor\\", " ", "", "../shared/./native", "/opt/px"]),
    ["D:/vendor", "C:/Games/shared/native", "/opt/px"]);
  assert.equal(joinPath("C:/a/b", "..", "c", "./d.dll"), "C:/a/c/d.dll");
});

test("the first file found is the one checked; a later match does not stand in for a wrong version", async () => {
  const requirements = userFileRequirements(rel, live2d);
  const host = disk({
    "C:/Games/demo/NativeUserFiles/live2d-cubism/win32-x64/Live2DCubismCore.dll": "0".repeat(64),
    "C:/Games/demo/NativeUserFiles/win32-x64/Live2DCubismCore.dll": accepted,
    "C:/Games/demo/NativeUserFiles/libLive2DCubismCore.so": "f".repeat(64),
  });
  const checks = await checkUserFiles(root, requirements, [], host);
  assert.deepEqual(checks[0]!.status, {state: "mismatch", origin: "project", sha256: "0".repeat(64),
    path: "C:/Games/demo/NativeUserFiles/live2d-cubism/win32-x64/Live2DCubismCore.dll"});
  // Without sha256s any file of that name counts, and nothing is hashed for it; the flat layout serves every platform.
  assert.deepEqual(checks[1]!.status, {state: "found", origin: "project", path: "C:/Games/demo/NativeUserFiles/libLive2DCubismCore.so"});
  assert.deepEqual(checks[2]!.status, checks[1]!.status);
  assert.deepEqual(host.hashed, ["C:/Games/demo/NativeUserFiles/live2d-cubism/win32-x64/Live2DCubismCore.dll"]);
});

test("an accepted file is found, a folder of that name is not a file, and an environment folder comes first", async () => {
  const [windows] = userFileRequirements(rel, live2d);
  const project = "C:/Games/demo/NativeUserFiles/win32-x64/Live2DCubismCore.dll";
  let [check] = await checkUserFiles(root, [windows!], [], disk({[project]: accepted}));
  assert.deepEqual(check!.status, {state: "found", origin: "project", path: project});

  [check] = await checkUserFiles(root, [windows!], [], disk({[project]: accepted}, [project]));
  assert.deepEqual(check!.status, {state: "missing"});

  [check] = await checkUserFiles(root, [windows!], ["D:/vendor"], disk({[project]: accepted, "D:/vendor/Live2DCubismCore.dll": accepted}));
  assert.deepEqual(check!.status, {state: "found", origin: "environment", path: "D:/vendor/Live2DCubismCore.dll"});
});

test("problems are the missing or rejected files of the platforms being built", async () => {
  const checks = await checkUserFiles(root, userFileRequirements(rel, live2d), [],
    disk({"C:/Games/demo/NativeUserFiles/win32-x64/Live2DCubismCore.dll": accepted}));
  assert.deepEqual(userFileProblems(checks, ["win32-x64"]), []);
  assert.deepEqual(userFileProblems(checks, ["win32-x64", "linux-x64"]).map((item) => item.platform), ["linux-x64"]);
  assert.deepEqual(userFileProblems(checks, ["darwin-arm64"]), []);
});

test("a supplied file goes to NativeUserFiles/<platform>/<name>, or replaces the project file packing found", async () => {
  const [windows] = userFileRequirements(rel, live2d);
  const missing = {...windows!, status: {state: "missing" as const}};
  assert.deepEqual(supplyDestination(root, missing), {path: "C:/Games/demo/NativeUserFiles/win32-x64/Live2DCubismCore.dll"});
  const nested = "C:/Games/demo/NativeUserFiles/live2d-cubism/win32-x64/Live2DCubismCore.dll";
  assert.deepEqual(supplyDestination(root, {...windows!, status: {state: "mismatch", origin: "project", path: nested, sha256: "0".repeat(64)}}), {path: nested});
  // A project copy would never be used while an environment folder holds one.
  assert.deepEqual(supplyDestination(root, {...windows!, status: {state: "mismatch", origin: "environment", path: "D:/vendor/Live2DCubismCore.dll", sha256: "0".repeat(64)}}),
    {blockedBy: "D:/vendor/Live2DCubismCore.dll"});
});

test("digests are checked against the allow list, and computed like the CLI's", async () => {
  const [windows, linux] = userFileRequirements(rel, live2d);
  assert.equal(acceptsDigest(windows!, accepted.toUpperCase()), true);
  assert.equal(acceptsDigest(windows!, "1".repeat(64)), false);
  assert.equal(acceptsDigest(linux!, "1".repeat(64)), true);
  const bytes = new TextEncoder().encode("Cubism Core");
  assert.equal(await sha256Hex(bytes), createHash("sha256").update(bytes).digest("hex"));
  assert.equal(await sha256Hex(bytes.buffer), createHash("sha256").update(bytes).digest("hex"));
});

test("this computer's platform comes first; Windows and Linux need no arch from an older bridge", () => {
  assert.equal(hostNativePlatform("win32", "x64"), "win32-x64");
  assert.equal(hostNativePlatform("win32", undefined), "win32-x64");
  assert.equal(hostNativePlatform("darwin", "arm64"), "darwin-arm64");
  assert.equal(hostNativePlatform("darwin", undefined), null);
  assert.equal(hostNativePlatform("linux", "arm64"), null);
  assert.deepEqual(platformOrder(["android-arm64", "linux-x64", "win32-x64", "linux-x64"], "linux-x64"), ["linux-x64", "win32-x64", "android-arm64"]);
  assert.deepEqual(platformOrder(["android-arm64", "win32-x64"], "darwin-arm64"), ["win32-x64", "android-arm64"]);
});
