// Builds the preview subset of the library's serif font:
//
//   src/lib/library/assets/fonts/NotoSerifTC-Bold.ttf        10 MB, copied whole into a project
//   src/lib/library/assets/fonts/NotoSerifTC-Bold.preview.woff2   the glyphs the previews draw
//
// The Library dialog draws about seventy presets live; fetching the whole
// font for that is 10 MB. Previews load the subset instead (components/library/
// assets.ts); applying a preset still copies the full font. The subset holds
// printable ASCII, CJK punctuation, and every other character that appears in
// the library's presets and the screen editor's sample data, in both languages.
// A character outside it (a game's own title, say) shows in the system font
// in the preview only.
//
// Run by `pnpm dev` and `pnpm build` (a no-op while the subset is newer than
// its inputs) or by hand: `pnpm subset-fonts [--force]`. The output is
// generated and not committed.

import {readdir, readFile, stat, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import subsetFont from "subset-font";
import {previewText} from "./font-glyphs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fonts = path.join(root, "src", "lib", "library", "assets", "fonts");
const sources = [path.join(root, "src", "lib", "library"), path.join(root, "src", "lib", "screens", "mock.ts")];
const jobs = [{input: "NotoSerifTC-Bold.ttf", output: "NotoSerifTC-Bold.preview.woff2"}];

/** The text-bearing files of the library and the editor's sample data. */
async function textFiles() {
  const files = [];
  for (const source of sources) {
    if ((await stat(source)).isDirectory()) {
      for (const name of await readdir(source)) if (name.endsWith(".ts")) files.push(path.join(source, name));
    } else {
      files.push(source);
    }
  }
  return files;
}

const force = process.argv.includes("--force");
const quiet = process.argv.includes("--quiet");
const log = (message) => quiet || console.log(message);

const files = await textFiles();
const newestInput = async (input) => Math.max(...await Promise.all([input, ...files, fileURLToPath(import.meta.url)].map(async (file) => (await stat(file)).mtimeMs)));

for (const job of jobs) {
  const input = path.join(fonts, job.input);
  const output = path.join(fonts, job.output);
  const built = await stat(output).then((info) => info.mtimeMs, () => 0);
  if (!force && built > await newestInput(input)) {
    log(`${job.output}: up to date`);
    continue;
  }
  const text = previewText(await Promise.all(files.map((file) => readFile(file, "utf8"))));
  const subset = await subsetFont(await readFile(input), text, {targetFormat: "woff2"});
  await writeFile(output, subset);
  log(`${job.output}: ${[...text].length} characters, ${(subset.length / 1024).toFixed(0)} KB (from ${((await stat(input)).size / 1048576).toFixed(1)} MB)`);
}
