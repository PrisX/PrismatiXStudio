# PrismatiX Studio architecture

PrismatiX Studio is a desktop authoring app for PrismatiXEngine games: a Tauri 2
shell around a React + TypeScript UI, with a Node "bridge" process that owns
the disk, the Authoring SDK and the CLI. The files of a PrismatiX project stay
the single source of truth; every workspace is a lossless view of them.

```text
PrismatiXStudio/
├── bridge/                 Node process: files, SDK, CLI, shell (HTTP on 127.0.0.1)
│   ├── server.ts           routes /bridge/rpc, /bridge/events (SSE), /bridge/file
│   ├── transfer.ts         PUT /bridge/fs/write: raw file bytes, streamed to disk
│   ├── methods.ts          core methods (fs.*, cli.*, shell.*, project.*, sdk.*)
│   ├── atomic.ts           atomic writes (hidden .pxtmp temp file, rename retried while locked)
│   ├── list.ts             fs.list: the project listing, its stats run concurrently
│   ├── http-guard.ts       Host/Origin/token checks and byte ranges for every request
│   ├── access.ts           which folders /bridge/file serves (projects, Studio, engine, grants)
│   ├── shell-safety.ts     starting programs and opening links without cmd.exe parsing
│   ├── cli-workers.ts      CLI worker threads (cli-worker.ts): `cli.exec` / `cli.run` without a Node process per call
│   ├── story-check.ts      live Story check, cached per scene (runs in the Story worker)
│   ├── story-workers.ts    Story worker threads (story-worker.ts): SDK work off the HTTP thread
│   ├── watch-feed.ts       the one recursive project watch (fs.watch) and the feed the Story worker follows
│   └── methods-<area>.ts   optional per-area methods, merged automatically
├── src-tauri/              Rust shell: window, dialogs, starts the bridge
├── src/
│   ├── App.tsx             shell: title bar, rail, workspace, status bar
│   ├── components/
│   │   ├── preview/        PreviewSurface: the engine's own frame over the Studio's sketch
│   │   ├── ui/             shadcn/ui primitives (do not restyle per use)
│   │   ├── studio/         Studio primitives: Panel, IconButton, fields, colour picker
│   │   ├── shell/          title bar, rail, status bar, palette, home
│   │   └── stage/          StageView: draws a StageState at game resolution
│   ├── lib/
│   │   ├── host/           bridge client (fs, cli, shell, app) and native (Tauri) helpers
│   │   ├── project/        project store (manifest, files, characters, scenes, docs, validation)
│   │   ├── story/          Story model: parse/serialize, catalog, edit, analyze, stage simulation
│   │   │   └── sdk/        the Authoring SDK's Story syntax, copied by `pnpm sync:sdk` (do not edit)
│   │   ├── preview/        engine view: the WASM Preview in a worker, its protocol, versions
│   │   ├── i18n/           defineMessages/useT and one message table per area
│   │   ├── commands.ts     command registry + global shortcuts
│   │   ├── workspace-tiers.ts  Simple/Full workspace sets and the shortcut table (pure)
│   │   ├── workspace-mode.ts   the saved mode (Studio settings.json)
│   │   ├── nav.ts          active workspace and cross-workspace "reveal"
│   │   └── play.ts         the real game (kept open, reloaded in place) and the native Preview
│   └── workspaces/<id>/    one folder per workspace, lazy-loaded
└── docs/
```

## Running

```bash
pnpm install
pnpm bridge          # node bridge/server.ts --dev  (port 47621, token "dev")
pnpm dev             # Vite on :1420, proxies /bridge to the bridge
pnpm tauri dev       # the desktop app (starts Vite if needed, and its own bridge)
pnpm tauri build     # installers in src-tauri/target/release/bundle
pnpm fetch-node      # the bundled Node.js (tauri dev/build run it themselves)
pnpm sync:sdk        # refresh the engine SDK copies: the Story command schema and Story syntax
pnpm subset-fonts    # the Library's preview subset of its 10 MB serif (dev and build run it)
node scripts/measure-resources.mjs --suite <steps.json>   # CPU/GPU/memory per Studio process (Windows)
```

