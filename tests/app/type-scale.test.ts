// The type scale (src/styles/globals.css): nothing in the Studio is smaller
// than 12px, and sizes come only from the tokens, so a stray small size
// cannot come back. Game content drawn at the game's own scale (the stage,
// screen designs, library previews) sizes its text from the game and is
// left out.
// Run: pnpm test

import assert from "node:assert/strict";
import {readdirSync, readFileSync, statSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const src = path.join(root, "src");
const tokenFile = path.join(src, "styles", "globals.css");
/** Draws the game itself (its sizes are the game's, scaled to the preview). */
const gameDrawing = [
  "src/components/stage/",
  "src/components/preview/",
  "src/lib/screens/",
  "src/lib/library/",
  "src/workspaces/screens/render.tsx",
  "src/workspaces/cast/NameStyle.tsx",
];

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    return statSync(file).isDirectory() ? files(file) : /\.(tsx?|css)$/u.test(name) ? [file] : [];
  });
}

const rel = (file: string) => path.relative(root, file).replaceAll("\\", "/");
const sources = files(src).filter((file) => file !== tokenFile);
const studioSources = sources.filter((file) => !gameDrawing.some((prefix) => rel(file).startsWith(prefix)));

function findAll(list: string[], pattern: RegExp, keep: (match: RegExpExecArray) => boolean = () => true): string[] {
  const hits: string[] = [];
  for (const file of list) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))) {
      if (keep(match)) hits.push(`${rel(file)}:${text.slice(0, match.index).split("\n").length}: ${match[0]}`);
    }
  }
  return hits;
}

const px = (value: string, unit: string) => Number(value) * (unit === "rem" ? 16 : 1);

test("the tokens: 12px is the floor, 14px the default, 16px for what the author writes", () => {
  const css = readFileSync(tokenFile, "utf8");
  assert.match(css, /--text-\*: initial;/u, "Tailwind's own sizes are reset, so only these exist");
  const sizes = new Map([...css.matchAll(/--text-([\w-]+): ([\d.]+)rem;/gu)].map((match) => [match[1]!, Number(match[2]) * 16]));
  for (const [name, size] of sizes) assert.ok(size >= 12, `--text-${name} is ${size}px`);
  assert.equal(sizes.get("meta"), 12);
  assert.equal(sizes.get("xs"), 13);
  assert.equal(sizes.get("sm"), 14);
  assert.ok((sizes.get("prose") ?? 0) >= 15, "writing surfaces are 15–16px");
  assert.equal(sizes.has("2xs"), false, "text-2xs is gone");
  assert.match(css, /body \{\s*@apply[^;]*\btext-sm\b/u, "the default UI text is text-sm (14px)");
});

test("no text-2xs anywhere", () => {
  assert.deepEqual(findAll(sources, /(?<![\w-])text-2xs(?![\w-])/u), []);
});

test("no raw font-size classes (text-[11px], text-[0.7rem]): sizes come from the tokens", () => {
  // Arbitrary sizes in px or rem; a colour such as text-[#fff] or text-[var(--x)] is fine.
  assert.deepEqual(findAll(sources, /(?<![\w-])text-\[[\d.]+(px|rem)\]/u), []);
  // A size relative to the text around it (a ruby reading, a variable in a line) stays at
  // three quarters or more: on the 16px writing surface that is 12px.
  assert.deepEqual(findAll(sources, /(?<![\w-])text-\[([\d.]+)em\]/u, (match) => Number(match[1]) < 0.75), []);
});

test("no font size under 12px in styles written in script or CSS", () => {
  const hits = [
    ...findAll(studioSources, /fontSize:\s*["'`]?([\d.]+)(px|rem)["'`]?/u, (match) => px(match[1]!, match[2]!) < 12),
    ...findAll(studioSources, /font-size:\s*([\d.]+)(px|rem)/u, (match) => px(match[1]!, match[2]!) < 12),
    ...findAll(studioSources, /fontSize:\s*Math\.max\(\s*([\d.]+)\s*,/u, (match) => Number(match[1]) < 12),
  ];
  assert.deepEqual(hits, []);
});

test("the Story's writing surfaces use the prose size", () => {
  const line = readFileSync(path.join(src, "workspaces/story/LineEditor.tsx"), "utf8");
  assert.match(line, /export const proseClass = "[^"]*\btext-prose\b/u, "dialogue and narration");
  const source = readFileSync(path.join(src, "workspaces/story/pxstory-language.ts"), "utf8");
  assert.match(source, /"&": \{[^}]*fontSize: "var\(--text-prose\)"/u, "the source editor");
  const metrics = readFileSync(path.join(src, "lib/story/editor-view.ts"), "utf8");
  for (const match of metrics.matchAll(/leading: ([\d.]+)/gu)) assert.ok(Number(match[1]) >= 1.6, `line height ${match[1]} suits Chinese`);
});
