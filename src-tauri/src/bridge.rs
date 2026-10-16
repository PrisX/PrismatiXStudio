// Starts and owns the Node bridge (bridge/server.ts).
//
// The bridge prints `PRISMATIX_BRIDGE {"port":N,"token":"..."}` once it
// listens; the UI asks for that endpoint with the `bridge_endpoint` command
// (it retries until the value is there). The bridge's stdin stays open for
// the life of the app: when the shell exits the pipe closes and the bridge
// exits too, and on a normal exit we also stop it explicitly.

use std::env;
use std::ffi::OsString;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

use crate::applog;

/// The oldest Node.js the bridge supports (it runs TypeScript directly).
const MIN_NODE_MAJOR: u32 = 24;
const HANDSHAKE: &str = "PRISMATIX_BRIDGE ";
const NODE_DOWNLOAD: &str = "https://nodejs.org/en/download";

#[derive(Clone, Serialize, Deserialize)]
pub struct BridgeEndpoint {
    port: u16,
    token: String,
}

struct BridgeProcess {
    child: Child,
    // Held, never written: closing it is how the bridge learns we are gone.
    stdin: Option<ChildStdin>,
}

#[derive(Default)]
pub struct BridgeState {
    endpoint: Mutex<Option<BridgeEndpoint>>,
    process: Mutex<Option<BridgeProcess>>,
}

/// Where the bridge listens, or null while it is still starting.
#[tauri::command]
pub fn bridge_endpoint(state: State<'_, BridgeState>) -> Option<BridgeEndpoint> {
    state.endpoint.lock().ok().and_then(|endpoint| endpoint.clone())
}

pub fn start(app: AppHandle) {
    thread::Builder::new()
        .name("bridge-start".into())
        .spawn(move || {
            if let Err(problem) = launch(&app) {
                applog::line(format!("bridge: {}", problem.log_text()));
                report(&app, problem);
            }
        })
        .expect("could not start the bridge thread");
}

pub fn stop(app: &AppHandle) {
    let state = app.state::<BridgeState>();
    let Some(mut process) = state.process.lock().ok().and_then(|mut slot| slot.take()) else {
        return;
    };
    // Closing stdin lets the bridge exit on its own; give it a moment.
    drop(process.stdin.take());
    let deadline = Instant::now() + Duration::from_millis(1500);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = process.child.try_wait() {
            applog::line("bridge stopped");
            return;
        }
        thread::sleep(Duration::from_millis(50));
    }
    let _ = process.child.kill();
    let _ = process.child.wait();
    applog::line("bridge killed");
}

enum Problem {
    NodeMissing,
    NodeOutdated { version: String, path: PathBuf },
    BridgeMissing,
    Spawn(std::io::Error),
    Exited(String),
}

impl Problem {
    fn log_text(&self) -> String {
        match self {
            Problem::NodeMissing => "Node.js was not found".into(),
            Problem::NodeOutdated { version, path } => {
                format!("Node.js {version} at {} is older than {MIN_NODE_MAJOR}", path.display())
            }
            Problem::BridgeMissing => "bridge/server.ts was not found".into(),
            Problem::Spawn(error) => format!("could not start node: {error}"),
            Problem::Exited(detail) => format!("exited before it was ready: {detail}"),
        }
    }
}

fn launch(app: &AppHandle) -> Result<(), Problem> {
    let (node, version) = find_node()?;
    let directory = bridge_directory(app).ok_or(Problem::BridgeMissing)?;
    applog::line(format!(
        "bridge: node {version} at {}, sources in {}",
        node.display(),
        directory.display()
    ));

    let mut command = Command::new(&node);
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg(directory.join("server.ts"))
        .args(["--port", "0"])
        .current_dir(&directory)
        .env("PATH", path_with(node.parent()))
        .env("PRISMATIX_STUDIO_SHELL", "tauri")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command.spawn().map_err(Problem::Spawn)?;
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let stdin = child.stdin.take();
    applog::line(format!("bridge: started (pid {})", child.id()));

    // Keep the most recent stderr lines for an error message.
    let recent = Arc::new(Mutex::new(Vec::<String>::new()));
    {
        let recent = recent.clone();
        thread::Builder::new()
            .name("bridge-stderr".into())
            .spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    applog::line(format!("[bridge] {line}"));
                    if let Ok(mut lines) = recent.lock() {
                        lines.push(line);
                        let excess = lines.len().saturating_sub(12);
                        lines.drain(..excess);
                    }
                }
            })
            .ok();
    }

    if let Ok(mut slot) = app.state::<BridgeState>().process.lock() {
        *slot = Some(BridgeProcess { child, stdin });
    }

    let mut lines = BufReader::new(stdout).lines();
    let mut ready = false;
    for line in lines.by_ref().map_while(Result::ok) {
        if let Some(json) = line.strip_prefix(HANDSHAKE) {
            match serde_json::from_str::<BridgeEndpoint>(json.trim()) {
                Ok(endpoint) => {
                    applog::line(format!("bridge: listening on 127.0.0.1:{}", endpoint.port));
                    if let Ok(mut slot) = app.state::<BridgeState>().endpoint.lock() {
                        *slot = Some(endpoint);
                    }
                    ready = true;
                    break;
                }
                Err(error) => applog::line(format!("bridge: unreadable handshake ({error})")),
            }
        } else {
            applog::line(format!("[bridge] {line}"));
        }
    }

    if !ready {
        // stdout closed: the process is gone. Give stderr a moment to flush.
        thread::sleep(Duration::from_millis(200));
        let detail = recent.lock().map(|lines| lines.join("\n")).unwrap_or_default();
        if let Ok(mut slot) = app.state::<BridgeState>().process.lock() {
            if let Some(mut process) = slot.take() {
                let _ = process.child.kill();
                let _ = process.child.wait();
            }
        }
        return Err(Problem::Exited(if detail.is_empty() { "no output".into() } else { detail }));
    }

    // Keep draining stdout so the bridge never blocks on a full pipe.
    thread::Builder::new()
        .name("bridge-stdout".into())
        .spawn(move || {
            for line in lines.map_while(Result::ok) {
                applog::line(format!("[bridge] {line}"));
            }
            applog::line("bridge: output closed");
        })
        .ok();
    Ok(())
}

