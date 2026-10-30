// Measures what the running desktop Studio costs on Windows, per process: CPU,
// GPU and memory of the shell (prismatix-studio.exe), its WebView2 processes
// (browser, renderer, GPU, utilities), the Node bridge and anything it started,
// plus DWM (the system compositor, which pays for a window that repaints).
//
//   node scripts/measure-resources.mjs [--seconds 30] [--label idle] [--json out.json]
//     [--cdp 9452] [--goto "?project=H:/p&ws=story"] [--eval "<js>"] [--settle 5]
//     [--window foreground|background|minimize] [--trace 5]
//   node scripts/measure-resources.mjs --suite scripts/measure-resources-suite.json
//     --project <small project> --bench <large project> [--json results.json] [--cdp 9452]
//
// Start the Studio with remote debugging to drive it (`--goto`, `--eval`,
// `--trace`), e.g. in PowerShell:
//   $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9452 --remote-allow-origins=*"
//   $env:WEBVIEW2_USER_DATA_FOLDER = "<scratch folder>"   # keeps the real profile untouched
//
// The bundled suite measures each workspace idle, typing in Story, the window
// unfocused and minimized, the ambient light off, and a large project made by
// scripts/make-bench-project.mjs (Story map, Assets).
// A suite is a JSON array of steps {label, before?, goto?, eval?, window?, settle?, seconds?, trace?};
// `before` runs in the page before `goto` navigates; each step is applied, left to settle, then measured. `--trace N` also records N
// seconds of a DevTools timeline and counts frames, paints, timers and animation
// frames per second (what an idle window should not be doing).
// CPU % is of one core (100 = one core busy); "machine" divides by the core count
// as Task Manager does. GPU % is Task Manager's: the busiest engine type's sum.

import {execFileSync} from "node:child_process";
import {readFileSync, writeFileSync} from "node:fs";
import {cpus} from "node:os";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const cdpPort = Number(option("cdp", 9452));
const exe = option("exe", "prismatix-studio");
const cores = cpus().length;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Processes and counters --------------------------------------------------------

const sampler = String.raw`
param([string]$Exe, [int]$Seconds)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine
$ids = New-Object 'System.Collections.Generic.HashSet[int]'
$queue = New-Object System.Collections.Queue
foreach ($root in ($all | Where-Object { $_.Name -eq "$Exe.exe" })) { [void]$ids.Add([int]$root.ProcessId); $queue.Enqueue([int]$root.ProcessId) }
while ($queue.Count -gt 0) {
  $parent = $queue.Dequeue()
  foreach ($child in ($all | Where-Object { $_.ParentProcessId -eq $parent })) {
    if ($ids.Add([int]$child.ProcessId)) { $queue.Enqueue([int]$child.ProcessId) }
  }
}
foreach ($dwm in ($all | Where-Object { $_.Name -eq 'dwm.exe' })) { [void]$ids.Add([int]$dwm.ProcessId) }
function Snapshot {
  $out = @{}
  foreach ($id in $ids) {
    $p = Get-Process -Id $id
    if ($p) { $out["$id"] = @{cpu = $p.TotalProcessorTime.TotalMilliseconds; ws = $p.WorkingSet64; priv = $p.PrivateMemorySize64} }
  }
  $out
}
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$before = Snapshot
$gpu = @{}
$samples = 0
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
  $set = Get-Counter '\GPU Engine(*)\Utilization Percentage' -MaxSamples 1
  if (-not $set) { Start-Sleep -Milliseconds 500; continue }
  $samples++
  $types = @{}
  foreach ($s in $set.CounterSamples) {
    if ($s.InstanceName -match '^pid_(\d+)_.*engtype_(.+)$') {
      $id = [int]$Matches[1]
      if ($ids.Contains($id)) { $key = "$id|$($Matches[2])"; $types[$key] = [double]$types[$key] + $s.CookedValue }
    }
  }
  $busiest = @{}
  foreach ($key in $types.Keys) {
    $id = $key.Split('|')[0]
    if ([double]$types[$key] -gt [double]$busiest[$id]) { $busiest[$id] = [double]$types[$key] }
  }
  foreach ($id in $busiest.Keys) { $gpu[$id] = [double]$gpu[$id] + $busiest[$id] }
}
$after = Snapshot
$wall = $clock.Elapsed.TotalMilliseconds
$rows = @()
foreach ($p in ($all | Where-Object { $ids.Contains([int]$_.ProcessId) })) {
  $id = "$($p.ProcessId)"
  if (-not $after[$id]) { continue }
  $cpu = if ($before[$id]) { $after[$id].cpu - $before[$id].cpu } else { $after[$id].cpu }
  $rows += @{pid = [int]$p.ProcessId; parent = [int]$p.ParentProcessId; name = $p.Name; command = "$($p.CommandLine)"; cpuMs = $cpu; ws = $after[$id].ws; priv = $after[$id].priv; gpu = $(if ($samples) { [double]$gpu[$id] / $samples } else { 0 })}
}
@{wallMs = $wall; samples = $samples; rows = $rows} | ConvertTo-Json -Depth 4 -Compress
`;

