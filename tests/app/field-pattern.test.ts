// The field pattern (src/components/studio/info-tip.tsx, fields.tsx,
// form-bits.tsx): a setting shows its label and an info mark; its
// explanation is not on screen but stays one step away, and screen readers
// get it through aria-describedby on the control. The JSON key shows only
// with Preferences → Show setting keys, and is in the explanation anyway.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {createElement} from "react";

// Untyped on purpose: these props are checked by the components' own types in src/.
const h = createElement as unknown as (type: unknown, props?: Record<string, unknown> | null) => ReturnType<typeof createElement>;
import {renderToStaticMarkup} from "react-dom/server";

const {Field, TextInput, SwitchInput, NumberInput, Picker} = await import("../../src/components/studio/fields.tsx");
const {Row} = await import("../../src/components/studio/form-bits.tsx");
const {Segmented} = await import("../../src/components/studio/primitives.tsx");
const {setPref} = await import("../../src/lib/prefs.ts");

/** The element with `id` in the markup, and its text. */
function textOf(html: string, id: string): string | null {
  const match = new RegExp(`<[a-z]+ id="${id.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}"[^>]*>([\\s\\S]*?)</[a-z]+>`, "u").exec(html);
  return match ? match[1]!.replace(/<[^>]+>/gu, "") : null;
}

function describedBy(html: string, tag: string): string[] {
  const element = new RegExp(`<${tag}\\b[^>]*aria-describedby="([^"]+)"`, "u").exec(html);
  return element ? element[1]!.split(" ") : [];
}

const noop = () => undefined;

test("a Field's hint is hidden from view, behind an info mark, and describes the control", () => {
  const html = renderToStaticMarkup(h(Field, {label: "Opacity", hint: "How see-through the layer is.", children: h(TextInput, {value: "1", onCommit: noop})}));
  const ids = describedBy(html, "input");
  assert.equal(ids.length, 1, "the input is described");
  assert.equal(textOf(html, ids[0]!), "How see-through the layer is.");
  assert.match(html, new RegExp(`id="${ids[0]}" hidden`), "the text is in the page but not on screen");
  assert.match(html, /data-info-tip=""/u, "a visible info mark opens it");
  assert.match(html, /aria-label="[^"]*Opacity[^"]*"/u, "the mark says what it explains");
});

test("a Field without a hint adds no description and no mark", () => {
  const html = renderToStaticMarkup(h(Field, {label: "Name", children: h(TextInput, {value: "", onCommit: noop})}));
  assert.deepEqual(describedBy(html, "input"), []);
  assert.doesNotMatch(html, /data-info-tip/u);
});

test("every kind of control picks up the label and the description", () => {
  const controls = [
    h(TextInput, {value: "", onCommit: noop}),
    h(NumberInput, {value: 1, onCommit: noop}),
    h(SwitchInput, {value: true, onCommit: noop}),
    h(Picker, {value: undefined, options: [], onCommit: noop}),
    h(Segmented, {value: "a", options: [{value: "a", label: "A"}], onChange: noop}),
  ];
  for (const control of controls) {
    const html = renderToStaticMarkup(h(Field, {label: "Label", hint: "Why", children: control}));
    const described = /aria-describedby="([^"]+)"[^>]*>/u.exec(html.replace(/<button[^>]*data-info-tip[^>]*>/u, ""));
    assert.ok(described, `${String((control.type as {name?: string}).name ?? control.type)} is described`);
    assert.equal(textOf(html, described[1]!), "Why");
    const labelled = /aria-labelledby="([^"]+)"/u.exec(html);
    assert.ok(labelled, "and labelled");
    assert.equal(textOf(html, labelled[1]!), "Label");
  }
});

test("a settings Row keeps the explanation and the JSON key in the info mark, the key on screen only when asked", async () => {
  await setPref("showSettingKeys", undefined);
  const hidden = renderToStaticMarkup(h(Row, {label: "Content version", settingKey: "contentVersion", hint: "Marks which story a save came from.", children: h(TextInput, {value: "", onCommit: noop})}));
  const ids = describedBy(hidden, "input");
  assert.equal(textOf(hidden, ids[0]!), "Marks which story a save came from. (contentVersion)", "the key is still findable");
  // The row's data-setting attribute (How do I…? points at it) is not on screen; the text is what must not show the key.
  assert.match(hidden, /data-setting="contentVersion"/u);
  assert.doesNotMatch(hidden.replace(new RegExp(`<span id="${ids[0]}" hidden="">[^<]*</span>`, "u"), "").replace(/ data-setting="[^"]*"/gu, ""), /contentVersion/u, "no key on screen by default");

  await setPref("showSettingKeys", true);
  const shown = renderToStaticMarkup(h(Row, {label: "Content version", settingKey: "contentVersion", hint: "Marks which story a save came from.", children: h(TextInput, {value: "", onCommit: noop})}));
  assert.match(shown, /<code[^>]*>contentVersion<\/code>/u, "the key beside the label");
  await setPref("showSettingKeys", undefined);
});

test("a caution (what a change would break) waits for editing; a warning about the value is always shown", () => {
  const calm = renderToStaticMarkup(h(Row, {label: "Project ID", hint: "Saves use it.", caution: "Changing it after release breaks saves.", children: h(TextInput, {value: "game", onCommit: noop})}));
  assert.doesNotMatch(calm.replace(/<span id="[^"]+" hidden="">[\s\S]*?<\/span>/u, ""), /breaks saves/u, "not on screen while the value is left alone");
  assert.match(calm, /hidden="">Saves use it\. Changing it after release breaks saves\.</u, "but always in the explanation");

  const invalid = renderToStaticMarkup(h(Row, {label: "Project ID", warning: "Starts with a letter.", caution: "Changing it after release breaks saves.", children: h(TextInput, {value: "-", onCommit: noop})}));
  assert.match(invalid, /role="alert"[^>]*>[\s\S]*Starts with a letter\./u);
});
