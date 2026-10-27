// Builds a large synthetic PrismatiX project for measuring the Studio: a copy
// of a small project (default: ../PrismatiXStudio-sandbox/first-light) grown
// to hundreds of scenes in a story index, each a few hundred lines with
// variables, labels, choices and cross-scene jumps, plus thousands of assets.
//
//   node scripts/make-bench-project.mjs <out-dir> [--from <project>] [--scenes 300] [--lines 400] [--assets 3000]
//
// The output is deterministic. Every third scene keeps its save identities in
// a sidecar, written with the engine's Authoring SDK (PRISMATIX_ENGINE_ROOT,
// default ../PrismatiXEngine). The copy drops the source's pinned CLI, so the
// CLI and the Studio use that engine too.

import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const out = argv.find((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--"));
if (!out) {
  console.error("usage: node scripts/make-bench-project.mjs <out-dir> [--from <project>] [--scenes 300] [--lines 400] [--assets 3000]");
  process.exit(1);
}
const from = option("from", path.resolve(import.meta.dirname, "..", "..", "PrismatiXStudio-sandbox", "first-light"));
const sceneCount = Number(option("scenes", 300));
const lineCount = Number(option("lines", 400));
const assetCount = Number(option("assets", 3000));
const engine = process.env.PRISMATIX_ENGINE_ROOT ?? path.resolve(import.meta.dirname, "..", "..", "PrismatiXEngine");
const sdk = await import(pathToFileURL(path.join(engine, "packages", "authoring-sdk", "dist", "src", "index.js")).href);

rmSync(out, {recursive: true, force: true});
const skip = new Set(["node_modules", ".prismatix", "dist", ".git", ".prismatix-studio"]);
cpSync(from, out, {recursive: true, filter: (source) => !skip.has(path.basename(source))});
const packageFile = path.join(out, "package.json");
if (existsSync(packageFile)) {
  const pkg = JSON.parse(readFileSync(packageFile, "utf8"));
  delete pkg.devDependencies;
  writeFileSync(packageFile, `${JSON.stringify(pkg, null, 2)}
`);
}
rmSync(path.join(out, "package-lock.json"), {force: true});

// Assets: copies of the starter images in folders of 100, under the storyAssets root.
const images = readdirSync(path.join(from, "Assets")).filter((name) => /\.(png|jpe?g)$/iu.test(name));
for (let at = 0; at < assetCount; at += 1) {
  const folder = path.join(out, "Assets", "gen", `set-${String(Math.floor(at / 100)).padStart(2, "0")}`);
  if (at % 100 === 0) mkdirSync(folder, {recursive: true});
  const image = images[at % images.length];
  cpSync(path.join(from, "Assets", image), path.join(folder, `img-${String(at).padStart(4, "0")}${path.extname(image)}`));
}

// Scenes.
const manifestFile = path.join(out, "prismatix.json");
const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
const locale = manifest.defaultLocale ?? "zh-TW";
const sceneId = (n) => `s${String(n).padStart(3, "0")}`;
const lines = [
  "窗外的天空正在變色。今天想去哪裡呢？",
  "你好，我是小光。這是你的第一個故事。",
  "風從海那邊吹過來，帶著一點鹽的味道。",
  "我們把燈關掉，等第一顆星亮起。",
  "那就從「很久很久以前」開始。",
  "啊，等等！我還沒想好主角的名字。",
  "下一句，就交給你來寫吧。",
  "雨停了，街道的燈一盞一盞亮起來。",
];
const faces = ["smile", "happy", "talk", "surprised"];
const backgrounds = ["room-dusk", "room-night", "hill-dusk"];

function scene(n) {
  const out = [];
  if (n % 3 === 0) out.push("; @prismatix-ids");
  out.push(`; Scene ${n} (generated for benchmarks)`);
  out.push("[var affection=0]");
  out.push(`[var ${sceneId(n)}_seen=false]`);
  out.push("*start");
  let part = 0;
  let speaker = false;
  while (out.length < lineCount - 6) {
    const k = out.length;
    if (k % 40 === 0) {
      part += 1;
      out.push("", `*part${part}`);
      speaker = false;
      continue;
    }
    switch (k % 23) {
      case 0: out.push(`[bg ${backgrounds[k % backgrounds.length]}]`); break;
      case 5: out.push(`[show guide ${faces[k % faces.length]} center]`); break;
      case 7: out.push("@guide"); speaker = true; break;
      case 11: out.push(`@guide[${faces[(k + 1) % faces.length]}] ${lines[k % lines.length]}`); break;
      case 13: out.push(`[set ${sceneId(n)}_seen=true]`); break;
      case 17:
        out.push("", "[if affection > 2]", lines[(k + 3) % lines.length], "[else]", lines[(k + 4) % lines.length], "[endif]");
        speaker = false;
        break;
      case 19:
        if (part > 0) {
          out.push("", "[choice]", `- ${lines[k % lines.length].slice(0, 6)} -> part${part}`, `- 下一幕 -> scene=${sceneId((n + 1) % sceneCount)}`, "[endchoice]");
          speaker = false;
        } else out.push(lines[k % lines.length]);
        break;
      default:
        out.push(speaker ? lines[k % lines.length] : `${lines[k % lines.length]}`);
    }
  }
  out.push("", "*finish", "[set affection=1]", n === sceneCount - 1 ? "[end]" : "[jump scene=next]", "");
  return out.join("\n");
}

const storyDir = path.join(out, "Story", locale);
mkdirSync(storyDir, {recursive: true});
const scenes = [];
for (let n = 0; n < sceneCount; n += 1) {
  const source = scene(n);
  const file = path.join(storyDir, `${sceneId(n)}.pxstory`);
  writeFileSync(file, source);
  if (sdk.storyRequiresIdentityMap(source)) {
    const synced = sdk.synchronizeStoryIdentityMap(source, {entries: [], format: "PrismatiXStoryIdentityMap", schemaRevision: 1},
      {path: `Story/${locale}/${sceneId(n)}.pxstory`, renew: true});
    if (!synced.valid) throw new Error(`${sceneId(n)}: ${JSON.stringify(synced.diagnostics.slice(0, 3))}`);
    writeFileSync(`${file}.pxids.json`, sdk.serializeStoryIdentityMap(synced.map));
  }
  scenes.push({id: sceneId(n), title: `Scene ${n}`, sources: {[locale]: `Story/${locale}/${sceneId(n)}.pxstory`}});
}
const chapters = [];
for (let c = 0; c * 10 < sceneCount; c += 1)
  chapters.push({id: `chapter-${c + 1}`, title: `Chapter ${c + 1}`, scenes: scenes.slice(c * 10, c * 10 + 10).map((item) => item.id)});
writeFileSync(path.join(out, "Story", "story.pxindex"), `${JSON.stringify({
  format: "PrismatiXStoryIndex", schemaRevision: 1, id: "bench-main", entryScene: scenes[0].id, chapters, scenes,
}, null, 2)}\n`);
// The starter's single scene is no longer the story.
for (const name of ["main.pxstory", "main.pxstory.pxids.json"]) if (existsSync(path.join(out, "Story", name))) rmSync(path.join(out, "Story", name));
manifest.storyIndex = "Story/story.pxindex";
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`${out}: ${sceneCount} scenes x ${lineCount} lines, ${assetCount} assets`);