const powershell = (script, scriptArgs = []) => {
  const encoded = Buffer.from(`& {${script}} ${scriptArgs.map((arg) => `'${String(arg).replace(/'/gu, "''")}'`).join(" ")}`, "utf16le").toString("base64");
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"]}).trim();
};

/** What a process is, from its name and command line. */
export function roleOf(row) {
  const name = row.name.toLowerCase();
  const command = row.command ?? "";
  if (name === "dwm.exe") return "dwm (compositor)";
  if (name === `${exe}.exe`) return "shell";
  if (name === "msedgewebview2.exe") {
    const type = /--type=([\w-]+)/u.exec(command)?.[1];
    if (!type) return "webview browser";
    if (type === "renderer") return /--extension-process/u.test(command) ? "webview extension" : "webview renderer";
    if (type === "gpu-process") return "webview gpu";
    if (type === "utility") return `webview ${/--utility-sub-type=[\w-]+\.(\w+)/u.exec(command)?.[1]?.toLowerCase() ?? "utility"}`;
    return `webview ${type}`;
  }
  if (name === "node.exe") return /server\.ts/u.test(command) ? "bridge (node)" : "node child";
  return name.replace(/\.exe$/u, "");
}

/** Samples every process of the Studio for `seconds`. */
export function sample(seconds) {
  const result = JSON.parse(powershell(sampler, [exe, seconds]));
  const rows = (Array.isArray(result.rows) ? result.rows : [result.rows]).filter(Boolean).map((row) => ({
    pid: row.pid,
    role: roleOf(row),
    cpu: (row.cpuMs / result.wallMs) * 100,
    gpu: row.gpu,
    workingSetMB: row.ws / 1048576,
    privateMB: row.priv / 1048576,
  }));
  if (!rows.some((row) => row.role === "shell")) throw new Error(`${exe}.exe is not running`);
  const studio = rows.filter((row) => !row.role.startsWith("dwm"));
  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  return {
    seconds: result.wallMs / 1000,
    rows: rows.sort((a, b) => b.cpu - a.cpu),
    total: {cpu: sum(studio, "cpu"), machine: sum(studio, "cpu") / cores, gpu: sum(studio, "gpu"), workingSetMB: sum(studio, "workingSetMB"), privateMB: sum(studio, "privateMB")},
    dwm: rows.find((row) => row.role.startsWith("dwm")) ?? null,
  };
}

// Window ------------------------------------------------------------------------

const windowScript = String.raw`
param([string]$Exe, [string]$Mode)
Add-Type -Namespace PxMeasure -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);'
$p = Get-Process -Name $Exe | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'no window'; exit }
$h = $p.MainWindowHandle
switch ($Mode) {
  'minimize'   { [void][PxMeasure.Win]::ShowWindow($h, 6) }
  'background' { [void][PxMeasure.Win]::ShowWindow($h, 6); Start-Sleep -Milliseconds 400; [void][PxMeasure.Win]::ShowWindow($h, 4) }
  'foreground' { [void][PxMeasure.Win]::ShowWindow($h, 9); [void][PxMeasure.Win]::SetForegroundWindow($h) }
}
'ok'
`;
const setWindow = (mode) => powershell(windowScript, [exe, mode]);

// DevTools ----------------------------------------------------------------------

async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("no page target");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, {once: true});
    socket.addEventListener("error", reject, {once: true});
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    } else for (const listener of listeners) listener(message);
  });
  const send = (method, params = {}) => new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    socket.send(JSON.stringify({id: n, method, params}));
  });
  const evaluate = async (expression) => {
    const reply = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text);
    return reply.result?.result?.value;
  };
  return {page, send, evaluate, listeners, close: () => socket.close()};
}

