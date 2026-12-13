// The Studio as an MCP server, end to end: a real Studio page (Vite dev
// server and dev bridge, in headless Edge or Chrome over the DevTools
// protocol) with a project open, and the official MCP client SDK connected
// to the running bridge as an assistant would be. The author turns the
// assistant on in Project > AI assistant; the client reads the context, adds
// a scene with a background, two characters, six lines and a choice with two
// branches, checks it, gets a frame from the engine, and walks the story;
// then the author reverts the whole request from the Studio. Screenshots of
// the panel, the "changed by AI" marks with Keep and Revert, and the frame.
//
//   node scripts/mcp-e2e.mjs <project-folder> <out-dir> [--url http://127.0.0.1:5181] [--settings <dir>]
// Needs the dev servers running (pnpm bridge, pnpm dev) with the settings
// folder the bridge uses (PRISMATIX_STUDIO_SETTINGS_DIR) and a trusted project.
// The page's stores are reached through the development hook lib/mcp/host.ts
// sets (window.__pxAssistantDev).

import {spawn} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {homedir, tmpdir} from "node:os";
import path from "node:path";
import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const positional = args.filter((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));
const project = positional[0];
const out = path.resolve(positional[1] ?? "mcp-e2e");
if (!project) {
  console.error("usage: node scripts/mcp-e2e.mjs <project-folder> <out-dir>");
  process.exit(2);
}
const base = option("url", "http://127.0.0.1:5181");
const settings = option("settings", process.env.PRISMATIX_STUDIO_SETTINGS_DIR || path.join(homedir(), ".prismatix-studio"));
mkdirSync(out, {recursive: true});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({name, ok: !!ok, ...(detail === undefined ? {} : {detail})});
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail === undefined ? "" : `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// The browser ---------------------------------------------------------------------------

const browsers = [process.env.PRISMATIX_BROWSER, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"].filter(Boolean);
const browser = browsers.find((candidate) => existsSync(candidate));
if (!browser) throw new Error("No Edge or Chrome found; set PRISMATIX_BROWSER");
const port = 9300 + Math.floor(Math.random() * 400);
const child = spawn(browser, ["--headless=new", "--hide-scrollbars", "--enable-unsafe-swiftshader", `--remote-debugging-port=${port}`,
  `--user-data-dir=${path.join(tmpdir(), `prismatix-mcp-e2e-${port}`)}`, "--window-size=1440,900", "about:blank"], {stdio: "ignore"});
let target;
for (let attempt = 0; attempt < 50 && !target; attempt += 1) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === "page");
  } catch {
    // Not listening yet.
  }
}
if (!target) throw new Error("The browser did not start");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, {once: true}));
let id = 0;
const pending = new Map();
const pageErrors = [];
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.method === "Runtime.exceptionThrown") pageErrors.push(message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  pending.set(id, resolve);
  socket.send(JSON.stringify({id, method, params}));
});
const evaluate = async (expression) => {
  const reply = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
  if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? "evaluate failed");
  return reply.result?.result?.value;
};
const waitFor = async (expression, timeoutMs = 30_000) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
};
const shot = async (name) => {
  await sleep(400);
  const reply = await send("Page.captureScreenshot", {format: "png"});
  const file = path.join(out, `${name}.png`);
  writeFileSync(file, Buffer.from(reply.result.data, "base64"));
  return file;
};
const click = (selector) => evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return false; element.click(); return true; })()`);

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});