/// bridge/ next to the sources in development, the bundled copy otherwise.
/// PRISMATIX_BRIDGE_DIR overrides both.
fn bridge_directory(app: &AppHandle) -> Option<PathBuf> {
    let has_server = |dir: &Path| dir.join("server.ts").is_file();
    if let Some(dir) = env::var_os("PRISMATIX_BRIDGE_DIR").map(|dir| without_verbatim_prefix(PathBuf::from(dir))) {
        if has_server(&dir) {
            return Some(dir);
        }
    }
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).parent().map(|repo| repo.join("bridge"));
    if tauri::is_dev() {
        if let Some(dir) = source.as_ref().filter(|dir| has_server(dir)) {
            return Some(dir.clone());
        }
    }
    if let Ok(resources) = app.path().resource_dir() {
        let dir = without_verbatim_prefix(resources.join("bridge"));
        if has_server(&dir) {
            return Some(dir);
        }
    }
    source.filter(|dir| has_server(dir))
}

/// Windows resource paths come back as `\\?\C:\...`; Node cannot load a
/// main module from such a path, so hand it the ordinary form.
fn without_verbatim_prefix(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path
}

fn path_with(directory: Option<&Path>) -> OsString {
    let mut paths: Vec<PathBuf> = directory.map(Path::to_path_buf).into_iter().collect();
    if let Some(current) = env::var_os("PATH") {
        paths.extend(env::split_paths(&current));
    }
    env::join_paths(paths).unwrap_or_else(|_| env::var_os("PATH").unwrap_or_default())
}

// Finding Node.js ----------------------------------------------------------------

/// The first Node.js ≥ 24 on PATH or in a usual install location. Apps started
/// from Finder or the Start menu often get a shorter PATH than a terminal, so
/// the version managers' and installers' folders are searched too.
fn find_node() -> Result<(PathBuf, String), Problem> {
    let mut outdated: Option<(String, PathBuf)> = None;
    let mut seen: Vec<PathBuf> = Vec::new();
    let mut check = |candidate: PathBuf| -> Option<(PathBuf, String)> {
        if !candidate.is_file() || seen.contains(&candidate) {
            return None;
        }
        seen.push(candidate.clone());
        let version = node_version(&candidate)?;
        if major(&version) >= MIN_NODE_MAJOR {
            return Some((candidate, version));
        }
        if outdated.as_ref().map_or(true, |(best, _)| major(&version) > major(best)) {
            outdated = Some((version, candidate));
        }
        None
    };
    if let Some(found) = node_candidates().into_iter().find_map(&mut check) {
        return Ok(found);
    }
    #[cfg(not(windows))]
    if let Some(found) = login_shell_node().and_then(&mut check) {
        return Ok(found);
    }
    drop(check);
    match outdated {
        Some((version, path)) => Err(Problem::NodeOutdated { version, path }),
        None => Err(Problem::NodeMissing),
    }
}

/// Last resort on macOS/Linux: ask the user's login shell, which sources
/// their profile (nvm, fnm and friends set PATH there).
#[cfg(not(windows))]
fn login_shell_node() -> Option<PathBuf> {
    let shell = env::var_os("SHELL").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/bin/zsh"));
    let output = Command::new(shell)
        .args(["-ilc", "command -v node"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    text.lines().map(str::trim).filter(|line| line.starts_with('/')).last().map(PathBuf::from)
}

fn node_version(node: &Path) -> Option<String> {
    let mut command = Command::new(node);
    command.arg("--version").stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    text.starts_with('v').then_some(text)
}

fn major(version: &str) -> u32 {
    version.trim_start_matches('v').split('.').next().and_then(|part| part.parse().ok()).unwrap_or(0)
}

/// Highest-versioned child directory named like `v24.1.0` / `24.1.0`.
fn newest_version_dir(parent: &Path) -> Option<PathBuf> {
    let key = |name: &str| -> Option<(u32, u32, u32)> {
        let mut parts = name.trim_start_matches('v').split('.').map(|part| part.parse::<u32>().ok());
        Some((parts.next()??, parts.next().flatten().unwrap_or(0), parts.next().flatten().unwrap_or(0)))
    };
    std::fs::read_dir(parent)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            key(&name).map(|version| (version, entry.path()))
        })
        .max_by_key(|(version, _)| *version)
        .map(|(_, path)| path)
}

