// Opening a Story file that cannot be read (a scene whose file is gone):
// the editor shows its "cannot open" state instead of crashing. The load
// error arrives after the first render, so BlockEditor calls every hook
// before it returns early (React: "Rendered fewer hooks than expected"), and
// the error belongs to the file it is about (src/lib/story/document.ts), so
// opening another scene next does not show it, nor change the hooks again.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {loadErrorFor} from "../../src/lib/story/document.ts";

test("a load error is shown only for the file it is about", () => {
  const failure = {path: "/p/Story/gone.pxstory", message: "not found"};
  assert.equal(loadErrorFor(failure, "/p/Story/gone.pxstory"), "not found");
  assert.equal(loadErrorFor(failure, "/p/Story/main.pxstory"), null, "the next scene opens without it");
  assert.equal(loadErrorFor(failure, null), null);
  assert.equal(loadErrorFor(null, "/p/Story/main.pxstory"), null);
});

test("BlockEditor calls no hook after its early return for a file that cannot be read", () => {
  const source = readFileSync(new URL("../../src/workspaces/story/BlockEditor.tsx", import.meta.url), "utf8");
  const start = source.indexOf("export function BlockEditor(");
  assert.ok(start >= 0);
  // The component's body ends where the next top-level function starts.
  const end = source.indexOf("\nfunction ", start);
  const body = source.slice(start, end < 0 ? undefined : end);
  const early = body.indexOf("  if (error) {");
  assert.ok(early > 0, "the early return is there");
  const after = body.slice(early);
  // Hooks inside the JSX's own callbacks would be inside nested functions; a hook at the top level reads `  const x = useY(`.
  const hooks = [...after.matchAll(/^ {2}(?:const [^=]+= )?(use[A-Z]\w*)\(/gmu)].map((match) => match[1]);
  assert.deepEqual(hooks, [], `hooks after the early return: ${hooks.join(", ")}`);
});
