# PrismatiX Studio

A desktop studio for making visual novels with [PrismatiXEngine](../PrismatiXEngine).
Write the story in blocks, stage it, wire the routes, design the screens, animate,
play and ship, all on the project's real files: everything the Studio writes is
the same `.pxstory`, `.pxcharacter`, `.pxmotion`, TSX and `prismatix.json` the CLI,
VS Code and version control read.

The interface is in Traditional Chinese, Simplified Chinese, Japanese and English; it starts in your system's language and switches from the project menu ▾ (Language) or Preferences.

## Workspaces

| | Workspace | What it does |
| --- | --- | --- |
| Ctrl+1 | 劇本 Story | Block editor for `.pxstory`: every command gets its own controls (asset thumbnails, expression grids, colour pickers, duration presets, condition autocomplete); `/` inserts commands, `@` picks speakers, Alt+1…9 switch speakers, a live stage thumbnail follows the cursor; source mode with highlighting and diagnostics |
| Ctrl+2 | 角色 Cast | Characters, names per locale, name colours, expressions, message-window faces, layered portraits with blink/lip-sync frames, and body × face variants (差分) |
| Ctrl+3 | 素材 Assets | The library by kind (backgrounds, sprites, BGM, SE, voice…), bulk import with automatic sorting, renames and moves that update every reference, usage and health checks |
| Ctrl+4 | 試玩 Play | Storyboard player with a scrubbable timeline and branch choices, the real game (`F5` from the title, `Shift+F5` from the Story cursor) and a live Preview that reloads on edit (menu buttons inactive), console, QA journeys, save inspector |
| Ctrl+5 | 發佈 Ship | Check → build → pack → verify → release pipeline, desktop/web/Android targets, save identities, patches and overlays |
| Ctrl+6 | 劇情地圖 Story map | Chapters and scenes as a graph; jumps, calls and choices with their conditions; drag to connect, edits write the Story files; variables, endings and problems |
| Ctrl+7 | 介面 Screens | Canva-like editor for TSX screens: smart guides, grid, layers, typed inspector, Player actions and data bindings; generates readable TSX |
| Ctrl+8 | 畫面流程 Screen flow | The game's navigation as a graph: launch, startup screens, title, every menu, the Story and what follows its end, with the Player's defaults marked; drag a button, key or setting to another screen, add startup and new screens; edits write the screens' button actions, `player.*` settings and `game.pxgame` |
| Ctrl+9 | 演出 Motion | `.pxmotion` keyframe timeline and curve editor, `[act]`/`[move]` labs, rule-image transitions, shake/flash/tone/camera, `.pxeffect` shaders, timelines |
| Ctrl+Shift+9 | 擴充 Extensions | `.pxextension` commands and actions, macros, host action contract |
| Ctrl+, | 專案 Project | Every project setting, game data, localization, raw files, the engine docs, Studio preferences |

The rail starts in **Simple** mode (new users): Story, Cast, Assets, Play and Ship,
which are Ctrl+1 to 5. **More** at the bottom of the rail (or the project menu ▾, or
the command palette) shows all of them. A workspace the mode hides still opens from its
shortcut or the palette, and then offers to show every workspace. Ctrl+Shift+5 still
opens the Screen flow for this release; the other digits changed with the new order.
Ctrl+K (⌘K on macOS) opens the command palette; every shortcut is listed there.

## Requirements

- Nothing else for the desktop app: it ships its own Node.js (24 LTS), which runs
  the PrismatiX CLI and SDK. Building the Studio, or `pnpm bridge`, needs Node.js 24+
- A PrismatiX project, or create one from the Home screen
- The CLI comes from the project (`node_modules/@prisx/prismatix-cli`), else from the
  sibling `../PrismatiXEngine` checkout, `PRISMATIX_ENGINE_ROOT`, or the engine
  folder set in Project → Preferences

## Development

```bash
pnpm install
pnpm bridge        # the Node bridge on 127.0.0.1:47621
pnpm dev           # the UI on http://localhost:1420
pnpm tauri dev     # or the desktop app (starts its own bridge)
pnpm tauri build   # installers in src-tauri/target/release/bundle/
```

`http://localhost:1420/?project=<folder>&ws=<workspace>` opens a project directly;
`node scripts/capture-screens.mjs <folder>` captures every workspace.
`pnpm sync:sdk` refreshes the copies of the engine SDK's Story command schema and
Story syntax (`src/lib/story/sdk/`).

See [docs/architecture.md](docs/architecture.md) for how the pieces fit and the
conventions every workspace follows.
