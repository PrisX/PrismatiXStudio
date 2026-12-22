# Releasing PrismatiX Studio

Two GitHub Actions workflows in `.github/workflows/`:

| Workflow | Runs on | Does |
| --- | --- | --- |
| `ci.yml` | every pull request, push to `main` | on Windows, macOS (arm64) and Linux (Ubuntu 22.04): `pnpm typecheck` and `pnpm test` with the pinned engine, `pnpm build`, then for the Rust shell `cargo fmt --check`, `cargo clippy -D warnings`, `cargo check`, `cargo test` and a release check; on Windows also `pnpm tauri build` (unsigned installers, not kept) |
| `build.yml` | Actions > Build > Run workflow, and tags `v*` | `pnpm tauri build` with the engine inside on the same three systems; uploads the installers as workflow artifacts; for a tag, also the release's self-update manifest `latest.json` |

Neither workflow publishes anything: attach the artifacts to a GitHub Release by
hand once they look right. A manual Build run (`gh workflow run build.yml -f
sign=false -f engine=0.1.0-rc.7`) is the dry run: unsigned installers for all
three systems with that engine release inside, nothing published (`-f
engine=none` builds them without the engine). The engine's releases so far are
pre-releases, which "the latest release" never picks: name one.

## What CI runs

- pnpm comes from `packageManager` in `package.json`; Node is 24.
- `pnpm test` runs with a real engine: `PRISMATIX_ENGINE_ROOT` points at the
  engine commit pinned in `.github/engine.env` (see below), so the Story parity,
  trust, CLI, screen, import wording and engine-view tests run instead of
  skipping. `.github/actions/engine` fails the job when the engine lacks a piece
  those tests use, so CI never passes on skipped engine tests. What still skips
  is platform-only (Windows file locking and shell quoting, the lost-watch case).
- The engine view's WASM Preview is built by the `engine-preview` job with the
  Emscripten version the engine's own CI uses at that commit, once per pin (it
  is cached under the commit), and handed to the three jobs as an artifact.