The bridge runs the project's own CLI (`node_modules/@prisx/prismatix-cli`) only
for a project the author trusted and chose to run with its own engine
(`bridge/trust.ts`). Otherwise it takes the first engine checkout with a built
CLI (`PRISMATIX_ENGINE_ROOT`, the Preferences setting, `../PrismatiXEngine`,
`../../PrismatiXEngine`), then the engine bundled in a build.

### CLI commands: worker threads or processes

Starting `node cli.js` costs about 350 ms before the command does anything, and
the Studio runs many short commands (`validate` on open, `ids --check`, `add`,
`extension ...` from the workspaces). `cli.exec` and `cli.run` therefore run a
command in a long-lived worker thread (`bridge/cli-workers.ts`,
`bridge/cli-worker.ts`) that imports the located CLI's own
`@prisx/prismatix-cli/api` (`runCommand`: its own output, `--json` setting, working
directory and stop signal per call, no `process.chdir` or `process.exit`, never
re-launches a pinned CLI), so a command runs with exactly the CLI code the
process would have run. Requests, responses and the `proc.start`,
`proc.output`, `proc.exit` events are the same either way; `proc.kill` aborts
the command like Ctrl+C.

| Command line | Runs in | Why |
| --- | --- | --- |
| `dev` | process | Starts the PreviewHost and watches the project until stopped; a terminated worker would leave the host behind. |
| `run` / `play` (without `--prepare` or `--reuse-only`) | process | Starts the native Player and ties its life to the process (`PRISMATIX_EXIT_WITH_PROCESS` is a pid, which a thread shares with the bridge); the Player log of a run without `--json` goes to the worker's stdout instead of the command's output. |
| `test` | process | Starts the Player and waits for journeys the same way. |
| `run --dev --reuse-only` | worker | Reloads the game an earlier run (a process, which owns it) left open, through its development session, or exits with 3; it never starts a Player. |
| `run --dev --prepare`, and every other command (`validate`, `ids`, `add`, `build`, `pack`, `extension`, `eject`, ...) | worker | Short or I/O-bound; abort closes what a command started (pack tools, package managers). |
| any command, when the CLI has no `api.js` (a project pinned to 0.1.0 before the API), when its api failed to import (until its files change), or when the command line does not start with a command | process | The same `node cli.js` call as before. |

A worker belongs to one CLI (the real path of its `api.js`; at most two CLIs
keep workers, two workers each, a busy one takes more commands since they
overlap safely). It is replaced when the CLI's files change (the api, its
build stamp, `package.json`, the SDK's entry and stamp: an engine rebuild, a
`pnpm install` repointing the project's pin), after 300 commands, and when its
heap is still above 768 MB once collected (see below). A command that
is told to stop is aborted; a worker whose command ignores that for 5 s is
terminated and replaced (a child process the command had started is not
killed with it). If a worker crashes, the commands it was running fail with
"The PrismatiX CLI worker stopped unexpectedly" (`cli.exec` answers `code -1`
with that text in `stderr`, like a process that could not start; `cli.run`
exits 1) and the next command starts a new worker. `cli.locate` starts a
worker ahead of the first command, and the bridge asks running commands to stop
when it exits. `scripts/bench-cli-exec.mjs` measures it.

Memory. A command's work now lives in the bridge process instead of a process
that exits, so the workers give it back themselves:

- **After a command.** A CLI worker that has been idle for 1 s after a command
  that left more than 64 MB in its heap is told to run a full garbage
  collection that also returns the freed pages to the system (V8's
  `last-resort` flavor, through a `gc` exposed only to the worker). A
  `validate` of the 300-scene bench project leaves about 600 MB of garbage,
  which V8 would otherwise keep for tens of seconds. The worker stays warm.
- **After a quiet period.** A CLI worker closes after 90 s without a command,
  and a Story worker (`bridge/story-workers.ts`) after 90 s without a check or
  sync, taking its caches with it (the project model, every other scene's
  labels and declarations). The next call starts a worker again and pays the
  cold cost once. On the bench project that is about +0.4 s for `validate`
  (about 1.6 s warm) and about 0.35 s for the first `story.check` (about 30 ms
  warm). On a small project it is about 0.33 s for `validate` (about 30 ms
  warm).

