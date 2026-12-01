// Every button that shows only an icon has a name a screen reader can say
// (aria-label, aria-labelledby or title; IconButton requires its label), in
// the shell and the Story workspace. The sources are parsed (Vite's own
// parser) and each button-like element whose content is icons only, with no
// text and no name, is reported with its line.
// Run: pnpm test

import assert from "node:assert/strict";
import {readdirSync, readFileSync, statSync} from "node:fs";
import {createRequire} from "node:module";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {nextTrapIndex} from "../../src/lib/focus-trap.ts";

const root = path.resolve(import.meta.dirname, "../..");
const scanned = ["src/components/shell", "src/workspaces/story"];

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    return statSync(file).isDirectory() ? files(file) : name.endsWith(".tsx") ? [file] : [];
  });
}

// Vite's parser (rolldown, oxc): resolved through Vite, which depends on it.
const vite = createRequire(path.join(root, "package.json")).resolve("vite");
const {parseAst} = await import(pathToFileURL(createRequire(vite).resolve("rolldown/parseAst")).href) as {parseAst(code: string, options: {lang: string}): Node};

type Node = {type: string; start: number; end: number; [key: string]: unknown};

/** Elements that are buttons: what Tab stops at and a screen reader announces as one. */
const buttonTags = new Set(["button", "Button", "DropdownMenuTrigger", "PopoverTrigger", "TooltipTrigger", "ContextMenuTrigger", "DialogTrigger", "SheetTrigger", "CollapsibleTrigger"]);
const nameAttributes = new Set(["aria-label", "aria-labelledby", "title"]);

const tagName = (element: Node): string => {
  const name = (element.openingElement as Node).name as Node;
  return name.type === "JSXIdentifier" ? String(name.name) : name.type === "JSXMemberExpression" ? String((name.property as Node).name) : "";
};

type Content = "text" | "icon" | "none";
const merge = (a: Content, b: Content): Content => (a === "text" || b === "text" ? "text" : a === "icon" || b === "icon" ? "icon" : "none");

function contentOf(node: Node | null | undefined, icons: ReadonlySet<string>): Content {
  if (!node) return "none";
  switch (node.type) {
    case "JSXText":
      return String(node.value).trim() === "" ? "none" : "text";
    case "JSXEmptyExpression":
      return "none";
    case "JSXExpressionContainer":
      return contentOf(node.expression as Node, icons);
    case "JSXFragment":
      return (node.children as Node[]).reduce<Content>((all, child) => merge(all, contentOf(child, icons)), "none");
    case "JSXElement": {
      const name = tagName(node);
      if (icons.has(name)) return "icon";
      const children = node.children as Node[];
      // A component without children (a shortcut hint, a pill) may draw text: counted as text.
      if (children.length === 0) return /^[A-Z]/u.test(name) ? "text" : "none";
      return children.reduce<Content>((all, child) => merge(all, contentOf(child, icons)), "none");
    }
    case "ConditionalExpression":
      return merge(contentOf(node.consequent as Node, icons), contentOf(node.alternate as Node, icons));
    case "LogicalExpression":
      return contentOf(node.right as Node, icons);
    case "ParenthesizedExpression":
      return contentOf(node.expression as Node, icons);
    case "Literal":
      return node.value === null || node.value === false || node.value === true || node.value === "" ? "none" : "text";
    default:
      // A call (t("…")), a name, a template: text.
      return "text";
  }
}

function walk(node: unknown, visit: (node: Node) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  const value = node as Node;
  if (typeof value.type === "string") visit(value);
  for (const key of Object.keys(value)) if (key !== "type" && key !== "start" && key !== "end") walk(value[key], visit);
}

export function unnamedIconButtons(source: string, file: string): string[] {
  const ast = parseAst(source, {lang: "tsx"});
  const icons = new Set<string>(["Icon"]);
  walk(ast, (node) => {
    if (node.type === "ImportDeclaration" && (node.source as Node).value === "lucide-react")
      for (const specifier of node.specifiers as Node[]) icons.add(String((specifier.local as Node).name));
  });
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
  const hits: string[] = [];
  walk(ast, (node) => {
    if (node.type !== "JSXElement" || !buttonTags.has(tagName(node))) return;
    const attributes = (node.openingElement as Node).attributes as Node[];
    // asChild: the child is the button, checked on its own; a spread may carry the name.
    if (attributes.some((attribute) => attribute.type === "JSXSpreadAttribute" || nameAttributes.has(String((attribute.name as Node | undefined)?.name)) || (attribute.name as Node | undefined)?.name === "asChild")) return;
    const content = (node.children as Node[]).reduce<Content>((all, child) => merge(all, contentOf(child, icons)), "none");
    if (content !== "text") hits.push(`${file}:${lineOf(node.start)} <${tagName(node)}> has no text and no name`);
  });
  return hits;
}

test("every icon-only button in the shell and Story has an accessible name", () => {
  const hits = scanned.flatMap((directory) => files(path.join(root, directory)))
    .flatMap((file) => unnamedIconButtons(readFileSync(file, "utf8"), path.relative(root, file).replaceAll("\\", "/")));
  assert.deepEqual(hits, []);
});

test("the check itself: an icon-only button is caught, a named or labelled one is not", () => {
  const source = `import {X, Plus} from "lucide-react";
const a = <button type="button"><X /></button>;
const b = <button type="button" aria-label="Close"><X /></button>;
const c = <button type="button"><Plus /> {t("add")}</button>;
const d = <button type="button">{busy ? <X /> : <Plus />}</button>;
const e = <PopoverTrigger className="x"><span><X /></span></PopoverTrigger>;
const f = <PopoverTrigger asChild><IconButton icon={X} label="Close" /></PopoverTrigger>;`;
  const hits = unnamedIconButtons(source, "sample.tsx");
  assert.deepEqual(hits.map((hit) => Number(hit.split(":")[1]!.split(" ")[0])), [2, 5, 6]);
});

test("the scene list over the rail keeps Tab inside: it wraps at both ends and enters from outside", () => {
  assert.equal(nextTrapIndex(4, 3, false), 0, "Tab on the last control goes to the first");
  assert.equal(nextTrapIndex(4, 0, true), 3, "Shift+Tab on the first goes to the last");
  assert.equal(nextTrapIndex(4, 1, false), null, "in between, the browser moves on its own");
  assert.equal(nextTrapIndex(4, -1, false), 0, "from outside, into the first");
  assert.equal(nextTrapIndex(4, -1, true), 3);
  assert.equal(nextTrapIndex(0, -1, false), null);
  const workspace = readFileSync(path.join(root, "src/workspaces/story/StoryWorkspace.tsx"), "utf8");
  assert.match(workspace, /useFocusTrap\(overlayRef, overlayShown,/u, "the overlay is trapped while shown");
  assert.match(workspace, /ref=\{overlayRef\}\s+role="dialog"/u);
});

test("the project menu says what it is, not only the project's name", () => {
  const titleBar = readFileSync(path.join(root, "src/components/shell/TitleBar.tsx"), "utf8");
  assert.match(titleBar, /data-help="project-menu"[^>]*aria-label=/u);
});
