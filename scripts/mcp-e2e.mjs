// The Studio as an MCP server, end to end: a real Studio page (Vite dev
// server and dev bridge, in headless Edge or Chrome over the DevTools
// protocol) with a project open, and the official MCP client SDK connected
// to the running bridge as an assistant would be. The author turns the
// assistant on in Project > AI assistant; the client reads the context, adds
// a scene with a background, two characters, six lines and a choice with two
// branches, checks it, gets a frame from the engine, and walks the story;
// then the author reverts the whole request from the Studio. Screenshots of
// the panel, the "changed by AI" marks with Keep and Revert, and the frame.
// Then the other tools, each against the real page: a screen laid out by the
// assistant (its nodes marked on the canvas and in the layer list, the frame
// the engine draws of it, reverted from the canvas mark), a character made
// and changed (reverted with its project-file entry), a phone conversation
// written as Story lines and read back by the Studio's chat view (the
// prisx/phone pack installed from the engine's official packs when missing),
// a file deleted and a pack removed after the author answers the Studio's
// dialog, the game started and stopped, and a missing scene opened without
// a crash. Variables, their changes and conditions written from fields (no
// Story syntax), read back as clauses and checked by the engine; the data a
// screen can show; and an extension's data file (--data-pack <id>, one whose
// manifest declares `data`) refused when it does not fit its schema. A
// button added to the quick menu's place (uiSlots) with a number condition.
//
//   node scripts/mcp-e2e.mjs <project-folder> <out-dir> [--url http://127.0.0.1:5181] [--settings <dir>]
// Needs the dev servers running (pnpm bridge, pnpm dev) with the settings
// folder the bridge uses (PRISMATIX_STUDIO_SETTINGS_DIR) and a trusted project.
// The phone section installs prisx/phone from the official packs: the bridge
// finds them as bridge/official-packs.ts says (PRISMATIX_OFFICIAL_PACKS).
// The page's stores are reached through the development hook lib/mcp/host.ts
// sets (window.__pxAssistantDev).

import {spawn} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync} from "node:fs";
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
const dataPack = option("data-pack", null);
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
const child = spawn(browser, ["--headless=new", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--enable-unsafe-swiftshader", `--remote-debugging-port=${port}`,
  `--user-data-dir=${path.join(tmpdir(), `prismatix-mcp-e2e-${port}`)}`, "--window-size=1440,900", "about:blank"], {stdio: "ignore"});