The bench project's idle bridge falls from about 230 MB to about 100 MB, and
the small project's from about 185 MB to about 80 MB. Tuning is in `limits`
(`cli-workers.ts`) and `storyLimits` (`story-workers.ts`).

The desktop shell (`src-tauri/`) needs Rust and Node.js 24+ to build. On start it
runs `node bridge/server.ts --port 0` (from the repo in development, from the
bundled `bridge/` resources in a build), reads the `PRISMATIX_BRIDGE {port, token}`
line and answers the UI's `bridge_endpoint` command with it; the bridge exits
with the app.

The app ships its own Node.js, so users install nothing. `scripts/fetch-node.mjs`
(run by `beforeBuildCommand`, and by `beforeDevCommand` with `--optional`)
downloads the pinned release (`NODE_VERSION`) for the Tauri target from
nodejs.org/dist, checks it against a SHA-256 pinned in the script (taken from the
GPG-verified `SHASUMS256.txt.asc`) and the HTTPS `SHASUMS256.txt`, caches it in
`node_modules/.cache/prismatix-node/` and extracts `src-tauri/node-runtime/`
(gitignored), which the bundle copies to `<resources>/node/`: `node.exe`, `npm.cmd`,
`npx.cmd`, `node_modules/npm` on Windows; `bin/node`, `bin/npm`, `bin/npx`,
`lib/node_modules/npm` elsewhere. npm is there because `prismatix create` installs
the project's tools with pnpm when the user has it on PATH and otherwise with the
npm beside `process.execPath`; corepack is left out. The shell starts the bridge
with that Node and puts its folder first on PATH; the bridge does the same for
whatever runs it (so `pnpm bridge` behaves alike), so the CLI, pnpm/npm and
test-play all run on one Node. The system Node.js is only looked up (PATH, the
usual install and version-manager folders) by a development build or with
`PRISMATIX_SYSTEM_NODE=1`; `PRISMATIX_NODE=<path>` picks one explicitly. The log
and Project → About show which Node runs, from where.
`PRISMATIX_BRIDGE_DIR` points the shell at another bridge. The shell and bridge
log to `studio.log` in the app log folder (`%LOCALAPPDATA%\com.prismatix.studio\logs`,
`~/Library/Logs/com.prismatix.studio`). The window is frameless on Windows (Mica,
Acrylic on Windows 10) and uses the overlay title bar with vibrancy on macOS.
The desktop window's CSP (`src-tauri/tauri.conf.json`) allows scripts from the
app and `blob:` plus inline ones (extension sandboxes are `srcdoc` frames, which
inherit it), WebAssembly compilation (`'wasm-unsafe-eval'`, for the engine view),
workers from the app and `blob:`, connections to the bridge (`http://127.0.0.1:*`) and Tauri IPC,
images from https, and nothing framed. Add an origin there before loading from it.
The app icon comes from `node scripts/render-icon.mjs` + `pnpm tauri icon
src-tauri/icons/app-icon.png`.

## Opening a large project

Opening a project (`useProject.open`) costs a handful of bridge calls whatever
its size: `project.detect`, the manifest, the recursive `fs.list`, the story
index, the characters (`fs.readMany`), `cli.locate` and `fs.watch`. The listing
starts at once and runs while the manifest and the index it names are read,
and the CLI is located meanwhile; the bridge stats the listing's entries
concurrently (at most 48 file system calls at once, `bridge/list.ts`), in the
order a sequential walk gives. Then every Story file is read into the store
(the macro catalog wants them all) through `loadTexts`
(`lib/project/load-texts.ts`): 48 files per `fs.readMany`, three batches in
flight, every path claimed up front, so the views that ask for the same files
on open (the catalog, Flow, Cast, the Story scan) share one read of each.