fn node_candidates() -> Vec<PathBuf> {
    let executable = if cfg!(windows) { "node.exe" } else { "node" };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(explicit) = env::var_os("PRISMATIX_NODE") {
        candidates.push(PathBuf::from(explicit));
    }
    if let Some(path) = env::var_os("PATH") {
        candidates.extend(env::split_paths(&path).map(|dir| dir.join(executable)));
    }
    let var = |name: &str| env::var_os(name).map(PathBuf::from);

    #[cfg(windows)]
    {
        for root in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
            if let Some(dir) = var(root) {
                candidates.push(dir.join("nodejs").join(executable));
            }
        }
        if let Some(dir) = var("NVM_SYMLINK") {
            candidates.push(dir.join(executable));
        }
        if let Some(dir) = var("NVM_HOME").or_else(|| var("APPDATA").map(|appdata| appdata.join("nvm"))) {
            if let Some(newest) = newest_version_dir(&dir) {
                candidates.push(newest.join(executable));
            }
        }
        if let Some(local) = var("LOCALAPPDATA") {
            candidates.push(local.join("Programs").join("nodejs").join(executable));
            candidates.push(local.join("Volta").join("bin").join(executable));
            candidates.push(local.join("fnm").join("aliases").join("default").join(executable));
        }
        if let Some(appdata) = var("APPDATA") {
            candidates.push(appdata.join("fnm").join("aliases").join("default").join(executable));
        }
        if let Some(home) = var("USERPROFILE") {
            for app in ["nodejs", "nodejs-lts"] {
                candidates.push(home.join("scoop").join("apps").join(app).join("current").join(executable));
            }
            candidates.push(home.join("scoop").join("shims").join(executable));
        }
        if let Some(choco) = var("ChocolateyInstall") {
            candidates.push(choco.join("bin").join(executable));
        }
    }

    #[cfg(not(windows))]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin", "/snap/bin"] {
            candidates.push(Path::new(dir).join(executable));
        }
        if let Some(home) = var("HOME") {
            candidates.push(home.join(".volta/bin").join(executable));
            candidates.push(home.join(".asdf/shims").join(executable));
            candidates.push(home.join(".local/share/mise/shims").join(executable));
            candidates.push(home.join(".local/share/fnm/aliases/default/bin").join(executable));
            candidates.push(home.join("Library/Application Support/fnm/aliases/default/bin").join(executable));
            if let Some(newest) = newest_version_dir(&home.join(".nvm/versions/node")) {
                candidates.push(newest.join("bin").join(executable));
            }
        }
    }
    candidates
}

// Telling the user ---------------------------------------------------------------

fn report(app: &AppHandle, problem: Problem) {
    let log_hint = applog::path().map(|path| format!("\n\nDetails are in {}", path.display())).unwrap_or_default();
    let (title, message, offer_download) = match &problem {
        Problem::NodeMissing => (
            "Node.js is required",
            format!(
                "PrismatiX Studio uses Node.js {MIN_NODE_MAJOR} or newer to read and write your projects, \
                 run the Authoring SDK and the prismatix CLI, but Node.js was not found.\n\n\
                 Install the current Node.js from nodejs.org, then start PrismatiX Studio again."
            ),
            true,
        ),
        Problem::NodeOutdated { version, path } => (
            "Node.js is out of date",
            format!(
                "PrismatiX Studio needs Node.js {MIN_NODE_MAJOR} or newer. The newest one found is {version} \
                 ({}).\n\nInstall the current Node.js from nodejs.org, then start PrismatiX Studio again.",
                path.display()
            ),
            true,
        ),
        Problem::BridgeMissing => (
            "PrismatiX Studio is incomplete",
            format!("The Studio's bridge files (bridge/server.ts) are missing. Reinstall PrismatiX Studio.{log_hint}"),
            false,
        ),
        Problem::Spawn(error) => (
            "PrismatiX Studio could not start",
            format!("Node.js could not be started: {error}{log_hint}"),
            false,
        ),
        Problem::Exited(detail) => (
            "PrismatiX Studio could not start",
            format!("The Studio bridge stopped while starting:\n\n{detail}{log_hint}"),
            false,
        ),
    };
    let handle = app.clone();
    let buttons = if offer_download {
        MessageDialogButtons::OkCancelCustom("Download Node.js".into(), "Quit".into())
    } else {
        MessageDialogButtons::OkCustom("Quit".into())
    };
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Error)
        .buttons(buttons)
        .show(move |confirmed| {
            if offer_download && confirmed {
                let _ = handle.opener().open_url(NODE_DOWNLOAD, None::<&str>);
            }
            handle.exit(1);
        });
}
