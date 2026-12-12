// Ship → 上線 (src/lib/ship/publish.ts): the command lines of `prismatix
// publish web` and its try, how its JSON is read (the size as a bar, the
// warnings with itch.io's limits, the try's address, the step it is at), and
// every problem of the web version worded in the four languages.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import "../support/project-env.ts";
import {publishWebArgs, servedPortMove, serveArgs, serveUrl, sizeParts, webResultOf, webStep, webWarnings} from "../../src/lib/ship/publish.ts";
import type {Task} from "../../src/lib/ship/tasks.ts";
import type {CliRecord} from "../../src/lib/host/bridge.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

const task = (partial: Partial<Task>): Task => ({
  key: "k", args: [], processId: null, status: "success", startedAt: 0, endedAt: 1, exitCode: 0, lines: [], diagnostics: [], progress: null,
  result: null, stdout: "", error: null, ...partial,
});
const line = (record: CliRecord) => ({stream: "stderr" as const, text: JSON.stringify(record), at: 0, record});

const MiB = 1024 ** 2;
// As publish web --json answers (docs/publishing.md "For editors: the JSON").
const webResult = {
  published: false, target: "web", output: "C:\\game\\dist\\web", built: true, zip: "C:\\game\\dist\\starter-web.zip", zipBytes: 40 * MiB,
  title: "Starter", gameId: "starter", renderer: "webgl2", files: 112, bytes: 84 * MiB, runtimeBytes: 4 * MiB, videoRenditionBytes: 0,
  content: {fonts: {bytes: 20 * MiB, share: 0.5}, video: {bytes: 0, share: 0}, audio: {bytes: 10 * MiB, share: 0.25}, images: {bytes: 10 * MiB, share: 0.25}, other: {bytes: 0, share: 0}},
  largestContent: [{path: "Content/Fonts/NotoSansTC.ttf", bytes: 20 * MiB}], largestFiles: [], notices: {ok: true, files: 5, missing: []},
  hosts: {itch: {ok: false, problems: [{code: "PXCLI1825", message: "The web build has 1200 files; itch.io takes at most 1000 in an HTML5 game (the game data is 1190 pieces of 1 MiB)", hint: "Make the game smaller"}]},
    staticHost: {ok: true, notes: []}},
  warnings: [{code: "PXCLI1824", message: "Fonts are 20.0 MiB, 50% of the game (largest: Content/Fonts/NotoSansTC.ttf 20.0 MiB)", hint: "Players download them before the first line."}],
};

test("publish web and its try: the project, this computer's web settings, and the exact folder served as it is", () => {
  assert.deepEqual(publishWebArgs("C:/game", ["--web-renderer", "webgpu"]), ["publish", "web", "--project", "C:/game", "--web-renderer", "webgpu", "--json"]);
  assert.deepEqual(serveArgs("C:/game", "C:/game/dist/web"), ["publish", "web", "--project", "C:/game", "--from", "C:/game/dist/web", "--no-zip", "--serve", "--json"]);
  // 8080 refused: any free port.
  assert.deepEqual(serveArgs("C:/game", "C:/game/dist/web", 0).slice(-3), ["--port", "0", "--json"]);
});

test("the web version's result: paths as the Studio writes them, the size as a bar that adds up, warnings with itch.io's refusals", () => {
  const result = webResultOf(webResult)!;
  assert.equal(result.output, "C:/game/dist/web");
  assert.equal(result.zip, "C:/game/dist/starter-web.zip");
  const parts = sizeParts(result);
  assert.deepEqual(parts.map((part) => part.kind), ["player", "fonts", "images", "audio"]);
  assert.equal(parts.reduce((sum, part) => sum + part.bytes, 0), result.bytes);
  assert.equal(parts.find((part) => part.kind === "fonts")!.bytes, 40 * MiB);
  // Movies count the copies browsers play too; a game with no content index is all "other".
  const movies = sizeParts({...result, videoRenditionBytes: 6 * MiB, content: {...result.content, video: {bytes: 1, share: 0.5}, fonts: {bytes: 0, share: 0}}});
  assert.ok(movies.find((part) => part.kind === "video")!.bytes > 6 * MiB);
  assert.deepEqual(sizeParts({...result, content: {fonts: {bytes: 0, share: 0}, video: {bytes: 0, share: 0}, audio: {bytes: 0, share: 0}, images: {bytes: 0, share: 0}, other: {bytes: 0, share: 0}}})
    .map((part) => part.kind), ["player", "other"]);
  assert.deepEqual(webWarnings(result).map((record) => record.code), ["PXCLI1824", "PXCLI1825"]);
  assert.equal(webResultOf({published: true}), null);
});

