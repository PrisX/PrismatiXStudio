// The Studio's screen preview compiles a TSX screen through the engine's
// permission-limited path (`prismatix ui compile --json`, bridge/screen-cli.ts),
// with the real engine: the document, each node's source line and own seed
// and the document's authored identity come back; a screen that reaches for
// Node (node:fs) is refused, never run with the bridge's access; an
// unchanged screen answers from the cache and an edited one is compiled
// again; the type check on request is `--typecheck-only`; the trust gate
// stays in front.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT. Skipped otherwise.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {ownSeed} from "../../bridge/screen-cli.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cliEntry = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(cliEntry) ? "the engine's CLI is not built" : false;

type Compiled = {document: {name?: string} | null; sources: Record<number, {line: number}>; seeds?: string[];
  diagnostics: {severity: string; code: string; message: string; line?: number}[]; elapsedMs: number};

let root = "";
after(async () => {
  const {stopCliWorkers} = await import("../../bridge/cli-workers.ts");
  const {stopScreenWorkers} = await import("../../bridge/screen-workers.ts");
  await stopCliWorkers();
  await stopScreenWorkers();
  // A folder of plain files (no node_modules, no links): safe to remove.
  if (root) await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
});

test("a node's own seed is the last step of the CLI's seed path", () => {
  assert.equal(ownSeed("root/9:TitleRoot#0/8:Backdrop#0"), "Backdrop");
  assert.equal(ownSeed("root/4:Root#0"), "Root");
  assert.equal(ownSeed("root/5:a/b#c#1"), "a/b#c", "a seed may hold / and #");
  assert.equal(ownSeed(undefined), undefined);
});

test("screens.compile runs a screen through prismatix ui compile, refuses Node access and caches unchanged screens", {skip}, async () => {
  root = await mkdtemp(path.join(tmpdir(), "studio-ui-cli-"));
  await mkdir(path.join(root, "Content", "UI"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "ui", id: "77777777-7777-4777-8777-777777777777", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720}}));
  const ok = path.join(root, "Content", "UI", "Ok.tsx");
  const bad = path.join(root, "Content", "UI", "Bad.tsx");
  const screen = (name: string) => `import {ColorRect, Group, Scene} from "@prisx/prismatix-authoring-sdk";\n\nexport default (\n  <Scene name="${name}" width={1280} height={720}>\n    <Group name="Root" fill>\n      <ColorRect name="Back" fill color="#000000FF" />\n    </Group>\n  </Scene>\n);\n`;
  await writeFile(ok, screen("Ok"));
  await writeFile(bad, `import {Group, Scene} from "@prisx/prismatix-authoring-sdk";\ndeclare const require: (name: string) => {readFileSync(file: string, encoding: string): string};\nconst secret = require("node:fs").readFileSync("${path.join(root, "prismatix.json").replaceAll("\\", "/")}", "utf8");\nexport default <Scene name={secret.slice(0, 5)} width={1280} height={720}><Group name="Root" fill /></Scene>;\n`);
  const {methods} = await import("../../bridge/methods-screens.ts");
  const compile = (file: string) => (methods["screens.compile"] as (params: object, context: object) => Promise<Compiled>)({projectRoot: root, path: file}, {emit: () => {}});

  // Not trusted yet: nothing runs.
  await assert.rejects(compile(ok), (error: {code?: string}) => error.code === "untrusted");
  trustProject(root, "bundled");

  const first = await compile(ok);
  assert.deepEqual(first.diagnostics, []);
  assert.equal(first.document?.name, "Ok");
  assert.deepEqual(first.seeds, ["Root", "Back"]);
  assert.deepEqual(Object.values(first.sources).map((source) => source.line), [5, 6], "each node's JSX line");

  const refused = await compile(bad);
  assert.equal(refused.document, null);
  assert.ok(refused.diagnostics.some((item) => item.code === "PXCLIJSX1004"), JSON.stringify(refused.diagnostics));

  const again = await compile(ok);
  assert.equal(again.document?.name, "Ok");
  assert.ok(again.elapsedMs < first.elapsedMs, `cached (${again.elapsedMs} ms after ${first.elapsedMs} ms)`);
  await writeFile(ok, screen("Edited"));
  const edited = await compile(ok);
  assert.equal(edited.document?.name, "Edited", "an edited screen is compiled again");

  // The document's own identity as the root writes it: an authored UUID is kept, an id is the seed.
  const withId = (id: string) => `import {Group, Scene} from "@prisx/prismatix-authoring-sdk";

export default (
  <Scene id="${id}" name="Named" width={1280} height={720}>
    <Group name="Root" fill />
  </Scene>
);
`;
  const uuid = path.join(root, "Content", "UI", "Uuid.tsx");
  const named = path.join(root, "Content", "UI", "Named.tsx");
  await writeFile(uuid, withId("1A2B3C4D-1111-4222-8333-444455556666"));
  await writeFile(named, withId("title-main"));
  assert.deepEqual((await compile(uuid) as Compiled & {documentIdentity?: object}).documentIdentity, {id: "1a2b3c4d-1111-4222-8333-444455556666"});
  assert.deepEqual((await compile(named) as Compiled & {documentIdentity?: object}).documentIdentity, {stableId: "title-main"});

  // Drawing runs the screen without TypeScript's check; the check on request runs nothing and reports it.
  const typed = path.join(root, "Content", "UI", "Typed.tsx");
  await writeFile(typed, `import {Group, Scene} from "@prisx/prismatix-authoring-sdk";
const width: number = "wide";
export default <Scene name="Typed" width={1280} height={720}><Group name="Root" fill /></Scene>;
`);
  const drawn = await compile(typed);
  assert.equal(drawn.document?.name, "Typed");
  assert.ok(!drawn.diagnostics.some((item) => item.code.startsWith("TS")), JSON.stringify(drawn.diagnostics));
  const checked = await (methods["screens.compile"] as (params: object, context: object) => Promise<Compiled>)({projectRoot: root, path: typed, check: true}, {emit: () => {}});
  assert.equal(checked.document?.name, "Typed");
  assert.ok(checked.diagnostics.some((item) => item.code === "TS2322" && item.line === 2), JSON.stringify(checked.diagnostics));
});