/** Records `seconds` of a DevTools timeline and counts what the page did per second. */
async function trace(cdp, seconds) {
  const events = [];
  const done = new Promise((resolve) => {
    const listener = (message) => {
      if (message.method === "Tracing.dataCollected") events.push(...message.params.value);
      if (message.method === "Tracing.tracingComplete") {
        cdp.listeners.delete(listener);
        resolve();
      }
    };
    cdp.listeners.add(listener);
  });
  await cdp.send("Tracing.start", {transferMode: "ReportEvents", traceConfig: {includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.frame", "blink", "cc", "gpu"]}});
  await sleep(seconds * 1000);
  await cdp.send("Tracing.end");
  await done;
  const counts = {};
  let longTasks = 0;
  for (const event of events) {
    const name = event.name;
    if (["DrawFrame", "Paint", "RasterTask", "TimerFire", "FireAnimationFrame", "FunctionCall", "UpdateLayoutTree", "Layout", "Animation", "ParseHTML"].includes(name) && event.ph !== "E") counts[name] = (counts[name] ?? 0) + 1;
    if (name === "RunTask" && event.dur > 50_000) longTasks += 1;
  }
  const perSecond = Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Math.round((value / seconds) * 10) / 10]));
  return {perSecond, longTasks};
}

// Steps -------------------------------------------------------------------------

async function runStep(step, cdp) {
  if (step.before && cdp) await cdp.evaluate(step.before);
  if (step.goto !== undefined && cdp) {
    const origin = new URL(cdp.page.url).origin;
    await cdp.send("Page.navigate", {url: `${origin}/${step.goto.replace(/^\//u, "")}`});
    await sleep(1500);
  }
  if (step.eval && cdp) await cdp.evaluate(step.eval);
  if (step.window) setWindow(step.window);
  await sleep((step.settle ?? 5) * 1000);
  const page = cdp ? await cdp.evaluate("({visible: document.visibilityState, focused: document.hasFocus(), ambient: document.documentElement.dataset.ambient ?? null, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null})").catch(() => null) : null;
  const timeline = step.trace && cdp ? await trace(cdp, step.trace) : null;
  const measured = sample(step.seconds ?? 30);
  return {label: step.label ?? "sample", page, timeline, ...measured};
}

const fixed = (value, digits = 1) => (value ?? 0).toFixed(digits);

function print(result) {
  const {total, dwm, page, timeline} = result;
  console.log(`\n== ${result.label} (${fixed(result.seconds, 0)} s${page ? `, ${page.visible}${page.focused ? ", focused" : ""}, ambient ${page.ambient}, JS heap ${page.heapMB} MB` : ""})`);
  console.log(`   total: CPU ${fixed(total.cpu)}% of a core (${fixed(total.machine)}% machine), GPU ${fixed(total.gpu)}%, working set ${fixed(total.workingSetMB, 0)} MB, private ${fixed(total.privateMB, 0)} MB${dwm ? `; DWM CPU ${fixed(dwm.cpu)}% GPU ${fixed(dwm.gpu)}%` : ""}`);
  for (const row of result.rows) {
    if (row.role.startsWith("dwm")) continue;
    console.log(`   ${row.role.padEnd(22)} ${String(row.pid).padStart(6)}  CPU ${fixed(row.cpu).padStart(5)}%  GPU ${fixed(row.gpu).padStart(5)}%  WS ${fixed(row.workingSetMB, 0).padStart(5)} MB  private ${fixed(row.privateMB, 0).padStart(5)} MB`);
  }
  if (timeline) console.log(`   per second: ${Object.entries(timeline.perSecond).map(([key, value]) => `${key} ${value}`).join(", ") || "nothing"}; long tasks ${timeline.longTasks}`);
}

const suiteFile = option("suite");
/** `{project}` and `{bench}` in a suite's `goto` stand for --project and --bench. */
const placeholders = (text) => text?.replaceAll("{project}", option("project", "")).replaceAll("{bench}", option("bench", ""));
const steps = suiteFile ? JSON.parse(readFileSync(suiteFile, "utf8")).map((step) => ({...step, goto: placeholders(step.goto)})) : [{
  label: option("label", "sample"),
  goto: option("goto"),
  eval: option("eval"),
  window: option("window"),
  settle: Number(option("settle", 3)),
  seconds: Number(option("seconds", 30)),
  trace: option("trace") ? Number(option("trace")) : undefined,
}];
const needsPage = steps.some((step) => step.goto || step.eval || step.trace) || args.includes("--page");
let cdp = null;
try {
  cdp = await connect();
} catch (error) {
  if (needsPage) throw new Error(`DevTools on port ${cdpPort} is not reachable (${error.message}); start the Studio with remote debugging`);
}
const results = [];
for (const step of steps) {
  const result = await runStep(step, cdp);
  print(result);
  results.push(result);
  const out = option("json");
  if (out) writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
}
cdp?.close();