`scripts/bench-open.mjs <project>` measures it with the real bridge and store
(milestones, requests, bytes per method). On the 300-scene bench project
(3,464 files listed, warm disk cache) the workspace replaces Home after about
60 ms (was about 280 ms) and every Story is in the store after about 120 ms
(was about 430 ms), in 20 requests and 5.1 MB, 4.2 MB of which are the Story
texts.

## The Story map on a large project

React Flow draws a node or edge again whenever its object is a new one, and
the map's builders (`workspaces/flow/canvas/build.ts`) make new objects on
every run: a click, a search, a drag that saves a position. `stableNodes` and
`stableEdges` hand back the last run's object wherever the new one is equal
(field by field), `lowDetailEdges` maps an edge to the same low-detail copy
every time, and the canvas keeps a node it shows (with React Flow's
measurements) when the build handed it back unchanged. The automatic layout
(dagre) runs per chapter and keeps a chapter's result while its scenes, their
sizes and its connections are the same (`layoutScenes` with a cache), so
expanding a scene lays out its chapter alone. Past 120 nodes React Flow draws
only what is in view. `scripts/bench-story-map.mjs <project>` counts what is
drawn again: on the 300-scene bench project (899 edges) selecting a scene
redraws 6 edges and 1 node (was all 899 and 300), zooming across the
low-detail threshold none (was 899), and the layout after expanding a scene
takes about 2 ms (was about 45 ms).

## Live diagnostics while typing

The live check (`workspaces/story/live-check.ts`, `story.check` after a 350 ms
pause) puts the scene's problems back into the project's list. When they are
what the list already has, nothing changes (`replaceFileDiagnostics` in
`lib/project/diagnostics.ts`), and a problem that is still there keeps its
object. The Story views read the list narrowly: the block editor, Inspector,
source editor and tutorial take one file's problems (`useFileDiagnostics`),
the navigator the counts per file (`useProblemCounts`), each compared
shallowly; the block editor's rows keep their problem arrays while those are
the same objects (`lib/story/block-problems.ts`), and the check runs in its own
`LiveCheck` component so the editor does not render again when the revision or
validation time moves. `tests/store/live-check-renders.test.ts` counts the
renders these subscriptions cause: twenty pauses that find the same problems
cost the five views (block editor, Inspector, source editor, navigator, status
bar) 100 renders before and none now. Read problems through these hooks rather
than `useProject((state) => state.diagnostics)`.

## Story syntax from the Authoring SDK

The Studio does not parse Story itself. Its Story model (`src/lib/story/model.ts`,
`parse.ts`, `args.ts`, `edit.ts`, `incremental.ts`) is a thin layer over the
Authoring SDK's lossless Story syntax, `@prisx/prismatix-authoring-sdk/story-syntax`:
the blocks the editor shows, byte-for-byte printing (BOM and each line's own
ending kept), argument edits that keep the author's spelling, the incremental
re-parse around an edit, and who speaks each prose block. The SDK's own
`parseStory` reads its nodes from the same blocks, so the block editor, the
live check and the build cannot disagree about what a line is.

The module is browser-safe, and the Studio bundles it: `pnpm sync:sdk`
(`scripts/sync-sdk-schema.mjs`) copies its built JavaScript and type
declarations from the engine checkout (`--engine`, `PRISMATIX_ENGINE_ROOT` or
`../PrismatiXEngine`, after `pnpm --filter @prisx/prismatix-authoring-sdk run build`)
into `src/lib/story/sdk/`, together with `sdk-schema.generated.json`, each file
stamped with the SDK version. The copy is checked in, so a release build needs
no engine checkout and no package that has not been published yet; Vite and the
Node test runner load it as plain ES modules. `--check` fails when a copy is
stale, and `tests/story/sdk-version.test.ts` runs it whenever a built engine
checkout is around. Never edit `src/lib/story/sdk/`; change the SDK and sync.
The sync also writes `story-labels.js`: the words the SDK's schema gives
commands, arguments and values (`labels`, only Traditional Chinese so far),
which `commandLabel`, `paramLabel` and `valueLabel` fall back to where the
Story table (`messages/story.ts`) has no word of its own; the table's
per-command keys (`p.tone.amount`, `v.particles.layer.back`) come first.

