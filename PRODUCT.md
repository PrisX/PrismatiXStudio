# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Desktop app: a Tauri 2 shell around a web UI. Windows is the primary target; macOS must also run, so no Windows-only APIs.)

## Stack

Tauri 2 (Rust shell) + React + TypeScript + Vite, Tailwind CSS and shadcn/ui components, Lucide icons. Engine operations go through the PrismatiXEngine Authoring SDK and CLI, run by the Node.js the Studio ships: an engine checkout when there is one (`PRISMATIX_ENGINE_ROOT`, Preferences, a sibling `../PrismatiXEngine`), else the engine inside the installer; a project's own installed CLI only when the author trusts the project and chooses its engine.

## Users

- First-time game makers who have never shipped a game: they want to write a story, drop in pictures and music, and play it without learning file formats or a terminal.
- Experienced authors and commercial studios shipping large visual novels (tens of thousands of lines, many locales, many routes): they need speed (keyboard-first writing), scale (bulk import, search, structure), and full access to every engine capability, including extensions and release tooling.

Both groups use the same tool; depth is revealed progressively. The one switch is how many workspaces the rail shows (Simple: the five a first game needs; Full: all), and every hidden workspace stays one shortcut or palette entry away. Nothing else changes between the two.

## Product Purpose

PrismatiX Studio is the visual authoring environment for PrismatiXEngine. It turns the engine's text formats (`.pxstory` scripts, `.pxcharacter`, `.pxportrait`, `.pxmotion`, `.pxtimeline`, `.pxeffect`, TSX screens, `prismatix.json`) into direct-manipulation workspaces, while every file stays plain text the CLI, VS Code and version control can still read. Success: a newcomer goes from an empty folder to a playable build in one sitting; a studio can run its whole production in it without dropping to the terminal.

## Positioning

The Studio edits the engine's real source files losslessly; there is no proprietary project database. Anything done in the Studio can be done or reviewed by hand, and anything done by hand shows up in the Studio.

## Operating Context

- Long writing sessions in a dim room; keyboard-heavy story writing alongside mouse-heavy layout and animation work.
- Projects are folders created by `prismatix create`; they contain `prismatix.json`, `Story/`, `Characters/`, `Assets/`, `Content/UI/*.tsx`.
- Validation, preview, build and release are CLI commands (`validate`, `dev --at`, `build`, `release`, `pack --target web|android`).
- Teams also use VS Code (the `vscode-pxstory` extension), image editors and audio tools; the Studio opens files in them.

## Capabilities and Constraints

- Story editor: block-based, complete coverage of the Story syntax, keyboard shortcuts first-class.
- Assets, characters (expressions, layered portraits, faces), flow (scenes, chapters, jumps, choices, conditions), UI screen editor, effects/animation/transitions with a timeline, preview/playtest, build/export/release, extensions, project settings and docs, external editor integration.
- Interface language: Traditional Chinese, Simplified Chinese, Japanese and English, switchable at once; the first run follows the system's language; every string goes through an i18n dictionary.
- Gaps found in the SDK while building are fixed in the engine repository and committed there.

## Product Principles

1. The files are the truth. Every view is a lossless lens on the project's source files.
2. Fast for the hand that knows, obvious for the eye that does not: every action has a visible control and a shortcut.
3. Show the result, not the syntax: colours as swatches, timings as bars, positions on a stage.
4. One flow from idea to release: write, stage, structure, design, preview, ship.
5. Never lose work: autosave, undo everywhere, nothing destructive without a way back.