- `tauri-build` stops when a bundled resource is missing, so every Rust step is
  preceded by `node scripts/fetch-node.mjs`, which downloads the pinned Node.js
  (SHA-256 pins in the script, checked against nodejs.org's `SHASUMS256.txt`) into
  `src-tauri/node-runtime/`. It runs the same on all three systems, so a bad pin
  or a changed archive layout fails CI and not a release.
- `pnpm build` lists the shipped crates' licences with `cargo metadata
  --offline`; the workflows run `cargo fetch --locked` before it, and in CI a
  source that cannot be listed fails the build.
- On Linux the job installs `libwebkit2gtk-4.1-dev`, `libsoup-3.0-dev`,
  `libayatana-appindicator3-dev`, `librsvg2-dev` and the rest of Tauri 2's list.
- `cargo fmt --check` and `cargo clippy -D warnings` fail the job on all three
  systems; each compiles its own `#[cfg]` code, so run clippy for a platform
  you changed code for.

### The engine CI tests with

`.github/engine.env` holds one line that matters, `ENGINE_COMMIT=<full hash>`: a
commit of PrisX/PrismatiXEngine `master` whose own CI (PrismatiX Quality Gate) is
green. Both the engine checkout of the test jobs and the WASM Preview come from
it. To move it:

1. Pick a newer commit with a green run: `gh run list --repo
   PrisX/PrismatiXEngine --branch master --workflow ci.yml --status success`.
2. Check it out and build it next to the Studio (`pnpm install && pnpm run
   build` in the engine), then run `PRISMATIX_ENGINE_ROOT=<that checkout> pnpm
   test` here and fix what the engine changed.
3. Put the full hash in `.github/engine.env` and push with the fixes. The first
   run builds and caches the new WASM Preview (about 15 minutes more).

## Cutting a release

1. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and
   `src-tauri/Cargo.toml` (then `cargo update -p prismatix-studio` or any cargo
   command to refresh `Cargo.lock`).
2. Fill in What's new: add the version to
   `src/lib/i18n/messages/whats-new.ts`, three to six short lines in zh-TW,
   English, Japanese and Simplified Chinese, each something an author will notice or can now do ("With the game
   open, every save reloads it"), not a changelog. After the update, the
   Studio's first start shows them once (never on a first install); the command
   palette, the Help menu and Preferences > Updates show them again. A version
   without an entry shows nothing. `pnpm test` checks the entries' shape.
3. Merge to `main`, wait for CI.
4. Tag with a message and push: `git tag -a v0.2.0 -F notes.txt && git push
   origin v0.2.0`. The message's first line is a title; the lines after it are
   the short notes the update popover shows (a few lines, Markdown bullets are
   fine) before its link to the release page. The build workflow's first step
   (`scripts/check-release-version.mjs`) fails when the tag and the three
   versions disagree.
5. Download the artifacts of the run (one per system, and `latest-json-v0.2.0`)
   and test an installer on each system.
6. Make a GitHub Release for the tag as a draft, attach every installer as it
   is (including the macOS `PrismatiX Studio.app.tar.gz`) and `latest.json`,
   write the full notes, then publish it. See "Self-update" below for why the
   names and the order matter.

The installers are what `bundle.targets: "all"` produces: `.msi` and NSIS
`-setup.exe` on Windows, `.dmg` on macOS, `.deb`, `.rpm` and `.AppImage` on Linux.
Each ships its own Node.js (`src-tauri/node-runtime/` copied to
`<resources>/node/`) and a PrismatiX engine (`src-tauri/tauri.engine.conf.json`,
`scripts/bundle-engine.mjs`, copied to `<resources>/engine/`): the workflow
downloads the engine's npm tarballs and `SHA256SUMS` from a PrismatiXEngine
GitHub Release and refuses tarballs that do not match. Which release: the
`engine` input of a manual run, else the `ENGINE_VERSION` repository variable
(set it to pin tag builds), else the latest release of `ENGINE_REPOSITORY`
(variable; default `PrisX/PrismatiXEngine`). A private engine repository needs
an `ENGINE_RELEASE_TOKEN` secret that can read its releases. `engine: none`
builds installers without the engine. The official extension packs go inside
too when the `OFFICIAL_PACKS_REF` variable names a commit or tag of
`PrisX/prismatix-extensions` (public: no token): each job checks that
repository out, builds the release folder there with its own `node
tools/check.mjs --no-play` (not that repository's CI) and passes it to
`bundle-engine.mjs --official`. A ref that cannot be fetched or a pack that
does not build fails the job. Without the variable the installers have no
packs, and the run warns "BUILT WITHOUT THE OFFICIAL PACKS" and repeats it in
its summary; with it the summary lists the packs inside. Native packs are
release-signed with the `PRISMATIX_EXTENSION_SIGNING_KEY` secret (the text of
the PEM file `prismatix extension keygen` writes; the job keeps it in a
restricted temporary file while it packs, then removes it); without it
they carry a throwaway key and the run says it is a test build. Each job downloads only the four
tarballs it installs (cli, authoring-sdk, runtime and its own system's
native package; for 0.1.0-rc.7 on Windows `prisx-prismatix-cli-0.1.0-rc.7.tgz`,
`prisx-prismatix-authoring-sdk-0.1.0-rc.7.tgz`, `prisx-prismatix-runtime-0.1.0-rc.7.tgz`
and `prisx-prismatix-native-win32-x64-0.1.0-rc.7.tgz`: npm pack's names for the
`@prisx/prismatix-*` packages), the WASM Preview and `SHA256SUMS`. The artifacts are named
`...-engine-<version>` when the engine is inside.

The WASM Preview draws the Studio's engine view: the Story stage, the Screens
editor and the Play panel (`bridge/methods-preview.ts`). An installed Studio
finds it only in `<resources>/engine/preview/`; without it those show sketches.
From 0.1.0-rc.7 the engine release carries it as
`prismatix-wasm-preview-<version>.tgz`. The workflow downloads it with the
tarballs and passes it to `bundle-engine.mjs --preview <archive> --engine-commit
<the tag's commit>`, which refuses it unless it is listed in and matches
`SHA256SUMS` and its `preview-contract.json` names that version and commit. A
release without it (0.1.0-rc.6 and earlier) fails the build rather than
shipping an installer that only sketches. Only `prismatix-preview.mjs`,
`prismatix-preview.wasm` and `preview-contract.json` go inside; the source map
`prismatix-preview.wasm.map` (about 0.4 MB) stays out, since nothing in the
Studio reads it. A build by hand does the same:

    gh release download v<version> -R PrisX/PrismatiXEngine -D <tarballs> \
      -p 'prisx-prismatix-*-<version>.tgz' -p 'prismatix-wasm-preview-*.tgz' -p SHA256SUMS
    node scripts/bundle-engine.mjs --packages <tarballs> --version <version> \
      --preview <tarballs>/prismatix-wasm-preview-<version>.tgz --engine-commit <tag commit>
    pnpm tauri build --config src-tauri/tauri.engine.conf.json

(`--preview` also takes a folder from the engine's `pnpm run build:wasm-preview
-- --package <folder>`, for a local engine build.)

### The official extension packs inside

The official packs (`prisx/map-select`, `prisx/tips`, `prisx/phone`,
`prisx/live2d-cubism`) are built in the public repository
`PrisX/prismatix-extensions`, not in the engine. A build gets them as that
repository's release folder: `node tools/check.mjs` there (it downloads the
engine release pinned in its `engine.json`, builds and tests every pack and
writes `dist/`), then

    node scripts/bundle-engine.mjs --packages <tarballs> --official <prismatix-extensions>/dist

which refuses the folder unless `index.json` matches `SHA256SUMS`, every
package matches both, and every pack was built for the bundled engine
version or its `requiredEngineVersion` accepts it. Native packages signed with
a throwaway key (what a local or CI build of that repository makes) are
refused too: a build for others takes release-signed ones, and
`--official-test-signatures` is for test builds only. The folder is copied
unchanged to `<resources>/engine/official/`, which the Studio reads with the
same checks (`bridge/official-packs.ts`).

The build workflow does the same from the commit `OFFICIAL_PACKS_REF` names
(above); set it to a commit whose own CI ("Packs") is green. A development
run finds `../prismatix-extensions/dist/` beside the Studio's folder, or the
folder `PRISMATIX_OFFICIAL_PACKS` names.

## Self-update

The Studio checks for a newer version two minutes after it starts and then at
most once a day (Preferences > Updates turns this off; "Check for updates" is
in the command palette, the Help menu and Preferences). When there is one, a
small item in the title bar shows the version; its popover has the short notes,
a link to the release page and one button: download in the background, then
"Save and restart", which saves every open file first and waits (saying why)
while a file cannot be saved, a game runs or a build runs. A check or download
that fails, offline included, is only written to the Studio log
(`studio.log`, see `src-tauri/src/applog.rs`). Checks also wait while a game,
a build or a file that failed to save is open.

The shell side is `src-tauri/src/update.rs` (Tauri's updater plugin, used from
Rust only: the page gets no updater permissions, it calls the Studio's own
`update_*` commands); the decisions are `src/lib/update/` (tested in
`tests/update/`).

What each install can do:

| Install | Updates |
| --- | --- |
| Windows `-setup.exe` (NSIS) or `.msi` | downloads and installs itself (the installer runs in passive mode and starts the Studio again) |
| Linux `.AppImage` | downloads and replaces itself |
| macOS app, signed and notarized by CI | downloads and replaces itself |
| macOS app not notarized, Linux `.deb` / `.rpm` | says a new version exists and links to the download page |
| a development run, the browser preview, any build made without the updater key (local builds, forks) | never checks |

### The updater key (once)

Updates are signed with a key pair of Tauri's own (minisign), separate from
code signing. Generate it once, on a trusted machine:

```sh
pnpm tauri signer generate -w ~/.tauri/prismatix-studio.key
```

It asks for a password and writes `prismatix-studio.key` (private) and
`prismatix-studio.key.pub` (public). Then, under Settings > Secrets and
variables > Actions:

| Name | Kind | Value |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | secret | the contents of `prismatix-studio.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | secret | its password |
| `UPDATER_PUBLIC_KEY` | variable | the contents of `prismatix-studio.key.pub` |

Keep the private key and its password backed up offline. Every installed
Studio trusts only this public key: losing the private key means no installed
Studio can update again (authors must download a new installer by hand), and
anyone who has it can sign an update the Studio would accept, if they can also
serve the manifest. Never commit either file.

With the secret and the variable, `build.yml` merges `plugins.updater.pubkey`
and `bundle.createUpdaterArtifacts` into the build (`tauri.updater.conf.json`
in the runner's temp folder, like the code-signing config), and Tauri writes a
`.sig` next to each updatable file. The macOS app gets the updater files only
when it is also notarized (and is compiled with `PRISMATIX_MACOS_SELF_UPDATE=1`);
otherwise it carries the public key only to notice new versions. Without the
key nothing changes: the installers build as before, and the Studio never
checks. The "Sign" checkbox of a manual run covers the updater key too.
`tauri.conf.json` sets `requireSignedVersion`: a package must be signed for the
very version the manifest announces, so an old signed installer cannot be
passed off as a new one.

### How a release publishes latest.json

Each system's job lists its updater files and signatures
(`scripts/update-manifest.mjs collect`, artifact `update-fragment-*`). For a
tag, the `manifest` job puts them together (`assemble`) into `latest.json`:
version, the tag message's notes, the date, the release page, and per platform
the download URL and signature. Platforms are keyed
`windows-x86_64-nsis`, `windows-x86_64-msi`, `darwin-aarch64-app` and
`linux-x86_64-appimage` only, so a `.deb` or `.rpm` is never sent an AppImage.
The URLs are `https://github.com/<repository>/releases/download/<tag>/<file>`
with the spaces in file names replaced by dots, which is what GitHub does to
an uploaded file's name: attach the installers exactly as the build named them.

The Studio asks for `releases/latest/download/latest.json`, which GitHub serves
from the newest published release that is not a pre-release. So: attach
everything to a draft, publish it last, and know that publishing a release
without `latest.json` stops updates until one has it. A pre-release is never
offered as an update.

### When the website moves

The addresses are in one place, the top of `src-tauri/src/update.rs`: the
`releases!` base, `MANIFEST_URL` (where the Studio asks), `DOWNLOAD_PAGE` (the
manual download link) and `NOTES_PAGE` (a version's full notes). Change them
there, e.g. to `https://engine.prisx.tech/studio/latest.json`. Installed
Studios keep asking the address they were built with, so keep serving
`latest.json` at the old address (GitHub keeps doing so while the repository
exists) at least until most authors have updated. If the installers move too,
change `--download-base` and `--page` in the `manifest` job of `build.yml`.

### Testing an update locally

Two builds with different versions, a throwaway key and a manifest served from
this computer. Nothing here is committed.

1. A test key, without a password: `pnpm tauri signer generate --ci -w
   <scratch>/test.key`.
2. A config file outside the repository, `<scratch>/update-test.conf.json`:

   ```json
   {
     "bundle": {"createUpdaterArtifacts": true},
     "plugins": {"updater": {
       "pubkey": "<contents of test.key.pub>",
       "endpoints": ["http://127.0.0.1:8765/latest.json"],
       "dangerousInsecureTransportProtocol": true
     }}
   }
   ```

   `endpoints` replaces `MANIFEST_URL`; plain http is allowed only because of
   the last line.
3. Build the old version and install it: with `TAURI_SIGNING_PRIVATE_KEY` set
   to the path of `test.key` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` empty,
   `pnpm tauri build --config src-tauri/tauri.engine.conf.json --config
   <scratch>/update-test.conf.json` (leave out the engine config without an
   engine bundle).
4. Raise the version (e.g. 0.1.0 to 0.1.1) in the three files, and to see What's
   new, add a `0.1.1` entry to `whats-new.ts`. Build again the same way.
5. Make the manifest from the second build and serve it with the installer:

   ```sh
   mkdir -p <scratch>/serve
   node scripts/update-manifest.mjs collect --bundle src-tauri/target/release/bundle --out <scratch>/serve/fragment.json
   node scripts/update-manifest.mjs assemble --fragments <scratch>/serve --version 0.1.1 \
     --download-base http://127.0.0.1:8765 --page https://example.com --allow-http --out <scratch>/serve/latest.json
   ```

   Copy the installer named in `fragment.json` (e.g. `PrismatiX Studio_0.1.1_x64-setup.exe`)
   into `<scratch>/serve` under that name with its spaces replaced by dots, then
   serve the folder: `python -m http.server 8765 --bind 127.0.0.1` in it.
6. Start the installed 0.1.0, choose "Check for updates" (or wait two minutes),
   open the title bar item, download, "Save and restart". The Studio should come
   back as 0.1.1 (Preferences > Updates) and show What's new once. The Studio
   log records each step (`update: ...`).
7. Undo the version and `whats-new.ts` changes.

A development run (`pnpm tauri dev`) never checks for updates; the What's new
dialog can be seen there, or in the browser preview, with `?whatsNew` in the
address (or `localStorage["prismatix.whatsNew.force"] = "1"`).

## Code signing

Every signing step is gated on secrets. A run without them still succeeds,
builds unsigned installers and says which signing was skipped in a notice on the
run's summary. (The updater key is separate; see "Self-update".) Without code
signing, Windows SmartScreen warns about the installer and macOS refuses to
open the app until the author allows it in System Settings (the unsigned app
is signed ad hoc, which Apple silicon needs to run it at all), and the macOS app
cannot update itself; Windows and the Linux AppImage still update themselves. In a manual run, uncheck "Sign" to build unsigned even when the
secrets exist. Add secrets under Settings > Secrets and variables > Actions; for
releases only, put them in an environment (and name it in the job) so that
branches cannot reach them.

### Windows

One of two ways; the PFX wins when both are set.

| Secret | Value |
| --- | --- |
| `WINDOWS_CERTIFICATE` | the code-signing certificate as a base64-encoded `.pfx` (`[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))`) |
| `WINDOWS_CERTIFICATE_PASSWORD` | its password |

The workflow imports the certificate into the runner's store and gives Tauri
its thumbprint (`bundle.windows.certificateThumbprint`, SHA-256, DigiCert
timestamp), and Tauri runs `signtool` on the exe and the installers. A
standard (OV) certificate works; SmartScreen reputation builds up with downloads.
EV certificates normally live on a hardware token and cannot be used this way.

Or Azure Trusted Signing, which needs no certificate file:

| Secret | Value |
| --- | --- |
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | a service principal with the "Trusted Signing Certificate Profile Signer" role |
| `AZURE_TRUSTED_SIGNING_ENDPOINT` | the account's region endpoint, e.g. `https://eus.codesigning.azure.net` |
| `AZURE_TRUSTED_SIGNING_ACCOUNT` | the Trusted Signing account name |
| `AZURE_TRUSTED_SIGNING_PROFILE` | the certificate profile name |

The workflow installs `trusted-signing-cli` and points Tauri's
`bundle.windows.signCommand` at it. Afterwards `Get-AuthenticodeSignature` must
report `Valid` for every `.msi` and `-setup.exe`, or the job fails.

### macOS

Needs an Apple Developer Program membership and a "Developer ID Application"
certificate.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | that certificate and its private key, exported from Keychain Access as `.p12`, base64-encoded (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | the password set on export |
| `APPLE_SIGNING_IDENTITY` | the certificate's name, e.g. `Developer ID Application: Name (TEAMID)` (`security find-identity -v -p codesigning`) |
| `APPLE_ID` | the Apple ID e-mail used for notarization |
| `APPLE_PASSWORD` | an app-specific password for that Apple ID (appleid.apple.com > Sign-In and Security) |
| `APPLE_TEAM_ID` | the 10-character team ID |

With the first three, the workflow builds a temporary keychain and Tauri signs
the app with `codesign` and the hardened runtime. With `APPLE_ID`,
`APPLE_PASSWORD` and `APPLE_TEAM_ID` as well, Tauri submits the app with
`xcrun notarytool submit --wait`, staples the ticket, and only then builds the
`.dmg`. A last step runs `codesign --verify --deep --strict`, and for a
notarized app `xcrun stapler validate` and `spctl --assess`. The macOS build is
arm64 only (`macos-latest`); an Intel build needs a second matrix entry with
`--target x86_64-apple-darwin`, and `scripts/fetch-node.mjs` then fetches the
x64 Node.

### Linux

Not signed. Publish the `.deb`, `.rpm` and `.AppImage` with their checksums.

The installers are built on Ubuntu 22.04, so the Studio itself runs there and
on newer systems. The engine inside (`@prisx/prismatix-native-linux-x64`) is built
for Ubuntu 24.04 and needs its glibc or newer: on 22.04 the Studio opens and
edits, but nothing that starts the bundled engine's Player, Packager or
Preview Host (Play, Ship) runs. Say so where the Linux downloads are offered. The Build job can stay on
22.04 because putting the engine inside only unpacks and installs its packages
with npm; no engine program runs during the build.

## What could not be tested locally

The workflows were checked with `actionlint` (with `shellcheck` for the shell
steps) and PowerShell's parser, and the Rust steps and `fetch-node.mjs` were run
on Windows. GitHub Actions itself was not run: the first run on GitHub is the
first time the macOS and Linux jobs, the signing steps and the artifact upload
are exercised, so expect to fix a path or a package name there. The same holds
for the self-update steps: the updater-key step was run locally with fake
values and the manifest script is unit-tested, but neither a real signed
build, the `manifest` job, nor an update installed from a real release has
run yet.