## The Story stage

The stage at the selected line (`StagePreview` in `workspaces/story/Inspector.tsx`)
is the engine's frame when its Preview is built, else the Studio's sketch:
`simulateStage` (`lib/story/stage.ts`) replays the Story to that line,
including automatic direction (whom the focus is on, the parts `[direction]`
turned off over the project's `player.direction`) and the stage dressing, which
`components/stage/dressing.tsx` draws as the Player does (`StageDressing.cpp`:
the tone's multiply and added light, the same mask cover per point, bars, the
curtain, captions by the same margins, a still particle field). Gestures on it
(`workspaces/story/stage-drag.tsx`) are edits of the Story text made by
`lib/story/stage-edit.ts`, each one undo step and refused, with the line to
open, when it would change who says a line, its branch or block, a timed
choice, or a value the Story computes.

Validation, Play and builds use the project's own SDK (through the bridge), which
may be another version than the bundled syntax. Project → About shows the
bundled version and warns when the project's SDK differs materially (another
major version, or another minor version before 1.0; `src/lib/story/sdk-version.ts`).

## Official extension packs

Extensions → 共享擴充 lists the official packs (`prisx/<name>`) from a
release folder of the private repository `PrisX/prismatix-extensions`
(`bridge/official-packs.ts`, `bridge/methods-official.ts`): what `node
tools/check.mjs` writes to that repository's `dist/` (its `docs/studio.md`),
`index.json` (each pack's id, version, names and descriptions in four
languages, commands, screens, screenshots, guide, signature, and the size and
SHA-256 of its `.pxext` and native packages), `SHA256SUMS`, the `.pxext`
files and `packs/<name>/` (guide, README, manifest, screenshots). Nothing in
the Studio names a pack. The folder is, first match wins,
`PRISMATIX_OFFICIAL_PACKS`, an installed Studio's `<resources>/engine/official/`
(`scripts/bundle-engine.mjs --official <folder>` copies it there unchanged after
the checks below), or `../prismatix-extensions/dist/` beside the Studio's
folder in a development run. `index.json` is used only when it matches
`SHA256SUMS`; a package is shown as installable and handed to the install
prompt only when its size and SHA-256 match `index.json` and `SHA256SUMS`
(native packages for this computer included), checked again on install.
Installing is the same prompt as any `.pxext` (`extension inspect`, then
`extension add`; a native pack such as Live2D asks for consent and becomes
`--allow-native --platform …`, its `-native-<platform>` packages beside the
main file). A pack whose manifest lists `userFiles` for this computer (Live2D:
`Live2DCubismCore.dll`) says on its card that the author gets that file from
its maker and accepts its licence, with the manifest's own hint one step
away. Once installed, its commands carry their manifest's `labels` /
`descriptions` into the Story editor, and the screens it brings (`ui.routes`)
show in Screens as extension screens with Customize a copy (the `.pxui`
copied into `Content/UI` and named in `uiEntryPoints`).
Map select (`[map.open]`) also has its own editing in the Story editor:
`src/workspaces/story/MapPlaces.tsx` over `src/lib/story/map-choice.ts`.
A pack's name and line come from `index.json`'s `displayNames` /
`descriptions`, also in the install prompt.

Packs whose data is a JSON file get an editor (`src/workspaces/packs/`):
TIPS and character profiles (`Content/Tips/tips.json`: categories, entries,
profiles and their facts, where the Story unlocks each, and the TIPS screen
drawn with the project's entries, `components/preview/TipsScreen.tsx`) and
Phone messages (`Content/Phone/phone.json`'s contacts and groups; the
conversation itself is Story lines, shown and written as a chat in the
`[phone.open]` inspector, `story/PhoneChat.tsx`). The packs describe their
data only in their TypeScript, so `src/lib/packs/declarations.ts` stands in
for a declaration: the data file, the folder `resourceIncludes` must ship,
and which command parameter names which items (`tips.unlock.entry` → the
entries). From that alone the Story editor's pickers, the rows' item names
and the unknown-name checks work; a future pack listed there gets them with
no other code, and the same shape read from its manifest would need none.
Import from PSD (Cast) reads a layered PSD with the engine's own reader
(`bridge/methods-psd.ts`: `readPsd`, `psdToPortraits`, as `prismatix import
psd` writes it) after the author renames or leaves out options.

## Engine view

The Story stage, Play's Live preview and the Screens editor's engine view show
what the engine itself draws: the engine's WASM Preview (`PrismatiXPreviewWasm`,
built in the engine with `pnpm run build:wasm-preview`) running the project's
compiled game. `PreviewSurface` (`components/preview`) shows the Studio's own
sketch at once and the engine's frame over it once drawn; the badge says which.

