// demo-inspector: the Studio side of a Studio-only extension (schemaRevision 2).
//
// Studio runs this module in a sandboxed frame and calls activate(studio)
// (types: @prisx/prismatix-studio-sdk). It contributes:
//   - an inspector for the `demo.model` asset type (*.demo.json files), and
//   - the `poses` parameter options: the poses of the model a command names.
// It may only read project files (studio.permissions: ["project.read"]).

const style = `
:root {
  --bg: #ffffff; --panel: #fafafa; --fg: #171717; --muted: #666666; --faint: #8f8f8f;
  --border: #ebebeb; --chip: #f2f2f2; --key: #0068d6; --string: #297a3a; --number: #a35200; --literal: #c41562;
}
:root[data-theme="dark"] {
  --bg: #0a0a0a; --panel: #111111; --fg: #ededed; --muted: #a1a1a1; --faint: #707070;
  --border: #262626; --chip: #1a1a1a; --key: #52a8ff; --string: #62c073; --number: #ff9a3d; --literal: #f75f8f;
}
* { box-sizing: border-box; }
html, body { height: 100%; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 12px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
.inspector { height: 100%; overflow: auto; padding: 12px 14px 16px; }
.head { display: flex; align-items: baseline; gap: 8px; }
.name { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.path { color: var(--faint); font: 11px ui-monospace, "Cascadia Mono", Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; }
.chip { border: 1px solid var(--border); background: var(--chip); color: var(--muted); border-radius: 999px; padding: 0 8px; height: 20px; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; }
.swatch { width: 10px; height: 10px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(127,127,127,.35); }
h3 { margin: 14px 0 6px; font-size: 11px; font-weight: 500; color: var(--muted); text-transform: none; }
table { width: 100%; border-collapse: collapse; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
td, th { text-align: left; padding: 5px 8px; border-top: 1px solid var(--border); font-weight: 400; }
tr:first-child td, tr:first-child th { border-top: 0; }
th { color: var(--faint); font-size: 11px; background: var(--panel); }
.mono { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 11px; }
.dim { color: var(--faint); }
pre { margin: 0; padding: 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel); overflow: auto; font: 11px/1.55 ui-monospace, "Cascadia Mono", Consolas, monospace; }
.k { color: var(--key); } .s { color: var(--string); } .n { color: var(--number); } .l { color: var(--literal); }
.error { color: var(--literal); }
`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

/** Pretty JSON as DOM nodes (text only, never HTML from the file). */
function highlighted(value) {
  const pre = el("pre");
  const json = JSON.stringify(value, null, 2);
  const token = /("(?:\\.|[^"\\])*")(\s*:)?|\b(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b(true|false|null)\b/gu;
  let last = 0;
  for (const match of json.matchAll(token)) {
    pre.append(json.slice(last, match.index));
    if (match[1]) {
      pre.append(el("span", match[2] ? "k" : "s", match[1]));
      if (match[2]) pre.append(match[2]);
    } else if (match[3]) pre.append(el("span", "n", match[3]));
    else pre.append(el("span", "l", match[4]));
    last = match.index + match[0].length;
  }
  pre.append(json.slice(last));
  return pre;
}

function render(root, ctx, data) {
  const page = el("div", "inspector");
  const head = el("div", "head");
  head.append(el("span", "name", typeof data.name === "string" ? data.name : ctx.asset.name), el("span", "path", ctx.asset.path));
  page.append(head);

  const motions = data.motions && typeof data.motions === "object" ? Object.entries(data.motions) : [];
  const poses = Array.isArray(data.poses) ? data.poses : [];
  const chips = el("div", "chips");
  chips.append(el("span", "chip", `${motions.length} motion${motions.length === 1 ? "" : "s"}`), el("span", "chip", `${poses.length} pose${poses.length === 1 ? "" : "s"}`));
  for (const [part, color] of Object.entries(data.colors ?? {})) {
    if (typeof color !== "string") continue;
    const chip = el("span", "chip");
    const swatch = el("span", "swatch");
    swatch.style.background = color;
    chip.append(swatch, `${part} ${color}`);
    chips.append(chip);
  }
  page.append(chips);

  if (motions.length > 0) {
    page.append(el("h3", "", "Motions"));
    const table = el("table");
    const header = el("tr");
    header.append(el("th", "", "Key"), el("th", "", "File"), el("th", "", "Loop"));
    table.append(header);
    for (const [key, motion] of motions) {
      const row = el("tr");
      row.append(el("td", "mono", key), el("td", "mono dim", motion?.file ?? ""), el("td", "dim", motion?.loop ? "loop" : "once"));
      table.append(row);
    }
    page.append(table);
  }
  if (poses.length > 0) {
    page.append(el("h3", "", "Poses"));
    const table = el("table");
    for (const pose of poses) {
      const row = el("tr");
      row.append(el("td", "mono", typeof pose === "string" ? pose : pose?.id ?? ""), el("td", "dim", typeof pose === "string" ? "" : pose?.label ?? ""));
      table.append(row);
    }
    page.append(table);
  }
  page.append(el("h3", "", "JSON"), highlighted(data));
  root.replaceChildren(page);
}

let sheet = null;

export function activate(studio) {
  studio.inspectors.register("demo.model", {
    async mount(element, ctx) {
      // Colours follow :root[data-theme], which Studio keeps in step with its
      // own theme; ctx.theme and ctx.onThemeChange are there for code that draws.
      sheet ??= document.head.appendChild(el("style", "", style));
      try {
        render(element, ctx, JSON.parse(await ctx.readText(ctx.asset.path)));
      } catch (error) {
        element.replaceChildren(el("div", "inspector error", `Cannot read ${ctx.asset.name}: ${error.message}`));
      }
    },
    unmount() {
      sheet?.remove();
      sheet = null;
    },
  });

  studio.parameterOptions.register("poses", async (ctx) => {
    const model = ctx.parameters.model;
    if (typeof model !== "string" || model === "") return [];
    const data = JSON.parse(await ctx.readText(model));
    return (Array.isArray(data.poses) ? data.poses : []).map((pose) =>
      typeof pose === "string" ? pose : {value: String(pose.id), label: pose.label === undefined ? undefined : String(pose.label)});
  });
}
