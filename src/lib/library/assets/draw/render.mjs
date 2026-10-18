// Renders SVG drawings to PNG in headless Microsoft Edge (or Chrome) over the
// DevTools protocol, with a transparent background, for the library's
// ornament images. No image libraries: the browser rasterises the SVG
// (filters, gradients, masks) exactly as it would on a page.

import {spawn} from "node:child_process";
import {existsSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";

const candidates = [
  process.env.PRISMATIX_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openBrowser() {
  const executable = candidates.find((file) => existsSync(file));
  if (!executable) throw new Error("No Edge or Chrome found; set PRISMATIX_BROWSER");
  const profile = mkdtempSync(path.join(tmpdir(), "px-ornaments-"));
  const port = 9500 + Math.floor(Math.random() * 400);
  const child = spawn(executable, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-color-profile=srgb",
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank",
  ], {stdio: "ignore"});
  let target;
  for (let attempt = 0; attempt < 80 && !target; attempt += 1) {
    await sleep(150);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === "page");
    } catch {
      // not up yet
    }
  }
  if (!target) throw new Error("the browser did not start");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve, {once: true}));
  let id = 0;
  const pending = new Map();
  const loads = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Page.loadEventFired") loads.splice(0).forEach((resolve) => resolve());
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    id += 1;
    pending.set(id, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
    socket.send(JSON.stringify({id, method, params}));
  });
  await send("Page.enable");
  await send("Emulation.setDefaultBackgroundColorOverride", {color: {r: 0, g: 0, b: 0, a: 0}});
  return {
    /** The SVG drawn at width x height pixels, as PNG bytes. */
    async render(svg, width, height) {
      await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
      const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;
      const loaded = new Promise((resolve) => loads.push(resolve));
      await send("Page.navigate", {url: `data:text/html;base64,${Buffer.from(html).toString("base64")}`});
      await loaded;
      // Filters rasterise on the next frames.
      await sleep(120);
      const shot = await send("Page.captureScreenshot", {format: "png", clip: {x: 0, y: 0, width, height, scale: 1}, captureBeyondViewport: true});
      return Buffer.from(shot.data, "base64");
    },
    async close() {
      socket.close();
      child.kill();
      await sleep(300);
      try {
        rmSync(profile, {recursive: true, force: true});
      } catch {
        // the browser may still hold it
      }
    },
  };
}