try {
  // The author opens the project and turns the assistant on --------------------------------
  await send("Page.navigate", {url: `${base}/?project=${encodeURIComponent(project)}&ws=project&item=assistant`});
  check("the project opens on Project > AI assistant", await waitFor(`!!document.querySelector('[data-testid="assistant-section"]')`, 60_000));
  const switchOn = await evaluate(`(() => { const s = document.querySelector('[data-testid="assistant-section"] [role="switch"]'); if (!s) return false; if (s.getAttribute('aria-checked') !== 'true') s.click(); return true; })()`);
  check("the switch is there", switchOn);
  check("the assistant turns on and shows its setup", await waitFor(`!!document.querySelector('[data-testid="assistant-write-config"]')`, 15_000));
  const endpointFile = path.join(settings, "mcp-endpoint.json");
  await waitFor("true", 500);
  const endpoint = JSON.parse(readFileSync(endpointFile, "utf8"));
  check("the endpoint file names the bridge and a token", /^http:\/\/127\.0\.0\.1:\d+\/mcp$/u.test(endpoint.url) && endpoint.token.length >= 40, endpoint.url);

  // The assistant connects -------------------------------------------------------------------
  const client = new Client({name: "prismatix-e2e", version: "1.0.0"});
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint.url), {requestInit: {headers: {Authorization: `Bearer ${endpoint.token}`}}}));
  const json = (result) => result.structuredContent ?? JSON.parse(result.content.find((item) => item.type === "text")?.text ?? "null");
  const callTool = async (name, toolArgs = {}) => {
    const result = await client.callTool({name, arguments: toolArgs}, {timeout: 240_000});
    if (result.isError) throw new Error(`${name}: ${result.content.map((item) => item.text).join(" ")}`);
    return result;
  };
  const tools = await client.listTools();
  check("the client lists the tools", tools.tools.length >= 19, tools.tools.length);
  await waitFor(`!!document.querySelector('[data-testid="assistant-client"]')`, 10_000);
  const panel = await shot("01-assistant-panel");
  check("panel screenshot", true, panel);

  const context = json(await callTool("get_studio_context"));
  check("context names the project", context.project?.name === "McpGame" || !!context.project?.name, context.project);
  const structure = json(await callTool("get_project_structure", {include: ["scenes", "characters", "assets"]}));
  const characters = structure.characters ?? [];
  check("two characters with expressions", characters.length >= 2 && characters.every((item) => item.expressions.length > 0), characters.map((item) => item.alias));
  const background = (structure.assets ?? []).find((asset) => asset.kind === "image" && /Backgrounds\//u.test(asset.path));
  check("a background in the assets", !!background, background?.path);
  const bg = json(await callTool("list_commands", {command: "bg"}));
  check("the catalogue describes [bg]", bg.params?.some((param) => param.name === "asset" && param.kind === "asset"), bg.example);

  const sceneId = `mcp${Date.now().toString(36)}`;
  const mainFile = path.join(project, "Story", "main.pxstory");
  const mainOnDisk = existsSync(mainFile) ? readFileSync(mainFile, "utf8") : null;
  const created = json(await callTool("create_scene", {id: sceneId, title: "MCP scene"}));
  check("create_scene", created.scene === sceneId, created);
  const read = json(await callTool("read_story", {scene: sceneId}));
  const createdText = read.blocks.map((block) => block.source).join("\n");
  const [first, second] = characters;
  // A name the Story reads after @: the display name when this project's scenes use it.
  const speakerA = first.displayName.includes(" ") ? first.alias : first.displayName;
  const speakerB = second.displayName.includes(" ") ? second.alias : second.displayName;
  const assetName = path.basename(background.path).replace(/\.[^.]+$/u, "");
  const lastLine = read.lineCount ?? read.blocks.at(-1).endLine;
  const labelLine = read.blocks.find((block) => block.kind === "label")?.line ?? 1;
  const edit = json(await callTool("edit_story", {scene: sceneId, revision: read.revision, operations: [{op: "insert", after: labelLine, items: [
    {type: "command", name: "bg", args: {asset: assetName}},
    {type: "command", name: "show", args: {character: speakerA, expression: first.expressions[0].name, position: "left"}},
    {type: "command", name: "show", args: {character: speakerB, expression: second.expressions[0].name, position: "right"}},
    {type: "say", speaker: speakerA, text: "The street is quiet today."},
    {type: "say", speaker: speakerB, text: "Too quiet. Did everyone leave?"},
    {type: "narration", text: "A bell rings somewhere far away."},
    {type: "say", speaker: speakerA, text: "That is the bakery's bell."},
    {type: "say", speaker: speakerB, text: "Then the bread is out of the oven."},
    {type: "narration", text: "The two look at each other."},
    {type: "choice", options: [
      {text: "Run to the bakery", items: [{type: "say", speaker: speakerA, text: "Race you there!"}]},
      {text: "Walk slowly", items: [{type: "say", speaker: speakerB, text: "No need to hurry."}]},
    ]},
  ]}]}));
  check("edit_story writes the lines", edit.changed === true && edit.operations[0].lines?.length === 2, edit.operations);
  const errors = (edit.problems ?? []).filter((problem) => problem.severity === "error");
  check("the scene check finds no errors in it", errors.length === 0, errors);
  const after = json(await callTool("read_story", {scene: sceneId}));
  const kinds = after.blocks.map((block) => block.kind);
  check("the scene reads back: bg, two shows, six lines, a choice with two options",
    kinds.filter((kind) => kind === "say").length === 6 && kinds.filter((kind) => kind === "option").length === 2 && kinds.includes("choice") &&
    after.blocks.filter((block) => block.kind === "command" && block.command === "show").length === 2, kinds);
  const stale = await client.callTool({name: "edit_story", arguments: {scene: sceneId, revision: read.revision, operations: [{op: "delete", from: 1}]}});
  check("an edit with a stale revision is refused", stale.isError === true && /^conflict:/u.test(stale.content[0].text));
  // Wire the scene in: the game's first scene jumps to it, so the engine can reach its lines.
  const mainScene = (structure.scenes ?? []).find((scene) => scene.id !== sceneId)?.id ?? "main";
  const main = json(await callTool("read_story", {scene: mainScene}));
  const startLabel = main.blocks.find((block) => block.kind === "label");
  const wired = json(await callTool("edit_story", {scene: mainScene, revision: main.revision, operations: [{op: "insert", after: startLabel.line, items: [{type: "command", name: "jump", args: {scene: sceneId}}]}]}));
  check("the first scene jumps to the new one", wired.changed === true, wired.operations);
  const checked = json(await callTool("check_project", {scene: sceneId}));
  check("check_project on the scene", Array.isArray(checked.problems), checked.problems.length);
  const sayLine = after.blocks.find((block) => block.kind === "say").line;
  const frame = await callTool("render_frame", {scene: sceneId, line: sayLine, width: 960});
  const image = frame.content.find((item) => item.type === "image");
  check("render_frame returns a PNG", image?.mimeType === "image/png" && image.data.length > 1000, image ? `${image.data.length} base64 chars` : frame.content);
  check("the engine stopped on a line (the picture is checked by eye: 03-frame-from-mcp.png)", typeof json(frame).state === "string", json(frame));
  if (image) writeFileSync(path.join(out, "03-frame-from-mcp.png"), Buffer.from(image.data, "base64"));
  const walk = json(await callTool("walk_story", {scene: sceneId, maxPaths: 20}));
  check("walk_story walks both branches", walk.routes >= 2, {routes: walk.routes, endings: walk.endings.length, deadEnds: walk.deadEnds.length});

  // The author sees the marks -------------------------------------------------------------
  // Open the new scene in the Story editor (in the page: a reload would be another Studio session).
  await evaluate(`(() => { const dev = window.__pxAssistantDev; const scene = dev.useProject.getState().scenes.find((s) => s.id === ${JSON.stringify(sceneId)}); dev.useNav.getState().show({workspace: 'story', path: scene.path, line: 3}); return true; })()`);
  await waitFor(`!!document.querySelector('[data-story-surface]')`, 30_000);
  check("the Story editor marks the lines the assistant wrote", await waitFor(`document.querySelectorAll('[data-testid="ai-mark"]').length >= 6`, 20_000),
    await evaluate(`document.querySelectorAll('[data-testid="ai-mark"]').length`));
  const marks = await shot("02-ai-marks");
  check("marks screenshot", true, marks);
  await click('[data-testid="ai-mark"]');
  await waitFor(`!!Array.from(document.querySelectorAll('button')).find((b) => /Revert/.test(b.textContent))`, 5000);
  const popover = await shot("02b-ai-mark-keep-revert");
  check("keep / revert popover screenshot", true, popover);
  await send("Input.dispatchKeyEvent", {type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  await send("Input.dispatchKeyEvent", {type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});

  // The author reverts the whole request from the Studio ----------------------------------
  await click('[data-testid="assistant-strip"]');
  check("the status bar strip lists the request", await waitFor(`!!document.querySelector('[data-testid="ai-revert-batch"]')`, 5000));
  const strip = await shot("04-strip-changes");
  check("strip screenshot", true, strip);
  await click('[data-testid="ai-revert-batch"]');
  const gone = await waitFor(`!window.__pxAssistantDev.useProject.getState().scenes.some((s) => s.id === ${JSON.stringify(sceneId)})`, 20_000);
  check("Revert all takes the request back: the scene and its lines are gone", gone);
  const marksLeft = await evaluate(`document.querySelectorAll('[data-testid="ai-mark"]').length`);
  check("no marks are left", marksLeft === 0, marksLeft);
  const reread = await client.callTool({name: "read_story", arguments: {scene: sceneId}});
  check("the assistant no longer finds the scene", reread.isError === true, reread.content[0]?.text);
  const mainAfter = json(await callTool("read_story", {scene: mainScene}));
  check("the first scene is as it was before the request", mainAfter.revision === main.revision, mainAfter.revision);
  const saved = await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
  check("the revert is saved to disk", saved && readFileSync(mainFile, "utf8") === mainOnDisk);
  void createdText;
  await client.close();
} catch (error) {
  check("the run finished", false, error.stack ?? String(error));
  // Leave the project as it was: take back whatever the assistant still has pending.
  await evaluate(`window.__pxAssistantDev.revertAll()`).catch(() => undefined);
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
} finally {
  if (pageErrors.length) console.log("page errors:", pageErrors.slice(0, 5));
  writeFileSync(path.join(out, "results.json"), `${JSON.stringify({results, pageErrors}, null, 2)}\n`);
  socket.close();
  child.kill();
}
const failed = results.filter((item) => !item.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