let target;
for (let attempt = 0; attempt < 50 && !target; attempt += 1) {
  await sleep(200);
  try {
    // The blank page this run opened (a browser may open a welcome or sync page of its own beside it).
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === "page" && item.url === "about:blank");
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
const consoleErrors = [];
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.method === "Runtime.exceptionThrown") pageErrors.push(message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text);
  // React reports a render crash on the console (its error boundary catches the exception).
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 2000));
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
/** Clicks the button whose text is `text`, inside `scope` (a selector) and, with `near`, in the card whose text holds `near`. */
const clickButton = (text, {scope = "body", near} = {}) => evaluate(`(() => {
  const buttons = [...document.querySelectorAll(${JSON.stringify(scope)} + " button")].filter((b) => b.textContent.trim() === ${JSON.stringify(text)});
  const near = ${JSON.stringify(near ?? null)};
  const button = near ? buttons.find((b) => { for (let e = b, i = 0; e && i < 8; e = e.parentElement, i += 1) if (e.innerText.includes(near) && e.innerText.length < 600) return true; return false; }) : buttons[0];
  if (!button) return false;
  button.click();
  return true;
})()`);
const dev = (body) => evaluate(`(async () => { const dev = window.__pxAssistantDev; ${body} })()`);
const projectFile = (rel) => path.join(project, ...rel.split("/"));
const readIf = (file) => (existsSync(file) ? readFileSync(file, "utf8") : null);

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
  check("the client lists the tools", tools.tools.length >= 20, tools.tools.length);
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

  // Translation and voice by line ID, as the engine counts them (prismatix l10n status, prismatix voice check).
  const l10n = json(await callTool("localization_status"));
  check("localization_status counts lines by line ID", typeof l10n.sourceLanguage === "string" && l10n.units > 0 && Array.isArray(l10n.languages),
    {source: l10n.sourceLanguage, units: l10n.units, languages: l10n.languages.map((item) => `${item.language} ${item.translated}/${item.total}`)});
  const voice = json(await callTool("voice_status"));
  check("voice_status checks the source language's voice set", voice.sets?.[0]?.folder === "Content/Audio/Voice" && voice.sets[0].speakingLines > 0,
    {lines: voice.sets?.[0]?.speakingLines, recorded: voice.sets?.[0]?.recorded, orphaned: voice.sets?.[0]?.orphanedFiles?.length});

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

  // A screen the assistant lays out ----------------------------------------------------------
  // The strip's list of changes closes first (it would cover the canvas).
  await send("Input.dispatchKeyEvent", {type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  await send("Input.dispatchKeyEvent", {type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  const screenList = json(await callTool("read_screen")).screens;
  const screenEntry = screenList.find((item) => item.layout && item.key === "title") ?? screenList.find((item) => item.layout);
  check("a screen laid out in the Studio", !!screenEntry, screenEntry?.key);
  const screenRead = json(await callTool("read_screen", {screen: screenEntry.key}));
  const studioFile = projectFile(screenRead.file);
  const tsxFile = studioFile.replace(/\.studio\.json$/u, ".tsx");
  const [studioBefore, tsxBefore] = [readFileSync(studioFile, "utf8"), readFileSync(tsxFile, "utf8")];
  await dev(`dev.useNav.getState().show({workspace: 'screens', path: dev.useProject.getState().root + '/' + ${JSON.stringify(screenEntry.file)}}); return true;`);
  check("the Screens editor opens the screen", await waitFor(`window.__pxAssistantDev.screenEditor().then((s) => !!s.doc && /${screenEntry.file.split("/").pop().replace(/\./gu, "\\.")}$/.test(s.path ?? ""))`, 30_000));
  const firstText = (function find(nodes) {
    for (const node of nodes) {
      if (node.type === "Text" && typeof node.props.text === "string") return node;
      const inner = find(node.children ?? []);
      if (inner) return inner;
    }
    return null;
  })(screenRead.nodes);
  const frameOf = async (name) => {
    const reply = await callTool("render_frame", {screen: screenEntry.key, width: 960});
    const picture = reply.content.find((item) => item.type === "image");
    if (picture) writeFileSync(path.join(out, `${name}.png`), Buffer.from(picture.data, "base64"));
    return picture;
  };
  const screenBefore = await frameOf("06a-screen-frame-before");
  const screenEdit = json(await callTool("edit_screen", {screen: screenEntry.key, revision: screenRead.revision, operations: [
    ...(firstText ? [{op: "set", node: firstText.id, props: {text: "Written by AI"}}] : []),
    {op: "add", type: "Text", props: {name: "AiSubtitle", text: "A quiet street", position: [150, 300], size: [800, 60], fontSize: 36}},
  ]}));
  check("edit_screen sets a text and adds a node", screenEdit.added?.length === 1, screenEdit);
  const layers = json(await callTool("read_screen", {screen: screenEntry.key}));
  const top = layers.nodes.length === 1 ? layers.nodes[0].children : layers.nodes;
  const addedAt = top.findIndex((node) => node.id === screenEdit.added[0]);
  const modalAt = top.findIndex((node) => node.type === "Modal");
  check("the new layer goes under the screen's dialog, not over it", addedAt >= 0 && (modalAt < 0 || addedAt < modalAt), top.map((node) => node.name));
  const markCount = firstText ? 2 : 1;
  check("the layer list marks the nodes the assistant changed", await waitFor(`document.querySelectorAll('[data-testid="ai-layer-mark"]').length === ${markCount}`, 15_000),
    await evaluate(`document.querySelectorAll('[data-testid="ai-layer-mark"]').length`));
  check("the canvas outlines them with a mark", await waitFor(`document.querySelectorAll('[data-testid="ai-node-mark"]').length === ${markCount}`, 15_000));
  check("the Screens editor shows the assistant's text", await dev(`const s = await dev.screenEditor(); return JSON.stringify(s.doc).includes('A quiet street');`));
  check("screen marks screenshot", true, await shot("05-screen-marks"));
  const screenImage = await frameOf("06-screen-frame");
  check("render_frame draws the screen (checked by eye: 06a before, 06 after the edit, each after its show animation)", screenImage?.mimeType === "image/png" && screenImage.data.length > 1000);
  check("the frame is of the edited screen, not the one before", !!screenBefore && !!screenImage && screenBefore.data !== screenImage.data);
  const selectionBefore = await dev(`return JSON.stringify((await dev.screenEditor()).selection);`);
  await click('[data-testid="ai-layer-mark"]');
  check("the layer list's mark opens Keep and Revert without selecting the row", await waitFor(`!!Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => /Revert/.test(b.textContent))`, 5000) &&
    await dev(`return JSON.stringify((await dev.screenEditor()).selection);`) === selectionBefore);
  await send("Input.dispatchKeyEvent", {type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  await send("Input.dispatchKeyEvent", {type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  await waitFor(`!document.querySelector('[role="dialog"]')`, 5000);
  await click('[data-testid="ai-node-mark"]');
  check("the canvas mark opens Keep and Revert", await waitFor(`!!Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => /Revert/.test(b.textContent))`, 5000));
  check("canvas mark popover screenshot", true, await shot("05b-screen-mark-revert"));
  await evaluate(`Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => /Revert/.test(b.textContent)).click()`);
  check("Revert takes the marks away", await waitFor(`document.querySelectorAll('[data-testid="ai-node-mark"], [data-testid="ai-layer-mark"]').length === 0`, 15_000));
  check("the Screens editor shows the layout as it was", await waitFor(`window.__pxAssistantDev.screenEditor().then((s) => !JSON.stringify(s.doc).includes('A quiet street'))`, 15_000));
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
  check("the layout and its TSX are back on disk", readFileSync(studioFile, "utf8") === studioBefore && readFileSync(tsxFile, "utf8") === tsxBefore);

  // A control in a place, shown when a number is high enough -----------------------------------
  {
    const manifestFile = projectFile("prismatix.json");
    const manifestBefore = readFileSync(manifestFile, "utf8");
    const listed = json(await callTool("read_screen", {language: "en"}));
    const place = listed.places?.find((item) => item.place === "hud.quick-menu");
    const hud = listed.screens?.find((item) => item.route === "hud" && item.exists);
    const hudFile = hud ? projectFile(hud.file) : null;
    const hudBefore = hudFile && existsSync(hudFile) ? readFileSync(hudFile, "utf8") : null;
    check("read_screen lists the places, by name", !!place && place.name === "Quick menu", listed.places?.map((item) => `${item.place}: ${item.name}`));
    const added = json(await callTool("add_to_place", {place: "hud.quick-menu", control: "button", language: "en"}));
    check("add_to_place puts a button in the quick menu's own screen", typeof added.node === "string" && /^slot:hud\.quick-menu:\d+$/u.test(added.screen ?? ""), added);
    const slots = JSON.parse(readFileSync(manifestFile, "utf8")).uiSlots ?? [];
    check("the project's uiSlots name that screen", slots.some((item) => item.slot === "hud.quick-menu"), slots);
    const placeScreen = json(await callTool("read_screen", {screen: added.screen}));
    const numbers = (placeScreen.data?.variables ?? []).filter((item) => item.type === "number" || item.type === "integer" || item.type === "decimal");
    const condition = numbers.length > 0 ? `${numbers[0].paths.value} ≥ 1` : "vars.missing ≥ 1";
    const set = await callTool("edit_screen", {screen: added.screen, revision: added.revision, operations: [{op: "set", node: added.node, props: {text: "Bag", visibleWhen: condition}}]});
    const stored = json(await callTool("read_screen", {screen: added.screen}));
    const button = JSON.stringify(stored.nodes);
    check("a comparison is kept the way the engine reads it", !set.isError && button.includes(condition.replace("≥", ">=")), condition);
    const wrong = await client.callTool({name: "edit_screen", arguments: {screen: added.screen, revision: stored.revision, operations: [{op: "set", node: added.node, props: {visibleWhen: "vars.x > lots!"}}]}});
    check("a condition the engine cannot read is refused", wrong.isError === true && /^bad-request:/u.test(wrong.content[0].text), wrong.content[0]?.text);
    const checkedPlace = json(await callTool("check_project", {}));
    const placeErrors = (checkedPlace.problems ?? []).filter((problem) => problem.severity === "error" && /Slots\//u.test(problem.file ?? ""));
    check("the engine finds no error in the place's screen", placeErrors.length === 0, placeErrors);
    await dev(`return JSON.stringify(await dev.revertAll());`);
    await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
    await sleep(1000);
    check("Revert takes the place's screen and its uiSlots entry back", readFileSync(manifestFile, "utf8") === manifestBefore && !existsSync(projectFile(placeScreen.file)), placeScreen.file);
    check("the HUD's own file is as it was", hudBefore === null || readFileSync(hudFile, "utf8") === hudBefore, hud?.file);
  }

  // A character the assistant makes and changes ---------------------------------------------
  const manifestFile = projectFile("prismatix.json");
  const manifestBefore = readFileSync(manifestFile, "utf8");
  const castFile = projectFile(first.file);
  const castBefore = readFileSync(castFile, "utf8");
  const newAlias = `ai${Date.now().toString(36).slice(-5)}`;
  const made = json(await callTool("edit_character", {alias: newAlias, create: true, displayName: "Mika", color: "#7AA2F7",
    addExpressions: [{name: "smile", image: first.expressions[0].image}], defaultExpression: "smile"}));
  check("edit_character makes a character with an expression", made.alias === newAlias && made.expressions.includes("smile"), made);
  const changed = json(await callTool("edit_character", {alias: first.alias, addExpressions: [{name: "calm", image: second.expressions[0].image}]}));
  check("edit_character adds an expression to a character", changed.expressions.includes("calm"), changed.expressions);
  check("the project lists the new character", JSON.parse(readFileSync(manifestFile, "utf8")).characters.some((item) => item.alias === newAlias) &&
    await dev(`return dev.useProject.getState().characters.some((c) => c.alias === ${JSON.stringify(newAlias)});`));
  check("both changes wait for review, the new one with the project file", await dev(`const all = Object.values(dev.useAiChanges.getState().changes).filter((c) => c.status === 'pending' && c.tool === 'edit_character');
    return all.length === 2 && all.some((c) => c.files.some((f) => f.path.endsWith('/prismatix.json')) && c.files.some((f) => f.before === null));`));
  await dev(`return JSON.stringify(await dev.revertAll());`);
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
  await sleep(1000);
  check("Revert takes the character back: its file, its entry, the other's expression", !existsSync(projectFile(`Characters/${newAlias}.pxcharacter`)) &&
    readFileSync(manifestFile, "utf8") === manifestBefore && readFileSync(castFile, "utf8") === castBefore);

  // A phone conversation --------------------------------------------------------------------
  const lockFile = projectFile("prismatix-extensions.lock");
  const phoneInstalled = () => (readIf(lockFile) ?? "").includes('"prisx/phone"');
  const hadPhone = phoneInstalled();
  // What the author's side of this section changes (the pack's data and its folder in the project file) is put back at its end.
  const manifestBeforePhone = readFileSync(manifestFile, "utf8");
  if (!hadPhone) {
    // The author installs the official pack (prisx/phone from the official packs' release folder).
    await dev(`dev.useNav.getState().show({workspace: 'extensions'}); return true;`);
    await waitFor(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent.trim().startsWith('Installed and explore'))`, 15_000);
    await evaluate(`Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim().startsWith('Installed and explore')).click()`);
    await waitFor(`document.body.innerText.includes('prisx/phone')`, 15_000);
    await clickButton("Install", {near: "prisx/phone"});
    await waitFor(`Array.from(document.querySelectorAll('[role="dialog"] button')).some((b) => b.textContent.trim() === 'Install')`, 60_000);
    await clickButton("Install", {scope: '[role="dialog"]'});
    const until = Date.now() + 120_000;
    while (!phoneInstalled() && Date.now() < until) await sleep(500);
  }
  check("the prisx/phone pack is installed", phoneInstalled(), hadPhone ? "already" : "installed from the official packs");
  const phoneFile = projectFile("Content/Phone/phone.json");
  const hadPhoneData = existsSync(phoneFile);
  if (!hadPhoneData) {
    // The author creates the pack's data from its editor; the assistant cannot start it.
    const refusedPhone = await client.callTool({name: "read_pack_data", arguments: {pack: "phone"}});
    check("without phone data, read_pack_data says the author creates it", refusedPhone.isError && /^no-data:/u.test(refusedPhone.content[0].text));
    await dev(`dev.useNav.getState().show({workspace: 'extensions'}); return true;`);
    await waitFor(`document.body.innerText.includes('prisx/phone')`, 15_000);
    await clickButton("Edit content", {near: "prisx/phone"});
    await waitFor(`Array.from(document.querySelectorAll('[role="dialog"] button')).some((b) => b.textContent.trim() === 'Create')`, 10_000);
    await clickButton("Create", {scope: '[role="dialog"]'});
    const until = Date.now() + 15_000;
    while (!existsSync(phoneFile) && Date.now() < until) await sleep(250);
    await evaluate(`document.querySelector('[role="dialog"] [data-slot="dialog-close"]')?.click()`);
  }
  const phone = json(await callTool("read_pack_data", {pack: "phone"}));
  const me = phone.document.me.speakers[0];
  const contactSpeaker = first.displayName;
  await callTool("write_pack_data", {pack: "phone", revision: phone.revision, document: {...phone.document,
    contacts: [...phone.document.contacts.filter((item) => item.id !== "e2efriend"), {id: "e2efriend", name: {[context.project.defaultLocale ?? "en"]: contactSpeaker}, speakers: [contactSpeaker]}]}});
  const mainNow = json(await callTool("read_story", {scene: mainScene}));
  const phoneStart = mainNow.blocks.find((block) => block.kind === "label");
  const chat = json(await callTool("edit_story", {scene: mainScene, revision: mainNow.revision, operations: [{op: "insert", after: phoneStart.line, items: [
    {type: "command", name: "phone.open", args: {thread: "e2efriend", time: "15:02"}},
    {type: "say", speaker: contactSpeaker, text: "Where are you?"},
    {type: "say", speaker: me, text: "On the main street."},
    {type: "narration", text: "The phone buzzes again."},
    {type: "say", speaker: contactSpeaker, text: "On my way!"},
    {type: "command", name: "phone.close"},
  ]}]}));
  check("edit_story writes the conversation between phone.open and phone.close", chat.changed === true && (chat.problems ?? []).every((problem) => problem.severity !== "error"), chat.problems);
  const openLine = chat.operations[0].lines[0];
  await dev(`const scene = dev.useProject.getState().scenes.find((s) => s.id === ${JSON.stringify(mainScene)}); dev.useNav.getState().show({workspace: 'story', path: scene.path, line: ${openLine}}); return true;`);
  const bubbles = `(() => { const chat = document.querySelector('[data-testid="phone-chat"]'); return chat ? {received: chat.querySelectorAll('.rounded-bl-md').length, sent: chat.querySelectorAll('.rounded-br-md').length, text: chat.innerText} : null; })()`;
  check("the Studio's chat view shows it: two messages received, one sent, the narration beside the phone",
    await waitFor(`(() => { const b = ${bubbles}; return b && b.received === 2 && b.sent === 1 && b.text.includes('The phone buzzes again.'); })()`, 20_000), await evaluate(bubbles));
  check("phone chat screenshot", true, await shot("07-phone-chat"));
  // The engine's Preview does not yet step through a pack's command (an engine gap, reported there): a refusal names it.
  const afterPhone = await client.callTool({name: "render_frame", arguments: {scene: mainScene, line: openLine + 1, width: 640}}, {timeout: 240_000});
  const afterPhoneText = afterPhone.content.find((item) => item.type === "text")?.text ?? "";
  check("render_frame after a pack command: a frame, or the engine's refusal by name", !afterPhone.isError || /safety contract/u.test(afterPhoneText), afterPhone.isError ? afterPhoneText : "framed");
  await dev(`return JSON.stringify(await dev.revertAll());`);
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
  check("the conversation and the contact are reverted", !readFileSync(projectFile(mainNow.file), "utf8").includes("phone.open") && !(readIf(phoneFile) ?? "").includes("e2efriend"));

  // Variables, conditions and an extension's data, without Story syntax -------------------------
  const varsScene = `vars${Date.now().toString(36)}`;
  const money = `money${varsScene.slice(-4)}`;
  const met = `met${varsScene.slice(-4)}`;
  const bag = `bag${varsScene.slice(-4)}`;
  json(await callTool("create_scene", {id: varsScene, title: "MCP variables"}));
  const varsRead = json(await callTool("read_story", {scene: varsScene}));
  const varsLabel = varsRead.blocks.find((block) => block.kind === "label")?.line ?? 1;
  const varsEdit = json(await callTool("edit_story", {scene: varsScene, revision: varsRead.revision, operations: [{op: "insert", after: varsLabel, items: [
    {type: "variable", name: money, valueType: "integer", value: 50, min: 0, max: 999},
    {type: "variable", name: met, valueType: "boolean"},
    {type: "variable", name: bag, valueType: "list"},
    {type: "set", variable: money, add: 20},
    {type: "set", variable: met, toggle: true},
    {type: "set", variable: bag, listAdd: "bread"},
    {type: "if", when: {all: [{variable: money, is: "atLeast", value: 60}, {variable: met, is: "isTrue"}]}, items: [{type: "narration", text: "Rich and met."}],
      else: [{type: "narration", text: "Not yet."}]},
    {type: "choice", options: [
      {text: "Eat the bread", condition: {all: [{variable: bag, is: "contains", value: "bread"}]}, items: [{type: "set", variable: bag, listRemove: "bread"}]},
      {text: "Save it", items: [{type: "narration", text: "Later."}]},
    ]},
  ]}]}));
  const varsErrors = (varsEdit.problems ?? []).filter((problem) => problem.severity === "error");
  check("variables, changes, an if and a conditional option are written from fields with no problems", varsEdit.changed === true && varsErrors.length === 0, varsErrors);
  const varsSource = json(await callTool("read_story", {scene: varsScene})).blocks;
  const ifBlock = varsSource.find((block) => block.kind === "command" && block.command === "if");
  check("read_story gives the condition back as clauses", JSON.stringify(ifBlock?.when) === JSON.stringify({all: [{variable: money, is: "atLeast", value: "60"}, {variable: met, is: "isTrue"}]}), ifBlock?.when);
  check("the option's condition reads back too", varsSource.some((block) => block.kind === "option" && block.when?.all?.[0]?.is === "contains"), varsSource.filter((block) => block.kind === "option").map((block) => block.condition));
  const varsChecked = json(await callTool("check_project", {scene: varsScene}));
  const varsCheckErrors = varsChecked.problems.filter((problem) => problem.severity === "error");
  check("the engine SDK's check of that scene finds no errors", varsCheckErrors.length === 0, varsCheckErrors);
  const anyLayout = json(await callTool("read_screen")).screens.find((item) => item.layout && item.exists);
  if (anyLayout) {
    const screenData = json(await callTool("read_screen", {screen: anyLayout.key})).data;
    const moneyPaths = screenData?.variables?.find((variable) => variable.name === money)?.paths;
    check("read_screen lists what a screen can show: the new variable by name, with a ranged number's percent", moneyPaths?.percent === `vars.${money}.percent` && moneyPaths?.value === `vars.${money}`, moneyPaths);
    check("and the Player's data without the variables twice", Array.isArray(screenData.player) && !screenData.player.some((item) => item.startsWith("vars.")), screenData.player?.length);
  }
  if (dataPack) {
    const packRead = await client.callTool({name: "read_pack_data", arguments: {pack: dataPack}}, {timeout: 240_000});
    if (packRead.isError) check(`read_pack_data ${dataPack}`, false, packRead.content[0].text);
    else {
      const data = json(packRead);
      check("an extension's data file reads with its schema", data.document && typeof data.schema === "object", data.file);
      const broken = await client.callTool({name: "write_pack_data", arguments: {pack: dataPack, revision: data.revision, document: {nonsense: true}}});
      check("a document that does not fit the schema is refused with the reasons", broken.isError === true && /^invalid:/u.test(broken.content[0].text), broken.content[0].text.slice(0, 200));
      const rewritten = json(await callTool("write_pack_data", {pack: dataPack, revision: data.revision, document: data.document}));
      check("one that fits is written", typeof rewritten.revision === "string", rewritten);
    }
  }
  await dev(`return JSON.stringify(await dev.revertAll());`);
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
  await sleep(1000);
  check("Revert takes the variables' scene back", await dev(`return !dev.useProject.getState().scenes.some((s) => s.id === ${JSON.stringify(varsScene)});`));

  // Removing a pack and deleting a file ask the author ---------------------------------------
  /** Answers the Studio's question (yes: its destructive button; no: Don't) and waits for the dialog to close. */
  const answer = async (yes) => {
    await waitFor(`!!document.querySelector('[data-testid="assistant-ask"]')`, 15_000);
    await evaluate(`Array.from(document.querySelectorAll('[data-testid="assistant-ask"] button')).at(${yes ? -1 : 0}).click()`);
    await waitFor(`!document.querySelector('[data-testid="assistant-ask"]')`, 10_000);
  };
  if (!hadPhone) {
    const declining = client.callTool({name: "remove_pack", arguments: {id: "prisx/phone", reason: "The e2e run installed it"}}, {timeout: 240_000});
    await waitFor(`!!document.querySelector('[data-testid="assistant-ask"]')`, 15_000);
    check("remove pack ask screenshot", true, await shot("08-ask-remove-pack"));
    await answer(false);
    const declined = await declining;
    check("after a no the pack stays", declined.isError && /^declined:/u.test(declined.content[0].text) && phoneInstalled());
    const removing = client.callTool({name: "remove_pack", arguments: {id: "prisx/phone", reason: "The e2e run installed it"}}, {timeout: 240_000});
    await answer(true);
    const removed = await removing;
    check("after a yes remove_pack removes it", !removed.isError && !phoneInstalled() && !readFileSync(manifestFile, "utf8").includes("prisx/phone"), removed.content[0]?.text);
  }
  if (!hadPhoneData) {
    // The author's own cleanup: the data file the run created, and the folder it added to the project file.
    rmSync(phoneFile, {force: true});
    try {
      rmdirSync(path.dirname(phoneFile));
    } catch {
      // Not empty: the author keeps other files there.
    }
    if (!hadPhone) writeFileSync(manifestFile, manifestBeforePhone);
    await sleep(1500);
  }
  // A file the author put in the project, deleted by the assistant once the author says yes.
  const doomed = "Assets/e2e-delete-me.txt";
  writeFileSync(projectFile(doomed), "made by the e2e run\n");
  await waitFor(`window.__pxAssistantDev.useProject.getState().refreshFiles().then(() => window.__pxAssistantDev.useProject.getState().files.some((f) => f.path.endsWith('/${doomed}')))`, 15_000);
  const asking = client.callTool({name: "delete_file", arguments: {path: doomed, reason: "Nothing uses it"}}, {timeout: 240_000});
  check("delete_file asks in the Studio's dialog", await waitFor(`!!document.querySelector('[data-testid="assistant-ask"]')`, 15_000));
  check("delete ask screenshot", true, await shot("09-ask-delete"));
  await answer(true);
  const deleted = await asking;
  check("after a yes the file goes to the project's trash", !deleted.isError && !existsSync(projectFile(doomed)), deleted.content[0]?.text);

  // The game starts and stops ---------------------------------------------------------------
  const played = await client.callTool({name: "start_play", arguments: {scene: mainScene}}, {timeout: 240_000});
  check("start_play answers once the game's Player is up", !played.isError && json(played).started === true, played.isError ? played.content[0].text : json(played));
  check("the Studio's Play shows the game running", await dev(`const play = await dev.play(); return play.getState().player && play.getState().status === 'running';`));
  await dev(`const play = await dev.play(); await play.getState().stop(); return true;`);
  check("Stop ends the game", await waitFor(`window.__pxAssistantDev.play().then((play) => !play.getState().player && play.getState().status !== 'running')`, 20_000));

  // A scene file that is gone ---------------------------------------------------------------
  const errorsBefore = consoleErrors.length;
  await dev(`dev.useNav.getState().show({workspace: 'story', path: dev.useProject.getState().root + '/Story/no-such-scene.pxstory'}); return true;`);
  check("a missing scene shows the editor's cannot-open state", await waitFor(`document.body.innerText.includes('Could not open the Story file')`, 15_000));
  const hookErrors = consoleErrors.slice(errorsBefore).filter((text) => /Rendered (fewer|more) hooks|workspace crashed/u.test(text));
  check("and React reports no crash", hookErrors.length === 0, hookErrors[0]?.slice(0, 300));
  await dev(`const scene = dev.useProject.getState().scenes.find((s) => s.id === ${JSON.stringify(mainScene)}); dev.useNav.getState().show({workspace: 'story', path: scene.path}); return true;`);
  check("the next scene opens as usual", await waitFor(`!!document.querySelector('[data-story-surface]')`, 15_000));
  await client.close();
} catch (error) {
  check("the run finished", false, error.stack ?? String(error));
  // Leave the project as it was: take back whatever the assistant still has pending.
  await evaluate(`window.__pxAssistantDev.revertAll()`).catch(() => undefined);
  await waitFor(`Object.values(window.__pxAssistantDev.useProject.getState().documents).every((d) => d.text === d.saved && !d.saving)`, 15_000);
} finally {
  if (pageErrors.length) console.log("page errors:", pageErrors.slice(0, 5));
  writeFileSync(path.join(out, "results.json"), `${JSON.stringify({results, pageErrors, consoleErrors: consoleErrors.slice(0, 50)}, null, 2)}\n`);
  socket.close();
  child.kill();
}
const failed = results.filter((item) => !item.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
