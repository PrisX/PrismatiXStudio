// Captures each Studio workspace with headless Edge/Chrome over the DevTools
// protocol, for design reviews and docs:
//   node scripts/capture-screens.mjs <project-folder> [out-dir] [--width 1440 --height 900] [--ws story,flow]
//     [--query "item=guide&line=5"] [--name story-line5] [--wait 6000]
// Needs the dev servers running (pnpm bridge, pnpm dev).

import {spawn} from "node:child_process";
import {existsSync, mkdirSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const positional = args.filter((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));
const project = positional[0];
if (!project) {
  console.error("usage: node scripts/capture-screens.mjs <project-folder> [out-dir]");
  process.exit(2);
}
const out = path.resolve(positional[1] ?? ".impeccable/review");
const width = Number(option("width", 1440));
const height = Number(option("height", 900));
const all = ["story", "flow", "cast", "assets", "screens", "gameflow", "motion", "play", "ship", "extensions", "project"];
const wanted = (option("ws", "") || all.join(",")).split(",");
const base = option("url", "http://localhost:1420");

const browsers = [
  process.env.PRISMATIX_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
].filter(Boolean);
const browser = browsers.find((candidate) => existsSync(candidate));
if (!browser) throw new Error("No Edge or Chrome found; set PRISMATIX_BROWSER");

const port = 9300 + Math.floor(Math.random() * 400);
const child = spawn(browser, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`,
  `--user-data-dir=${path.join(tmpdir(), `prismatix-capture-${port}`)}`, `--window-size=${width},${height}`, "about:blank",
], {stdio: "ignore"});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let target;
for (let attempt = 0; attempt < 50 && !target; attempt += 1) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = list.find((item) => item.type === "page");
  } catch {
    // Not listening yet.
  }
}
if (!target) throw new Error("The browser did not start");

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, {once: true}));
let id = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  // Page errors explain a capture that shows the wrong state.
  if (message.method === "Runtime.exceptionThrown") console.error("page exception:", message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text);
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error")
    console.error("page error:", message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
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

mkdirSync(out, {recursive: true});
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
for (const workspace of wanted) {
  // --query "item=guide&line=5" reveals something; --name sets the file name.
  const extra = option("query", "");
  const url = `${base}/?project=${encodeURIComponent(project)}&ws=${workspace}${extra ? `&${extra}` : ""}`;
  await send("Page.navigate", {url});
  await sleep(Number(option("wait", 6000)));
  const shot = await send("Page.captureScreenshot", {format: "png"});
  const file = path.join(out, `${option("name", workspace)}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  console.log(file);
}
socket.close();
child.kill();