- **Where the module comes from**: `preview.runtime` (`bridge/methods-preview.ts`)
  looks in `PRISMATIX_PREVIEW_DIR`, then the engine checkout of the project's CLI
  (`out/build/wasm-preview/PrismatiXEngine`, then `out/package/wasm-preview`),
  then `<resources>/engine/preview` (`scripts/bundle-engine.mjs --preview`). Its
  `preview-contract.json` must pass the engine's own rule (`checkPreviewContract`
  from the Authoring SDK, copied by `pnpm sync:sdk` to `src/lib/story/sdk/` and
  `bridge/sdk-preview-compatibility.ts`): this Studio's protocol and schema, the
  `memory` surface, and the project CLI's engine line (the same major.minor
  draws, telling a patch or prerelease apart, PXPREVIEW-VERSION-002; an
  unreadable version draws with a warning, -003; another line is refused, -001,
  naming the older side and what to update). A refusal keeps the sketch.
- **One screen (Screens editor)**: the engine's frame is the default view of a
  screen, the sketch its fallback, with a switch above the canvas between them.
  The apply names the screen (`uiScreen`: the route, or for the HUD the
  dialogue, NVL or choice state being previewed), the author's sample data as
  PrismatiXUiSampleData (`lib/screens/engine-sample.ts`, the same data the
  sketch draws), the sample language (`uiLocale`) and the project's engine
  version; what the engine says of them (PXPREVIEW-SAMPLE-*, PXWASM-LOCALE-002,
  PXUI2124, the version codes) is worded beside the switch
  (`lib/preview/wording.ts`). The sketch shows while a drag is under way and
  while a button state (hover, pressed, disabled) is previewed. Every engine
  view follows the OS's reduced motion (`reducedMotion`, `setReducedMotion`).
- **What it loads**: `preview.build` runs `prismatix build --artifact-only` into
  `<project>/.prismatix/studio-preview` (again only after the watch saw a change).
  The host fetches each file by its content hash and applies the Runtime IR.
  `Runtime/main.pxir` and `main.pxmap` are binary (format revision 2; JSON,
  revision 1, from an older CLI still loads, told apart by the first byte):
  `lib/preview/compiled.ts` reads the seek index straight from their bytes
  and the host stages the `.pxir` into the module as it is
  (`px_preview_stage_runtime_ir`), restamping only its `committedRevision`.
  A damaged file fails the load with its path and the SDK's code
  (`PXSDKIR1030`, `PXSDKMAP1130`).
