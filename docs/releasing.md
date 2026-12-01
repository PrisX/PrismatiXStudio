# Releasing PrismatiX Studio

Two GitHub Actions workflows in `.github/workflows/`:

| Workflow | Runs on | Does |
| --- | --- | --- |
| `ci.yml` | every pull request, push to `main` | on Windows, macOS (arm64) and Linux (Ubuntu 22.04): `pnpm typecheck`, `pnpm test`, `pnpm build`, then for the Rust shell `cargo fmt --check`, `cargo clippy -D warnings` and `cargo check` |
| `build.yml` | Actions > Build > Run workflow, and tags `v*` | `pnpm tauri build` with the engine inside on the same three systems; uploads the installers as workflow artifacts |

Neither workflow publishes anything: attach the artifacts to a GitHub Release by
hand once they look right.

## What CI runs

- pnpm comes from `packageManager` in `package.json`; Node is 24.
- `pnpm test` needs no engine. The story parity tests compare the Studio's
  Story parser with the engine's Authoring SDK and skip themselves when
  `PRISMATIX_ENGINE_ROOT` (or a sibling `../PrismatiXEngine`) has no built
  `packages/authoring-sdk/dist`. CI has none, so they show as skipped. To run
  them locally: `PRISMATIX_ENGINE_ROOT=<engine checkout> pnpm test`.
- `tauri-build` stops when a bundled resource is missing, so every Rust step is
  preceded by `node scripts/fetch-node.mjs`, which downloads the pinned Node.js
  (SHA-256 pins in the script, checked against nodejs.org's `SHASUMS256.txt`) into
  `src-tauri/node-runtime/`. It runs the same on all three systems, so a bad pin
  or a changed archive layout fails CI and not a release.
- On Linux the job installs `libwebkit2gtk-4.1-dev`, `libsoup-3.0-dev`,
  `libayatana-appindicator3-dev`, `librsvg2-dev` and the rest of Tauri 2's list.
- Clippy is only enforced (`-D warnings`) on Windows, where it was checked
  clean. On macOS and Linux the code behind `#[cfg(not(windows))]` is linted
  too but its warnings do not fail the job yet; make `clippy-strict` true for
  them in `ci.yml` once the first runs are clean.
- `cargo fmt --check` reports a diff today (`src-tauri/src` was never run
  through rustfmt) and does not fail the job. Run `cargo fmt` in `src-tauri/` once
  and remove `continue-on-error` from the "Rust format" step.

## Cutting a release

1. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and
   `src-tauri/Cargo.toml` (then `cargo update -p prismatix-studio` or any cargo
   command to refresh `Cargo.lock`).
2. Merge to `main`, wait for CI.
3. Tag and push: `git tag v0.2.0 && git push origin v0.2.0`. The build workflow's
   first step (`scripts/check-release-version.mjs`) fails when the tag and the
   three versions disagree.
4. Download the artifacts of the run (one per system) and test an installer on
   each system.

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
builds installers without the engine. The artifacts are named
`...-engine-<version>` when the engine is inside.

The engine's GitHub Release has no WASM Preview, so these installers bring no
WASM Preview for the Studio's engine view (bridge/methods-preview.ts then looks
for one elsewhere, as without the engine inside). To include it,
build by hand: `node scripts/bundle-engine.mjs --packages <tarballs> --preview
<folder>` with the engine's packaged WASM Preview of the same version (`pnpm run
build:wasm-preview -- --package <folder>` in the engine), then `pnpm tauri build
--config src-tauri/tauri.engine.conf.json`.

## Code signing

Every signing step is gated on secrets. A run without them still succeeds,
builds unsigned installers and says which signing was skipped in a notice on the
run's summary. In a manual run, uncheck "Sign" to build unsigned even when the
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

## What could not be tested locally

The workflows were checked with `actionlint` (with `shellcheck` for the shell
steps) and PowerShell's parser, and the Rust steps and `fetch-node.mjs` were run
on Windows. GitHub Actions itself was not run: the first run on GitHub is the
first time the macOS and Linux jobs, the signing steps and the artifact upload
are exercised, so expect to fix a path or a package name there.
