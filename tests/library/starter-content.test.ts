// The starter content a project made without the sample story gets
// (src/lib/library/starter-content.ts): the street background is copied only
// when something shows it, so a new project never starts with an unused
// picture (and the engine's "not used" warning). With the real engine over
// every New project option: tests/project/new-project-matrix.test.ts.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {addStarterContent, type StarterIo} from "../../src/lib/library/starter-content.ts";

const root = "/work/game";
const title = `import {Button, ColorRect, Group, Scene, Text, actions} from "@prisx/prismatix-authoring-sdk";\n\nexport default (\n  <Scene name="Title">\n      <ColorRect name="Backdrop" fill color="#101014" />\n  </Scene>\n);\n`;

function memoryIo(files: Record<string, string>, unreadable: readonly string[] = []) {
  const disk = new Map(Object.entries(files).map(([rel, text]) => [`${root}/${rel}`, text]));
  const copied: string[] = [];
  let synced = 0;
  let id = 0;
  const read = async (key: string) => {
    if (unreadable.includes(key)) throw new TypeError("Failed to fetch");
    return key;
  };
  const io: StarterIo = {
    read: async (path) => disk.get(path) ?? null,
    write: async (path, text) => void disk.set(path, text),
    writeBytes: async (path, bytes) => {
      copied.push(path.slice(root.length + 1));
      disk.set(path, `<${new TextDecoder().decode(bytes)}>`);
    },
    library: {
      bytes: async (key) => new TextEncoder().encode(await read(key)),
      text: async (key) => `# ${await read(key)}
`,
    },
    syncIds: async () => void (synced += 1),
    uuid: () => `id-${(id += 1)}`,
  };
  return {io, disk, copied, synced: () => synced, text: (rel: string) => disk.get(`${root}/${rel}`)};
}

const manifest = JSON.stringify({name: "Rain", defaultLocale: "zh-TW", resolution: {width: 1920, height: 1080},
  uiEntryPoints: {title: "Content/UI/Title.tsx"}, storyAssets: {bg: ["Assets"]}, assets: []});
const story = "; @prismatix-ids\n*start\n故事從這裡開始。\n[end]\n";

test("the first scene opens on the street with both characters, and the picture comes with it", async () => {
  const project = memoryIo({"prismatix.json": manifest, "Story/main.pxstory": story, "Content/UI/Title.tsx": title});
  await addStarterContent(root, {titleBackdrop: true}, project.io);
  assert.ok(project.copied.includes("Assets/Backgrounds/street.jpg"));
  assert.match(project.text("Story/main.pxstory")!, /^\*start\n\[bg street duration=1s\]\n\[show shirone normal left\]/mu);
  assert.match(project.text("Content/UI/Title.tsx")!, /<Image name="Backdrop" path="Assets\/Backgrounds\/street\.jpg"/u);
  const written = JSON.parse(project.text("prismatix.json")!) as {assets: {kind: string; source: string}[]; characters: {alias: string}[]};
  assert.ok(written.assets.some((asset) => asset.kind === "background" && asset.source === "Assets/Backgrounds/street.jpg"));
  assert.deepEqual(written.characters.map((character) => character.alias), ["shirone", "koharu"]);
  assert.equal(project.synced(), 1);
});

test("nothing that would show the street: no picture, no catalog entry, the characters still come", async () => {
  // No Story/main.pxstory to open on it, and a library look keeps its own title.
  const project = memoryIo({"prismatix.json": manifest, "Content/UI/Title.tsx": title});
  await addStarterContent(root, {titleBackdrop: false}, project.io);
  assert.deepEqual(project.copied.sort(), ["Assets/Characters/koharu/normal.png", "Assets/Characters/shirone/normal.png"]);
  const written = JSON.parse(project.text("prismatix.json")!) as {assets: {kind: string; source: string}[]; characters: {alias: string}[]};
  assert.equal(written.assets.some((asset) => asset.source.endsWith("street.jpg")), false);
  assert.equal(written.characters.length, 2);
  assert.equal(project.text("Content/UI/Title.tsx"), title);
  assert.doesNotMatch(project.text("ASSET_PROVENANCE.md")!, /backgrounds/u);
  assert.equal(project.synced(), 0);
});

test("a story that already opens on a background keeps it: the street shows only behind the title", async () => {
  const project = memoryIo({"prismatix.json": manifest, "Story/main.pxstory": "*start\n[bg rain]\n雨。\n[end]\n", "Content/UI/Title.tsx": title});
  await addStarterContent(root, {titleBackdrop: false}, project.io);
  assert.equal(project.copied.includes("Assets/Backgrounds/street.jpg"), false);
  assert.match(project.text("Story/main.pxstory")!, /^\*start\n\[bg rain\]\n\[show shirone/mu);
});

test("a library file that cannot be read leaves the project as create made it: no picture without a use", async () => {
  const files = {"prismatix.json": manifest, "Story/main.pxstory": story, "Content/UI/Title.tsx": title};
  for (const key of ["backgrounds/PROVENANCE.txt", "characters/PROVENANCE.txt", "backgrounds/street.jpg", "characters/koharu.png"]) {
    const project = memoryIo(files, [key]);
    await assert.rejects(addStarterContent(root, {titleBackdrop: true}, project.io), /Failed to fetch/u);
    assert.deepEqual(project.copied, [], key);
    assert.deepEqual([...project.disk.keys()].sort(), Object.keys(files).map((rel) => `${root}/${rel}`).sort(), key);
  }
});
