// Draws the preset library's ornament images (window frames, name plates,
// button skins, slider parts, seals, icons, paper and night textures) from
// the SVG in washi.mjs, pastel.mjs and nocturne.mjs.
//
//   node src/lib/library/assets/draw/draw.mjs [style...] [--out <folder>]
//
// Writes skins/<Style>/<file> beside this folder (or under --out). JPEG
// backdrops are converted with Python's Pillow when it is installed and kept
// as PNG otherwise.

import {execFileSync} from "node:child_process";
import {mkdirSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {openBrowser} from "./render.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outRoot = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : path.resolve(here, "..", "skins");
const wanted = args.filter((arg, index) => !arg.startsWith("--") && index !== outIndex + 1);
const styles = {washi: "Washi", pastel: "Pastel", nocturne: "Nocturne"};

const browser = await openBrowser();
try {
  for (const [id, folder] of Object.entries(styles)) {
    if (wanted.length > 0 && !wanted.includes(id)) continue;
    const drawings = (await import(`./${id}.mjs`)).default;
    const target = path.join(outRoot, folder);
    mkdirSync(target, {recursive: true});
    for (const drawing of drawings) {
      const png = await browser.render(drawing.svg, drawing.width, drawing.height);
      const file = path.join(target, drawing.file);
      if (drawing.jpg) {
        const temporary = `${file}.tmp.png`;
        writeFileSync(temporary, png);
        try {
          execFileSync("python", ["-I", "-c", "import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert('RGB').save(sys.argv[2], quality=84, optimize=True, progressive=True)", temporary, file]);
        } finally {
          rmSync(temporary, {force: true});
        }
      } else {
        writeFileSync(file, png);
        // Textured images (paper grain) shrink tenfold as 256-colour PNGs.
        if (png.length > 150_000) {
          try {
            execFileSync("python", ["-I", "-c", "import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG).save(sys.argv[1], optimize=True)", file]);
          } catch {
            // Pillow missing: keep the full-colour image.
          }
        }
      }
      console.log(`${folder}/${drawing.file}  ${drawing.width}x${drawing.height}`);
    }
  }
} finally {
  await browser.close();
}
