# PrismatiX Studio third-party notices

PrismatiX Studio is MIT-licensed ([LICENSE](LICENSE)). It is built from other
people's software and carries a few files that are not its own code. This page
says where each is listed.

## Packages: generated at every build

`scripts/collect-licenses.mjs` runs in `pnpm build` (and `pnpm licenses`) and
writes `public/third-party-notices.txt`, which the app shows under
About > Third-party licenses. It lists each package with its licence, and each
licence text found in the packages:

- the npm packages the UI ships (React, CodeMirror, Radix, Lucide icons, the
  Geist and Geist Mono fonts from `@fontsource-variable`, and the rest of
  `dependencies` in `package.json`);
- the Rust crates the desktop shell links (Tauri and its dependencies);
- the Node.js runtime the app ships (`scripts/fetch-node.mjs`, from
  nodejs.org; its licence file covers npm and the libraries inside Node.js);
- the PrismatiXEngine packages inside an installer
  (`scripts/bundle-engine.mjs`), with their npm dependencies.

That file is never edited by hand; CI fails a build when a source cannot be
listed.

The AI assistant connection (MCP) uses the official MCP TypeScript SDK,
`@modelcontextprotocol/server` (Apache-2.0; parts contributed before its v2
under MIT), with its dependencies `@modelcontextprotocol/core` (Apache-2.0),
`zod` (MIT) and `@opentelemetry/api` (Apache-2.0); the SDK's own build carries
inside it Ajv, `ajv-formats`, `fast-deep-equal`, `json-schema-traverse`,
`content-type`, `@cfworker/json-schema` (MIT) and `fast-uri` (BSD-3-Clause). They are
`dependencies`, so the generated list above names them. The desktop app's
bridge carries them as one bundled file, `bridge/vendor/mcp-sdk.mjs`, made by
`scripts/bundle-mcp-sdk.mjs` at every build. `@modelcontextprotocol/client`
(Apache-2.0) is a development dependency for the tests only and is not shipped.

## Files in this repository

| Files | What | Licence |
|---|---|---|
| `src/lib/library/assets/fonts/NotoSerifTC-Bold.ttf` | Noto Serif TC, the serif of the preset looks; copied into a project that uses one, with its licence | OFL-1.1 ([text](src/lib/library/assets/fonts/OFL-1.1.txt)), https://github.com/notofonts/noto-cjk |
| `public/rules/` | the rule images every Player carries, copied from PrismatiXEngine `Resources/Rules` by `pnpm sync:sdk` | CC0-1.0 (the engine's `ASSET_PROVENANCE.json`) |
| `src/lib/story/sdk/`, `src/lib/story/sdk-schema.generated.json`, `bridge/sdk-*.ts` | copies of PrismatiXEngine's Authoring SDK modules, made by `pnpm sync:sdk` | MIT, the engine's [LICENSE](https://github.com/PrisX/PrismatiXEngine/blob/master/LICENSE) |
| `src/lib/library/assets/backgrounds/`, `characters/`, `rules/`, `skins/`, `draw/` | the starter art, rule images and preset looks the Studio writes into a game | CC0-1.0 ([LICENSE-CONTENT](LICENSE-CONTENT)); the background and characters' origin is in their `PROVENANCE.txt`, the preset looks are drawn by the scripts in `draw/` |
| `src/lib/library/assets/PrismatiXEngine_Logo.png` | the PrismatiX Engine logo, for a game's startup screen | project branding ([TRADEMARKS.md](TRADEMARKS.md)): show it unmodified, or replace or remove it; not CC0 |

The interface shows Chinese and Japanese text in the system's own fonts; the
Studio bundles no other CJK font.

This page is an inventory, not legal advice.
