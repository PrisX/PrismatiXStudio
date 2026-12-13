<p align="center">
  <img src="public/prismatix.svg" alt="PrismatiX Studio" width="96">
</p>

<h1 align="center">PrismatiX Studio</h1>

<p align="center">
  <strong>A desktop editor for making visual novels with <a href="https://github.com/PrisX/PrismatiXEngine">PrismatiXEngine</a>, no programming needed.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Desktop-Tauri%202-24c8db.svg?style=flat-square&logo=tauri" alt="Tauri 2">
  <img src="https://img.shields.io/badge/UI-React%20%2B%20TypeScript-3178c6.svg?style=flat-square&logo=typescript" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/License-MIT-lightgrey.svg?style=flat-square" alt="MIT License">
</p>

Write the story in blocks, place your characters on the stage, design the
menus, play the game and ship it, all in one window. Everything the Studio
saves is the engine's own plain-text project, so the command line, VS Code and
Git can open the same files.

<p align="center">
  <img src="docs/images/studio-story.png" alt="The Story editor: a scene written in blocks, with the stage beside it">
</p>

<p align="center">
  <img src="docs/images/studio-custom-command.png" alt="A custom command: its fields as chips, its lines as blocks, and a form for its fields">
</p>

## Download

There is no public release yet. Installers for Windows, macOS (Apple silicon)
and Linux will come with the engine inside, so you install nothing else. Until
then, build the Studio from source (below), and follow
[PrismatiXEngine](https://github.com/PrisX/PrismatiXEngine) for the first
release.

## What you can do

- **Write** scenes as blocks: pick a background, a character, an expression or
  a sound from thumbnails instead of typing commands. `/` inserts a command,
  `@` picks who speaks.
- **Make your own commands** from lines you repeat: select them, save them as a
  custom command, and pick its values like any other command's.
- **Stage** each line on a live preview of the game, and drag characters into place.
- **Build your cast**: expressions, layered portraits and name colours.
- **Organise assets**: drop files in, and renaming updates every use.
- **Map the story**: chapters, scenes, choices and endings as a graph.
- **Design screens** (title, menus, the message window) by drag and drop.
- **Play** from the title screen (F5) or from the line you are on (Shift+F5).
- **Ship** a game for desktop, the web or Android, with checks before every release.
- **Import** a Ren'Py or KiriKiri script to start from.

The interface is in Traditional Chinese, Simplified Chinese, Japanese and
English. It follows your system's language; change it from the project menu ▾
or Preferences.

### Workspaces

The rail starts in **Simple** mode with the five a first game needs; **More**
at the bottom of the rail shows the rest. A hidden workspace still opens from
its shortcut. Ctrl+K (⌘K on macOS) opens the command palette, which lists every
shortcut.

| Simple | More |
| --- | --- |
| Ctrl+1 劇本 Story · Ctrl+2 角色 Cast · Ctrl+3 素材 Assets · Ctrl+4 試玩 Play · Ctrl+5 發佈 Ship | Ctrl+6 劇情地圖 Story map · Ctrl+7 介面 Screens · Ctrl+8 畫面流程 Screen flow · Ctrl+9 演出 Motion · Ctrl+Shift+7 語言 Languages · Ctrl+Shift+8 配音 Voice · Ctrl+Shift+9 擴充 Extensions · Ctrl+, 專案 Project |

## Building from source

You need:

- [Node.js](https://nodejs.org/) 24 or newer, and pnpm 10 (`corepack enable pnpm`
  installs the version `package.json` pins).
- For the desktop app: Rust (stable, via [rustup](https://rustup.rs/)) and
  [Tauri 2's system prerequisites](https://v2.tauri.app/start/prerequisites/)
  (Windows: the C++ build tools and WebView2; macOS: Xcode command line tools;
  Linux: WebKitGTK 4.1 and the packages in `.github/workflows/ci.yml`).
- A built [PrismatiXEngine](https://github.com/PrisX/PrismatiXEngine) checkout
  to create, check and play projects. Put it next to this folder as
  `../PrismatiXEngine`, or set `PRISMATIX_ENGINE_ROOT`, or choose it on Home
  or in Preferences. Build it with `pnpm install && pnpm run build` in the engine.

```bash
pnpm install
pnpm tauri dev       # the desktop app (starts the UI and its own bridge)
pnpm tauri build     # installers in src-tauri/target/release/bundle/

pnpm typecheck       # TypeScript
pnpm test            # tests; engine tests run when PRISMATIX_ENGINE_ROOT is set
```

To work on the UI in a browser instead, run `pnpm bridge` (the Node bridge on
127.0.0.1:47621, or `PRISMATIX_BRIDGE_PORT`) and `pnpm dev`
(http://localhost:1420). `http://localhost:1420/?project=<folder>&ws=story`
opens a project directly.

Play, Check and the engine view use the project's engine. To try them with a
Player built elsewhere (another checkout's build, a release), give the bridge
the programs the CLI should run: `PRISMATIX_PLAYER`, `PRISMATIX_PREVIEW_HOST`
and `PRISMATIX_PACKAGER` (with the build's `share/PrismatiX/` notices in the
folder next to the Player's, as a build tree has them), and
`PRISMATIX_PREVIEW_DIR` for the WASM Preview the engine view draws with.

`pnpm tauri dev` and `pnpm tauri build` download the Node.js the app ships with
(`scripts/fetch-node.mjs`, checked against pinned SHA-256 sums) into
`src-tauri/node-runtime/`. The Studio's engine view, which draws what the real
engine draws, needs the engine's WASM Preview (`pnpm run build:wasm-preview` in
the engine, with Emscripten); without it the Studio shows its own sketch.

## The engine it works with

| Where | Which engine |
| --- | --- |
| A development run | The engine checkout it finds (see above). A project the author trusts may use its own installed engine instead. |
| CI | The PrismatiXEngine commit in [`.github/engine.env`](.github/engine.env) (`ENGINE_COMMIT`), checked out and built by [`.github/actions/engine`](.github/actions/engine/action.yml). |
| Installers | The npm packages of a PrismatiXEngine GitHub Release, put inside by `scripts/bundle-engine.mjs` and checked against its `SHA256SUMS` (`.github/workflows/build.yml`). |
| The Story syntax the editor uses | A copy of the engine's Authoring SDK in `src/lib/story/sdk/` (now 0.1.0-rc.2), refreshed with `pnpm sync:sdk`. |

[docs/releasing.md](docs/releasing.md) explains how to move the engine pin and
cut a release.

## Project layout

```text
PrismatiXStudio/
├── src/               React UI: the shell, components/, one folder per workspace in workspaces/
├── bridge/            Node process that owns files, the engine's SDK and CLI (HTTP on 127.0.0.1)
├── src-tauri/         Rust desktop shell: window, dialogs, updates; starts the bridge
├── packages/          studio-sdk: types for an extension's Studio side
├── examples/          a demo Studio extension
├── scripts/           build helpers (bundled Node.js, the engine inside, licences, fonts)
├── tests/             node:test suites (pnpm test)
└── docs/              architecture, releasing, the Story editor's keyboard model
```

[docs/architecture.md](docs/architecture.md) covers how the pieces fit and the
conventions every workspace follows; [DESIGN.md](DESIGN.md) is the visual system.

## Contributing

Issues and pull requests are welcome at
[PrisX/PrismatiXStudio](https://github.com/PrisX/PrismatiXStudio/issues). Before
a pull request, run `pnpm typecheck` and `pnpm test` (with
`PRISMATIX_ENGINE_ROOT` if you touched anything that talks to the engine;
`PRISMATIX_TEST_SCRATCH` moves the tests' large temporary folders to another drive).
Every new interface string needs all four languages
(`src/lib/i18n/messages/`); a test checks it. Engine bugs belong in
[PrismatiXEngine](https://github.com/PrisX/PrismatiXEngine/issues).

## License

PrismatiX Studio is licensed under the [MIT License](LICENSE). The starter art,
preset looks and Story text the Studio writes into your game are CC0
([LICENSE-CONTENT](LICENSE-CONTENT)): ship them freely. Third-party software and
fonts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the full
list with licence texts is built into the app (About > Third-party licenses).
The PrismatiX names, logo and app icons are not under MIT or CC0: see
[TRADEMARKS.md](TRADEMARKS.md) (your game may show the logo; a fork needs its
own name and icon).