- **Where it runs**: `lib/preview/worker.ts`, a Web Worker that owns the canvas
  (OffscreenCanvas); the same host (`core.ts`) runs on the main thread where that
  is unavailable (or with `localStorage["prismatix.preview.worker"] = "off"`). The
  module is compiled once per page and handed to each worker: every view after
  the first (the same view mounted again, another workspace's, another project
  on the same engine) reuses it (`loadRuntime`, keyed by the files' path and
  version). The bridge serves `.wasm` as `application/wasm`, so it compiles
  while it downloads (`compileStreaming`). Since the bridge's port and token
  change every launch, the browser's HTTP cache never sees the same module URL
  twice; the bytes are also kept in Cache Storage (`prismatix-preview-modules`,
  keyed by path and version, older versions of a file dropped, a damaged copy
  replaced) and the next launch compiles from there. A view is disposed
  when its surface unmounts. An animated view (Play's Live preview) draws every
  display frame only while its picture changes or the author acts; a picture
  that stays the same for a second is drawn four times a second, and a frame
  identical to the last is not put on the canvas (`lib/preview/pacing.ts`).
- **Protocol**: `lib/preview/protocol.ts` (envelopes, events), `seek.ts` (a Story
  line to an operation, and the choice paths to it, as `prismatix dev --at`).
  `window.__pxPreview` keeps each view's first-frame timings and seek times.

## Conventions

- **Files are the truth.** Read and write project files through `useProject`
  (`loadText`, `setText` autosaves after 700 ms, `writeJson`, `updateManifest`).
  Never keep a second copy of project state that can drift; derive views.
  Saves of one document never overlap; a failed save stays dirty and is
  retried; a file changed on disk under unsaved edits is in `conflict` and is
  not autosaved until the author keeps one version (`ConflictBanner` above a
  document editor, `resolveConflict`). An editor that holds typing before
  calling `setText` registers its flush with `registerPendingEdits`.
- **File URLs** (`fileUrl`, `fs.readBytes`) are served only from open and recent
  projects, the Studio and engine folders and paths granted with
  `grantFileAccess` (`pickFiles`, `pickFolder` and `onFileDrop` grant what they
  return). Grant a path from a setting before showing it.
- **Opening things**: `shell.openUrl` (http/https only), `shell.open`,
  `shell.edit`. Never build a command line for cmd.exe in the bridge; use
  `bridge/shell-safety.ts`.
- **Structural project changes go through the CLI** when the CLI has a command
  for them (`add scene`, `add character`, `eject ui`, `ids --sync`), via
  `cli.exec` / `cli.run`, then `useProject.getState().reload()`.
- **Nothing is deleted outright.** Use `fs.trash(path, root)`, which moves files
  into `<project>/.prismatix-studio/trash/`, and offer Undo (`fs.restore`).
- **Story text** is edited through `useStoryDocument(path)` (blocks) or as text;
  `parseStoryText`/`serializeStory` round-trip byte for byte. Change one block with
  `withChanges(block, fields)`; read and write command arguments with
  `readParam`/`writeParam` so authored spelling is kept. Who says a narration
  block comes from `storySpeakerScopes` (a speaker goes on to the next blank line).
- **Strings** live in `src/lib/i18n/messages/<area>.ts` (`defineMessages`), one
  column per interface language: `zh` (Traditional Chinese, zh-TW), `en`, `ja`
  and `zhCN` (Simplified Chinese, zh-CN). **Every new string needs all four**,
  with the same keys and the same placeholders; text kept beside its data (help
  tasks, lessons, keymaps, Library items, What's new) is a `Localized` with the
  same four fields, read with `pick(text, locale)`. The types refuse a missing
  key and `tests/app/i18n-columns.test.ts` fails on a missing or empty string,
  a placeholder one language drops, Traditional-only characters in zh-CN,
  Simplified-only ones in zh-TW and Chinese-only forms in Japanese. zh-CN is
  written in mainland words (项目, 文件, 设置, 默认, 导入), not converted from
  zh-TW; Japanese and Simplified Chinese use the words those visual-novel
  communities use (シナリオ, 立ち絵, 選択肢, セーブ; 剧本, 立绘, 选项, 存档). All
  four stay concise: a short label, a one-sentence hint. Never hard-code UI
  text in components. The page's `lang` is the interface language, and the
  story's own text carries the game's (`workspaces/story/story-lang.ts`), so
  Han characters take the right shapes (`--font-cjk` in `styles/globals.css`).
  The first-run language follows the OS (`lib/i18n/locale.ts`); the title
  bar's project menu and Preferences change it at once.
- **Commands and shortcuts**: register with `useRegisterCommands` so they appear
  in the palette (Ctrl/⌘+K) with their key. `mod` = Ctrl, or ⌘ on macOS.
  Global keys already taken: mod+1…9, mod+shift+7, mod+shift+8, mod+shift+9, mod+, (workspaces: Story, Cast,
  Assets, Play, Ship, Story map, Screens, Screen flow, Motion, Languages, Voice, Extensions, Project;
  `lib/workspace-tiers.ts` is the table), mod+k, mod+shift+p,
  mod+s, mod+shift+b (validate), F5 / shift+F5 (play). A workspace may reuse a
  global key only while focus is inside its own canvas (Screens uses mod+1 for
  100% zoom on its canvas); plain-letter shortcuts likewise act only when the
  workspace's canvas or list has focus.
- **Cross-workspace navigation**: `useNav.getState().show({workspace, path, line, item})`;
  a workspace reacts to `useNav((s) => s.reveal)` when `reveal.workspace` is its id.
- **Play from here**: `useStoryCursor.getState().set(sceneId, line)` while the
  author works in a Story; the title-bar Play button and F5 start there.
- **File bytes never travel as base64 in JSON.** `fs.read`/`fs.write` carry text;
  binary files are read with `fs.readBytes` (GET `/bridge/file`) and written with
  `fs.writeBytes` / `fs.writeBytesMany` (PUT `/bridge/fs/write`, octet-stream,
  atomic, at most 4 GiB). Files that are already on disk are copied by the bridge
  (`fs.import`, `fs.copy`, `assets.copyMany`) and never pass through the page.
- **Bridge additions**: put new methods in `bridge/methods-<area>.ts`
  (`export const methods = {"area.name": async (params, context) => ...}`) and
  typed client wrappers in `src/lib/<area>/` — do not edit `bridge/methods.ts`.

## Visual system

Vercel's Geist system on a black ground (`--background` `#000`): docked panels
are opaque `.surface` (`#0a0a0a`, 1px `--edge` `#1f1f1f`) on an 8px gutter,
cards are `.card` (`#111`), recessed areas (canvases, previews, code) are
`.well` (black), and every input uses `.field` (`#0a0a0a`, 1px `#2e2e2e`, blue
border and halo on focus). Glass (`.glass-strong`, `bg-popover`) is only for
floating layers: menus, popovers, dialogs, toasts, the palette, floating canvas
toolbars. Text uses three greys (`text-foreground` `#ededed`,
`text-muted-foreground` `#a1a1a1`, `text-faint-foreground` `#808080`). White
primary buttons; blue (`text-blue`, `border-blue`, `bg-blue/10`) only for the
selected object and keyboard focus; the current item in navigation uses
`bg-surface-3` with an inset `ring-edge-strong`. Story command families have
their own hue (`categoryTone` in `lib/story/catalog.ts`). Geist for UI, Geist
Mono for numbers and source; base text 14px (`text-sm`), secondary 13px
(`text-xs`), incidental 12px (`text-meta`), the author's prose 16px
(`text-prose`), and no other sizes (`tests/app/type-scale.test.ts`); titles
600 with slight negative tracking.
Lucide icons at `strokeWidth={1.75}`, 14–16px. Motion 150–250 ms, state changes
only. A faint prism light sits on the ground (toggle in the project menu); do
not add other background gradients, and keep it free of per-frame work: the
beam is a canvas drawn once and stepped once a second while someone uses the
window (`lib/ambient-light.ts`, `lib/page-activity.ts`). Continuous UI work
(clocks, previews, blinking) waits while the page is hidden; the shell marks
the WebView hidden while the window is minimized. Tokens live in `src/styles/globals.css`;
rules in `DESIGN.md`.

Use `Panel`/`PanelHeader`/`PanelBody`, `Card`/`CardHeader`/`CardFooter` and
`IconTile` (every card opens with a header row: icon tile, 600 title, meta on
the right, a 1px divider), `IconButton` (tooltip + shortcut), `Section`,
`Field`, `TextInput`, `NumberInput` (drag to scrub), `DurationInput`,
`ColorInput`, `Picker` (searchable select), `Segmented`, `SearchInput`, `Pill`,
`EmptyState` from `components/studio`, and `Group`/`Row` (settings cards with a
footer bar) from `components/studio/form-bits`. Every state is designed: empty
(teaches the next action), loading (skeletons), error (names the problem and
the fix).