test("where a running publish is: building, checking, zipping (with how far), serving at an address", () => {
  const running = (record: CliRecord) => task({status: "running", lines: [line(record)], progress: {phase: String(record.phase ?? ""), current: record.current as number, total: record.total as number, message: ""}});
  assert.deepEqual(webStep(running({event: "progress", code: "PXCLI1820", phase: "web-build"})), {step: "build"});
  assert.deepEqual(webStep(running({event: "progress", code: "PXCLI1822", phase: "web-zip", current: 5, total: 10})), {step: "zip", current: 5, total: 10});
  assert.equal(webStep(task({status: "success"})), null);
  assert.equal(serveUrl(running({event: "progress", code: "PXCLI1823", phase: "serve", url: "http://127.0.0.1:8080/"})), "http://127.0.0.1:8080/");
  // Another port than the one asked (engine c3e3be03): which, and why, so the author knows saves stay behind.
  const moved = running({event: "progress", code: "PXCLI1823", phase: "serve", url: "http://127.0.0.1:53124/", requestedPort: 8080,
    portProblem: "port 8080 may not be used here (Windows reserves some port ranges for Hyper-V, WSL and Docker; ports below 1024 need administrator rights elsewhere)"});
  assert.deepEqual(servedPortMove(moved), {requested: 8080, port: 53124, problem: "reserved"});
  assert.equal(servedPortMove(running({phase: "serve", url: "http://127.0.0.1:9/", requestedPort: 8080, portProblem: "port 8080 is in use by another program"}))?.problem, "inUse");
  assert.equal(servedPortMove(running({event: "progress", code: "PXCLI1823", phase: "serve", url: "http://127.0.0.1:8080/"})), null);
  // A server that stopped serves nothing.
  assert.equal(serveUrl(task({status: "cancelled", lines: [line({phase: "serve", url: "http://127.0.0.1:8080/"})]})), null);
});

// Every problem `publish web` reports, as the engine writes it (packages/cli/src/web-publish.ts, commands/publish.ts).
const problems: CliRecord[] = [
  {code: "PXCLI1824", message: "Warning: Fonts are 18.2 MiB, 31% of the game (largest: Content/Fonts/NotoSansTC-Regular.ttf 9.1 MiB)", hint: "Players download them before the first line. Keep one weight per language"},
  {code: "PXCLI1824", message: "Movies are 120.0 MiB of the web build: 60.0 MiB as packed and 60.0 MiB again as the H.264 copies browsers play", hint: "Encode the movies"},
  {code: "PXCLI1825", message: "index.html is not at the root of the web build", hint: "Publish the folder prismatix publish web writes, as it is"},
  {code: "PXCLI1825", message: "The web build has 1200 files; itch.io takes at most 1000 in an HTML5 game (the game data is 1190 pieces of 1 MiB)", hint: "Make the game smaller"},
  {code: "PXCLI1825", message: "The web build is 612.0 MiB; itch.io takes at most 500.0 MiB for an HTML5 game. Largest content: a 1 MiB", hint: "Shrink what is heaviest"},
  {code: "PXCLI1825", message: "_data/movie.bin is 250.0 MiB; itch.io takes no single file over 200.0 MiB", hint: "Make that file smaller before packing"},
  {code: "PXCLI1826", message: "Warning: The Web Player's notices have no copy of the engine's licence (Notices/LICENSE)", hint: "Use the released @prisx/prismatix-web-player"},
  {code: "PXCLI1827", message: "The web version lacks licences or notices it must carry: Notices/SDL/LICENSE.txt, RuntimeSource.tar.gz", hint: "Export it again"},
  {code: "PXCLI1828", message: "The web version could not be served on port 8080", hint: "Error: listen EACCES"},
  // Engine c3e3be03: why, and a --port the author chose that fails.
  {code: "PXCLI1828", message: "The web version could not be served: port 9000 is in use by another program", hint: "Give another port with --port, 0 for any free one, or leave --port out to let PrismatiX pick one"},
  {code: "PXCLI1828", message: "The web version could not be served: port 8080 may not be used here (Windows reserves some port ranges for Hyper-V, WSL and Docker; ports below 1024 need administrator rights elsewhere), and no free port was given either (port 0 could not be used (boom))", hint: "Give a free port with --port"},
  {code: "PXCLI1828", message: "The web version could not be served: 127.0.0.1:8080 is not available on this computer", hint: "Give a free port with --port"},
];

test("every problem of the web version is worded in the four languages, with what to do", () => {
  for (const record of problems) {
    for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const) {
      const worded = wordDiagnostic({...record, severity: "warning"} as CliRecord, locale);
      assert.ok(worded, `${record.code} ${record.message} (${locale})`);
      assert.ok(worded.hint, `${record.code} has a hint (${locale})`);
      if (locale === "zh-TW") assert.ok(!/\b(?:Fonts|Movies|The web)\b/u.test(worded.message), worded.message);
    }
  }
  assert.match(wordDiagnostic(problems[0]!, "zh-TW")!.message, /18\.2 MB.*31%/u);
  const port = (index: number) => wordDiagnostic(problems[index]!, "en")!;
  assert.match(port(9).message, /9000/u);
  assert.match(port(10).message, /8080.*reserved/u);
  assert.match(port(10).hint!, /Hyper-V/u);
  assert.match(port(11).message, /8080/u);
});
