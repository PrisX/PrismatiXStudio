// Number conditions survive the engine: a screen the Studio writes with
// visibleWhen/enabledWhen comparisons (a number, another variable, an item's
// catalogue field) compiles through `prismatix ui compile` without
// diagnostics, the engine keeps them as compare bindings (engine 81876838),
// and the Studio reads them back as the same conditions.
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
import {importCanonical} from "../../src/lib/screens/import.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cliEntry = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(cliEntry) ? "the engine's CLI is not built" : false;

let root = "";
after(async () => {
  const {stopCliWorkers} = await import("../../bridge/cli-workers.ts");
  const {stopScreenWorkers} = await import("../../bridge/screen-workers.ts");
  await stopCliWorkers();
  await stopScreenWorkers();
  // A folder of plain files (no node_modules, no links): safe to remove.
  if (root) await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
});

test("comparisons on numbers compile in the engine and read back as the same conditions", {skip}, async () => {
  root = await mkdtemp(path.join(tmpdir(), "studio-conditions-"));
  await mkdir(path.join(root, "Content", "UI"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "cond", id: "77777777-7777-4777-8777-777777777778", defaultLocale: "en-US", resolution: {width: 1280, height: 720}}));
  const file = path.join(root, "Content", "UI", "Hud.tsx");
  await writeFile(file, `import {Button, Group, ItemsList, Scene, Text} from "@prisx/prismatix-authoring-sdk";

export default (
  <Scene name="Hud" width={1280} height={720}>
    <Group name="Root" fill>
      <Text name="Coins" position={[10, 10]} size={[200, 40]} text="Rich" visibleWhen="vars.coins > 0" />
      <Button name="Buy" position={[10, 60]} size={[200, 40]} text="Buy" enabledWhen="vars.coins >= vars.price" />
      <ItemsList name="Bag" position={[10, 110]} size={[400, 400]} items={{path: "vars.bag.items", key: "key"}}>
        <Group name="Row" size={[400, 40]}>
          <Text name="Dear" position={[0, 0]} size={[200, 40]} text="Dear" visibleWhen="item.fields.price >= 100" />
        </Group>
      </ItemsList>
    </Group>
  </Scene>
);
`);
  trustProject(root, "bundled");
  const {methods} = await import("../../bridge/methods-screens.ts");
  const compiled = await (methods["screens.compile"] as (params: object, context: object) => Promise<{
    document: unknown; diagnostics: {severity: string; code: string; message: string}[]; seeds?: unknown; documentIdentity?: unknown;
  }>)({projectRoot: root, path: file}, {emit: () => {}});
  assert.deepEqual(compiled.diagnostics.filter((item) => item.severity !== "info"), [], JSON.stringify(compiled.diagnostics));
  assert.ok(compiled.document);

  const doc = importCanonical(compiled.document as never, {seeds: compiled.seeds as never, documentIdentity: compiled.documentIdentity as never}).document;
  const props: Record<string, Record<string, unknown>> = {};
  const visit = (nodes: typeof doc.nodes) => nodes.forEach((node) => {
    props[String(node.props.name)] = node.props;
    visit(node.children);
  });
  visit(doc.nodes);
  assert.equal(props.Coins?.visibleWhen, "vars.coins > 0");
  assert.equal(props.Buy?.enabledWhen, "vars.coins >= vars.price");
  assert.equal(props.Dear?.visibleWhen, "item.fields.price >= 100");
});
