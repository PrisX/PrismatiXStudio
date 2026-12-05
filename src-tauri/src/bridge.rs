// Starts, watches and owns the Node bridge (bridge/server.ts).
//
// The bridge prints `PRISMATIX_BRIDGE {"port":N,"token":"..."}` once it
// listens; the UI asks for that endpoint with the `bridge_endpoint` command
// (it retries until the value is there). The bridge's stdin stays open for
// the life of the app: when the shell exits the pipe closes and the bridge
// exits too, and on a normal exit we also stop it explicitly. What the bridge
// starts ends with it, even when the Studio is killed (process_tree.rs).
//
// A bridge that stops on its own is started again, after 0.5, 1, 2, 4 and
// 8 seconds; after five restarts within two minutes it stays stopped until the
// UI asks for another try (`bridge_restart`). Every start listens on a new
// port with a new token. The UI follows the bridge through the
// `bridge-status` event (and `bridge_status`): restarting, then ready with
// the new endpoint, or failed. A first start that fails is reported in a
// dialog and quits, as nothing in the Studio works without the bridge.
//
// Node.js comes with the app: scripts/fetch-node.mjs puts a pinned runtime in
// <resources>/node/ (node.exe + npm on Windows, bin/node + lib/node_modules/npm
// elsewhere). Its folder goes first on PATH for the bridge, which keeps it
// first for every CLI and package-manager process it starts. A Node.js the
// user installed is only used by a development build (`pnpm tauri dev`), when
// PRISMATIX_SYSTEM_NODE=1 asks for it, or when PRISMATIX_NODE names one.

use std::env;
use std::ffi::OsString;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

use crate::applog;
use crate::process_tree::{self, TreeGuard};

/// The oldest Node.js the bridge supports (it runs TypeScript directly).
const MIN_NODE_MAJOR: u32 = 24;
/// Set to 1 to use the system Node.js instead of the bundled one.
const SYSTEM_NODE_VAR: &str = "PRISMATIX_SYSTEM_NODE";
const HANDSHAKE: &str = "PRISMATIX_BRIDGE ";
/// The token a restarted bridge is asked to keep (bridge/server.ts).
const TOKEN_VAR: &str = "PRISMATIX_BRIDGE_TOKEN";
const NODE_DOWNLOAD: &str = "https://nodejs.org/en/download";
/// The event the UI listens to for the bridge's state (a BridgeStatus).
const STATUS_EVENT: &str = "bridge-status";
/// Waits before each restart; there are as many restarts as delays.
const RESTART_DELAYS_MS: [u64; 5] = [500, 1000, 2000, 4000, 8000];
/// Restarts older than this no longer count against the limit.
const RESTART_WINDOW: Duration = Duration::from_secs(120);

/// The bridge's stdout after its handshake.
type Output = LossyLines<BufReader<ChildStdout>>;

/// The lines of a pipe, decoded leniently: a line that is not valid UTF-8
/// comes through with replacement characters instead of ending the reading,
/// so the pipe keeps draining and the process writing to it never blocks.
struct LossyLines<R>(R);

impl<R: BufRead> Iterator for LossyLines<R> {
    type Item = String;

    fn next(&mut self) -> Option<String> {
        let mut bytes = Vec::new();
        match self.0.read_until(b'\n', &mut bytes) {
            Ok(0) | Err(_) => None,
            Ok(_) => {
                if bytes.last() == Some(&b'\n') {
                    bytes.pop();
                }
                if bytes.last() == Some(&b'\r') {
                    bytes.pop();
                }
                Some(String::from_utf8_lossy(&bytes).into_owned())
            }
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct BridgeEndpoint {
    port: u16,
    token: String,
    /// Which start of the bridge this is (1, 2, ...); not part of the handshake.
    #[serde(default)]
    generation: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Phase {
    Starting,
    Ready,
    Restarting,
    Failed,
}

#[derive(Clone, Serialize)]
pub struct BridgeStatus {
    state: Phase,
    /// Set while ready.
    endpoint: Option<BridgeEndpoint>,
    /// Grows with every change, so the UI can drop an answer older than an
    /// event it already has.
    sequence: u64,
}

impl Default for BridgeStatus {
    fn default() -> Self {
        BridgeStatus {
            state: Phase::Starting,
            endpoint: None,
            sequence: 0,
        }
    }
}

struct BridgeProcess {
    child: Child,
    // Held, never written: closing it is how the bridge learns we are gone.
    stdin: Option<ChildStdin>,
    tree: TreeGuard,
}

#[derive(Default)]
pub struct BridgeState {
    status: Mutex<BridgeStatus>,
    /// The last bridge that became ready: a restarted one gets its token and,
    /// when it is free, its port, so the UI's file URLs keep working.
    previous: Mutex<Option<BridgeEndpoint>>,
    process: Mutex<Option<BridgeProcess>>,
    /// Set once the app is exiting: a bridge that stops then is not restarted.
    stopping: AtomicBool,
    generation: AtomicU32,
    /// `bridge_restart` sets the flag after the restarts ran out; stopping
    /// the app wakes the waiter too.
    retry: (Mutex<bool>, Condvar),
}

/// Where the bridge listens, or null while it is starting or restarting.
#[tauri::command]
pub fn bridge_endpoint(state: State<'_, BridgeState>) -> Option<BridgeEndpoint> {
    state
        .status
        .lock()
        .ok()
        .and_then(|status| status.endpoint.clone())
}

/// The bridge's state, as the `bridge-status` event last reported it.
#[tauri::command]
pub fn bridge_status(state: State<'_, BridgeState>) -> BridgeStatus {
    state
        .status
        .lock()
        .map(|status| status.clone())
        .unwrap_or_default()
}

/// Tries again after the restarts ran out; does nothing otherwise.
#[tauri::command]
pub fn bridge_restart(state: State<'_, BridgeState>) {
    let (flag, signal) = &state.retry;
    if let Ok(mut asked) = flag.lock() {
        *asked = true;
    }
    signal.notify_all();
}

pub fn start(app: AppHandle) {
    thread::Builder::new()
        .name("bridge".into())
        .spawn(move || supervise(app))
        .expect("could not start the bridge thread");
}

pub fn stop(app: &AppHandle) {
    let state = app.state::<BridgeState>();
    state.stopping.store(true, Ordering::SeqCst);
    // Taken so a waiter is either before its check of `stopping` or waiting.
    drop(state.retry.0.lock());
    state.retry.1.notify_all();
    let Some(mut process) = state.process.lock().ok().and_then(|mut slot| slot.take()) else {
        return;
    };
    // Closing stdin lets the bridge exit on its own once the writes in flight
    // have landed (it waits up to 3 s for them); give it a little longer.
    drop(process.stdin.take());
    let deadline = Instant::now() + Duration::from_millis(4000);
    let mut stopped = false;
    while Instant::now() < deadline {
        if let Ok(Some(_)) = process.child.try_wait() {
            stopped = true;
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
    if !stopped {
        let _ = process.child.kill();
        let _ = process.child.wait();
    }
    process.tree.end();
    applog::line(if stopped {
        "bridge stopped"
    } else {
        "bridge killed"
    });
}

fn set_status(app: &AppHandle, state: Phase, endpoint: Option<BridgeEndpoint>) {
    let bridge = app.state::<BridgeState>();
    let Ok(mut slot) = bridge.status.lock() else {
        return;
    };
    let status = BridgeStatus {
        state,
        endpoint,
        sequence: slot.sequence + 1,
    };
    *slot = status.clone();
    // Sent under the lock, so events leave in sequence order.
    if let Err(error) = app.emit(STATUS_EVENT, status) {
        applog::line(format!("bridge: could not tell the UI ({error})"));
    }
}

fn stopping(app: &AppHandle) -> bool {
    app.state::<BridgeState>().stopping.load(Ordering::SeqCst)
}

/// Starts the bridge, then starts it again whenever it stops on its own.
fn supervise(app: AppHandle) {
    let mut output = match launch(&app, 0, None) {
        Ok(output) => output,
        Err(problem) => {
            applog::line(format!("bridge: {}", problem.log_text()));
            if !stopping(&app) {
                report(&app, problem);
            }
            return;
        }
    };
    let mut restarts: Vec<Instant> = Vec::new();
    loop {
        let Some(reason) = watch(&app, output) else {
            return;
        };
        if stopping(&app) {
            return;
        }
        applog::line(format!(
            "bridge: stopped unexpectedly ({reason}); restarting"
        ));
        set_status(&app, Phase::Restarting, None);
        output = match restart(&app, &mut restarts) {
            Some(output) => output,
            None => return,
        };
    }
}

/// Starts the bridge again, waiting longer before each try. None once the app
/// is exiting.
fn restart(app: &AppHandle, restarts: &mut Vec<Instant>) -> Option<Output> {
    loop {
        restarts.retain(|at| at.elapsed() < RESTART_WINDOW);
        if restarts.len() >= RESTART_DELAYS_MS.len() {
            applog::line("bridge: too many restarts; waiting for the UI to ask again");
            // Only a request made after the UI hears of the failure counts.
            if let Ok(mut asked) = app.state::<BridgeState>().retry.0.lock() {
                *asked = false;
            }
            set_status(app, Phase::Failed, None);
            if !wait_for_retry(app) {
                return None;
            }
            applog::line("bridge: trying again");
            restarts.clear();
            set_status(app, Phase::Restarting, None);
        }
        if !pause(
            app,
            Duration::from_millis(RESTART_DELAYS_MS[restarts.len()]),
        ) {
            return None;
        }
        restarts.push(Instant::now());
        match relaunch(app) {
            Ok(output) => return Some(output),
            Err(problem) => applog::line(format!("bridge: restart failed: {}", problem.log_text())),
        }
        if stopping(app) {
            return None;
        }
    }
}

/// Starts a bridge with the last one's token, on its port when that is still
/// free and on another one otherwise.
fn relaunch(app: &AppHandle) -> Result<Output, Problem> {
    let previous = app
        .state::<BridgeState>()
        .previous
        .lock()
        .ok()
        .and_then(|previous| previous.clone());
    let Some(previous) = previous else {
        return launch(app, 0, None);
    };
    match launch(app, previous.port, Some(&previous.token)) {
        Err(Problem::Exited(detail)) if !stopping(app) => {
            applog::line(format!(
                "bridge: did not start on port {} ({detail}); trying another port",
                previous.port
            ));
            launch(app, 0, Some(&previous.token))
        }
        result => result,
    }
}

/// Sleeps for `delay`; false when the app started exiting meanwhile.
fn pause(app: &AppHandle, delay: Duration) -> bool {
    let state = app.state::<BridgeState>();
    let (flag, signal) = &state.retry;
    let deadline = Instant::now() + delay;
    let Ok(mut guard) = flag.lock() else {
        return false;
    };
    while !state.stopping.load(Ordering::SeqCst) {
        let now = Instant::now();
        if now >= deadline {
            return true;
        }
        guard = match signal.wait_timeout(guard, deadline - now) {
            Ok((guard, _)) => guard,
            Err(_) => return false,
        };
    }
    false
}

/// Blocks until `bridge_restart` (true) or the app exits (false).
fn wait_for_retry(app: &AppHandle) -> bool {
    let state = app.state::<BridgeState>();
    let (flag, signal) = &state.retry;
    let Ok(mut asked) = flag.lock() else {
        return false;
    };
    while !*asked {
        if state.stopping.load(Ordering::SeqCst) {
            return false;
        }
        asked = match signal.wait(asked) {
            Ok(asked) => asked,
            Err(_) => return false,
        };
    }
    *asked = false;
    !state.stopping.load(Ordering::SeqCst)
}

/// Waits for the bridge to end, forwarding its output to the log meanwhile.
/// Returns why it ended, or None when `stop` took it.
fn watch(app: &AppHandle, lines: Output) -> Option<String> {
    // Drained apart from the wait: the bridge must never block on a full
    // pipe, and on Windows a program it started can keep the pipe open after
    // the bridge itself is gone.
    thread::Builder::new()
        .name("bridge-stdout".into())
        .spawn(move || {
            for line in lines {
                applog::line(format!("[bridge] {line}"));
            }
            applog::line("bridge: output closed");
        })
        .ok();
    let state = app.state::<BridgeState>();
    loop {
        thread::sleep(Duration::from_millis(250));
        if state.stopping.load(Ordering::SeqCst) {
            return None;
        }
        let mut slot = state.process.lock().ok()?;
        let process = slot.as_mut()?;
        let reason = match process.child.try_wait() {
            Ok(None) => continue,
            Ok(Some(status)) => status.to_string(),
            Err(error) => format!("cannot be waited for: {error}"),
        };
        let mut process = slot.take()?;
        drop(slot);
        let _ = process.child.kill();
        let _ = process.child.wait();
        process.tree.end();
        return Some(reason);
    }
}

enum Problem {
    NodeMissing,
    NodeOutdated {
        version: String,
        path: PathBuf,
    },
    /// PRISMATIX_NODE names something that does not run as Node.js.
    NodeUnusable(PathBuf),
    /// A release without its <resources>/node runtime.
    BundledNodeMissing,
    BridgeMissing,
    Spawn(std::io::Error),
    Exited(String),
}

impl Problem {
    fn log_text(&self) -> String {
        match self {
            Problem::NodeMissing => "Node.js was not found".into(),
            Problem::NodeOutdated { version, path } => {
                format!(
                    "Node.js {version} at {} is older than {MIN_NODE_MAJOR}",
                    path.display()
                )
            }
            Problem::NodeUnusable(path) => {
                format!("PRISMATIX_NODE={} is not a usable Node.js", path.display())
            }
            Problem::BundledNodeMissing => "the bundled Node.js (resources/node) is missing".into(),
            Problem::BridgeMissing => "bridge/server.ts was not found".into(),
            Problem::Spawn(error) => format!("could not start node: {error}"),
            Problem::Exited(detail) => format!("exited before it was ready: {detail}"),
        }
    }
}

/// Starts the bridge (on `port`, 0 for any) and waits for its handshake.
/// Returns its remaining output, which the caller reads until the bridge ends.
/// `token` asks the bridge to accept that token instead of making one; it
/// travels in the environment (PRISMATIX_BRIDGE_TOKEN), which other users
/// cannot read, unlike the command line. The handshake says what the bridge
/// actually uses.
fn launch(app: &AppHandle, port: u16, token: Option<&str>) -> Result<Output, Problem> {
    let node = find_node(app)?;
    let directory = bridge_directory(app).ok_or(Problem::BridgeMissing)?;
    applog::line(format!(
        "bridge: node {} ({}) at {}, sources in {}",
        node.version,
        node.source.label(),
        node.path.display(),
        directory.display()
    ));

    let mut command = Command::new(&node.path);
    command
        .arg("--disable-warning=ExperimentalWarning")
        .arg(directory.join("server.ts"))
        .arg("--port")
        .arg(port.to_string())
        .current_dir(&directory)
        .env("PATH", path_with(node.path.parent()))
        .env("PRISMATIX_STUDIO_SHELL", "tauri")
        .env("PRISMATIX_NODE_SOURCE", node.source.label())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(token) = token {
        command.env(TOKEN_VAR, token);
    } else {
        command.env_remove(TOKEN_VAR);
    }
    // A development build's page comes from Vite (tauri.conf.json devUrl); a
    // released one only from the app itself, so the bridge takes no other page.
    #[cfg(debug_assertions)]
    command.env(
        "PRISMATIX_DEV_ORIGINS",
        "http://localhost:1420,http://127.0.0.1:1420",
    );
    #[cfg(not(debug_assertions))]
    command.env_remove("PRISMATIX_DEV_ORIGINS");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    process_tree::prepare(&mut command);

    let mut child = command.spawn().map_err(Problem::Spawn)?;
    let tree = process_tree::guard(&child);
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let stdin = child.stdin.take();
    let pid = child.id();
    applog::line(format!("bridge: started (pid {pid})"));

    // Keep the most recent stderr lines for an error message.
    let recent = Arc::new(Mutex::new(Vec::<String>::new()));
    {
        let recent = recent.clone();
        thread::Builder::new()
            .name("bridge-stderr".into())
            .spawn(move || {
                for line in LossyLines(BufReader::new(stderr)) {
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

    {
        let state = app.state::<BridgeState>();
        let mut process = BridgeProcess { child, stdin, tree };
        let Ok(mut slot) = state.process.lock() else {
            let _ = process.child.kill();
            process.tree.end();
            return Err(Problem::Exited("the bridge state is unusable".into()));
        };
        // `stop` ran while this one was starting: it found nothing to stop.
        if state.stopping.load(Ordering::SeqCst) {
            drop(slot);
            let _ = process.child.kill();
            let _ = process.child.wait();
            process.tree.end();
            return Err(Problem::Exited("the Studio is closing".into()));
        }
        *slot = Some(process);
    }
    let handshake_timer = handshake_timeout(app.clone(), pid);

    let mut lines = LossyLines(BufReader::new(stdout));
    let mut ready = None;
    for line in lines.by_ref() {
        if let Some(json) = line.strip_prefix(HANDSHAKE) {
            match serde_json::from_str::<BridgeEndpoint>(json.trim()) {
                Ok(endpoint) => {
                    applog::line(format!("bridge: listening on 127.0.0.1:{}", endpoint.port));
                    ready = Some(endpoint);
                    break;
                }
                Err(error) => applog::line(format!("bridge: unreadable handshake ({error})")),
            }
        } else {
            applog::line(format!("[bridge] {line}"));
        }
    }
    handshake_timer.store(true, Ordering::SeqCst);

    let Some(mut endpoint) = ready else {
        // stdout closed: the process is gone. Give stderr a moment to flush.
        thread::sleep(Duration::from_millis(200));
        let detail = recent
            .lock()
            .map(|lines| lines.join("\n"))
            .unwrap_or_default();
        if let Ok(mut slot) = app.state::<BridgeState>().process.lock() {
            if slot
                .as_ref()
                .is_some_and(|process| process.child.id() == pid)
            {
                if let Some(mut process) = slot.take() {
                    let _ = process.child.kill();
                    let _ = process.child.wait();
                    process.tree.end();
                }
            }
        }
        return Err(Problem::Exited(if detail.is_empty() {
            "no output".into()
        } else {
            detail
        }));
    };

    let state = app.state::<BridgeState>();
    endpoint.generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    if let Ok(mut previous) = state.previous.lock() {
        *previous = Some(endpoint.clone());
    }
    set_status(app, Phase::Ready, Some(endpoint));
    Ok(lines)
}

/// Kills bridge `pid` when it has not answered within a minute, which ends
/// the wait for its handshake. Set the returned flag once it has answered.
fn handshake_timeout(app: AppHandle, pid: u32) -> Arc<AtomicBool> {
    let answered = Arc::new(AtomicBool::new(false));
    let flag = answered.clone();
    thread::Builder::new()
        .name("bridge-handshake".into())
        .spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(60);
            while Instant::now() < deadline {
                if flag.load(Ordering::SeqCst) {
                    return;
                }
                thread::sleep(Duration::from_millis(250));
            }
            if flag.load(Ordering::SeqCst) {
                return;
            }
            if let Ok(mut slot) = app.state::<BridgeState>().process.lock() {
                if let Some(process) = slot.as_mut().filter(|process| process.child.id() == pid) {
                    applog::line("bridge: no handshake within 60 s; stopping it");
                    let _ = process.child.kill();
                }
            }
        })
        .ok();
    answered
}

/// bridge/ next to the sources in development, the bundled copy otherwise.
/// PRISMATIX_BRIDGE_DIR overrides both.
fn bridge_directory(app: &AppHandle) -> Option<PathBuf> {
    let has_server = |dir: &Path| dir.join("server.ts").is_file();
    if let Some(dir) =
        env::var_os("PRISMATIX_BRIDGE_DIR").map(|dir| without_verbatim_prefix(PathBuf::from(dir)))
    {
        if has_server(&dir) {
            return Some(dir);
        }
    }
    let source = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(|repo| repo.join("bridge"));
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

/// PATH with `directory` first (and nowhere else).
fn path_with(directory: Option<&Path>) -> OsString {
    let mut paths: Vec<PathBuf> = directory.map(Path::to_path_buf).into_iter().collect();
    if let Some(current) = env::var_os("PATH") {
        paths.extend(env::split_paths(&current).filter(|entry| Some(entry.as_path()) != directory));
    }
    env::join_paths(paths).unwrap_or_else(|_| env::var_os("PATH").unwrap_or_default())
}

// Finding Node.js ----------------------------------------------------------------

#[derive(Clone, Copy)]
enum NodeSource {
    Bundled,
    /// PRISMATIX_NODE
    Explicit,
    System,
}

impl NodeSource {
    fn label(self) -> &'static str {
        match self {
            NodeSource::Bundled => "bundled",
            NodeSource::Explicit => "PRISMATIX_NODE",
            NodeSource::System => "system",
        }
    }
}

struct Node {
    path: PathBuf,
    version: String,
    source: NodeSource,
}

/// PRISMATIX_NODE when set, else the bundled runtime; the system's Node.js only
/// in a development build or when PRISMATIX_SYSTEM_NODE=1.
fn find_node(app: &AppHandle) -> Result<Node, Problem> {
    if let Some(explicit) = env::var_os("PRISMATIX_NODE").filter(|value| !value.is_empty()) {
        let path = PathBuf::from(explicit);
        let version = node_version(&path).ok_or_else(|| Problem::NodeUnusable(path.clone()))?;
        if major(&version) < MIN_NODE_MAJOR {
            return Err(Problem::NodeOutdated { version, path });
        }
        return Ok(Node {
            path,
            version,
            source: NodeSource::Explicit,
        });
    }
    let wants_system = env::var_os(SYSTEM_NODE_VAR).is_some_and(|value| value == "1");
    if !wants_system {
        for path in bundled_node_candidates(app) {
            if !path.is_file() {
                continue;
            }
            match node_version(&path) {
                Some(version) => {
                    return Ok(Node {
                        path,
                        version,
                        source: NodeSource::Bundled,
                    })
                }
                None => applog::line(format!(
                    "bridge: bundled node at {} does not run",
                    path.display()
                )),
            }
        }
    }
    if wants_system || tauri::is_dev() {
        let (path, version) = find_system_node()?;
        return Ok(Node {
            path,
            version,
            source: NodeSource::System,
        });
    }
    Err(Problem::BundledNodeMissing)
}

/// <resources>/node, and in development the fetched copy in src-tauri/node-runtime.
fn bundled_node_candidates(app: &AppHandle) -> Vec<PathBuf> {
    let executable = if cfg!(windows) {
        PathBuf::from("node.exe")
    } else {
        Path::new("bin").join("node")
    };
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        roots.push(without_verbatim_prefix(resources.join("node")));
    }
    if tauri::is_dev() {
        roots.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("node-runtime"));
    }
    roots
        .into_iter()
        .map(|root| root.join(&executable))
        .collect()
}

/// The first Node.js >= 24 on PATH or in a usual install location. Apps started
/// from Finder or the Start menu often get a shorter PATH than a terminal, so
/// the version managers' and installers' folders are searched too.
fn find_system_node() -> Result<(PathBuf, String), Problem> {
    let mut outdated: Option<(String, PathBuf)> = None;
    let mut seen: Vec<PathBuf> = Vec::new();
    let found = {
        let mut check = |candidate: PathBuf| -> Option<(PathBuf, String)> {
            if !candidate.is_file() || seen.contains(&candidate) {
                return None;
            }
            seen.push(candidate.clone());
            let version = node_version(&candidate)?;
            if major(&version) >= MIN_NODE_MAJOR {
                return Some((candidate, version));
            }
            if outdated
                .as_ref()
                .map_or(true, |(best, _)| major(&version) > major(best))
            {
                outdated = Some((version, candidate));
            }
            None
        };
        let found = node_candidates().into_iter().find_map(&mut check);
        #[cfg(not(windows))]
        let found = found.or_else(|| login_shell_node().and_then(&mut check));
        found
    };
    if let Some(found) = found {
        return Ok(found);
    }
    match outdated {
        Some((version, path)) => Err(Problem::NodeOutdated { version, path }),
        None => Err(Problem::NodeMissing),
    }
}

/// Last resort on macOS/Linux: ask the user's login shell, which sources
/// their profile (nvm, fnm and friends set PATH there).
#[cfg(not(windows))]
fn login_shell_node() -> Option<PathBuf> {
    let shell = env::var_os("SHELL")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/bin/zsh"));
    let output = Command::new(shell)
        .args(["-ilc", "command -v node"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    text.lines()
        .map(str::trim)
        .rfind(|line| line.starts_with('/'))
        .map(PathBuf::from)
}

fn node_version(node: &Path) -> Option<String> {
    let mut command = Command::new(node);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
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
    version
        .trim_start_matches('v')
        .split('.')
        .next()
        .and_then(|part| part.parse().ok())
        .unwrap_or(0)
}

/// Highest-versioned child directory named like `v24.1.0` / `24.1.0`.
fn newest_version_dir(parent: &Path) -> Option<PathBuf> {
    let key = |name: &str| -> Option<(u32, u32, u32)> {
        let mut parts = name
            .trim_start_matches('v')
            .split('.')
            .map(|part| part.parse::<u32>().ok());
        Some((
            parts.next()??,
            parts.next().flatten().unwrap_or(0),
            parts.next().flatten().unwrap_or(0),
        ))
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
        if let Some(dir) =
            var("NVM_HOME").or_else(|| var("APPDATA").map(|appdata| appdata.join("nvm")))
        {
            if let Some(newest) = newest_version_dir(&dir) {
                candidates.push(newest.join(executable));
            }
        }
        if let Some(local) = var("LOCALAPPDATA") {
            candidates.push(local.join("Programs").join("nodejs").join(executable));
            candidates.push(local.join("Volta").join("bin").join(executable));
            candidates.push(
                local
                    .join("fnm")
                    .join("aliases")
                    .join("default")
                    .join(executable),
            );
        }
        if let Some(appdata) = var("APPDATA") {
            candidates.push(
                appdata
                    .join("fnm")
                    .join("aliases")
                    .join("default")
                    .join(executable),
            );
        }
        if let Some(home) = var("USERPROFILE") {
            for app in ["nodejs", "nodejs-lts"] {
                candidates.push(
                    home.join("scoop")
                        .join("apps")
                        .join(app)
                        .join("current")
                        .join(executable),
                );
            }
            candidates.push(home.join("scoop").join("shims").join(executable));
        }
        if let Some(choco) = var("ChocolateyInstall") {
            candidates.push(choco.join("bin").join(executable));
        }
    }

    #[cfg(not(windows))]
    {
        for dir in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/opt/local/bin",
            "/usr/bin",
            "/snap/bin",
        ] {
            candidates.push(Path::new(dir).join(executable));
        }
        if let Some(home) = var("HOME") {
            candidates.push(home.join(".volta/bin").join(executable));
            candidates.push(home.join(".asdf/shims").join(executable));
            candidates.push(home.join(".local/share/mise/shims").join(executable));
            candidates.push(
                home.join(".local/share/fnm/aliases/default/bin")
                    .join(executable),
            );
            candidates.push(
                home.join("Library/Application Support/fnm/aliases/default/bin")
                    .join(executable),
            );
            if let Some(newest) = newest_version_dir(&home.join(".nvm/versions/node")) {
                candidates.push(newest.join("bin").join(executable));
            }
        }
    }
    candidates
}

// Telling the user ---------------------------------------------------------------

fn report(app: &AppHandle, problem: Problem) {
    let log_hint = applog::path()
        .map(|path| format!("\n\nDetails are in {}", path.display()))
        .unwrap_or_default();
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
        Problem::NodeUnusable(path) => (
            "Node.js could not be started",
            format!(
                "PRISMATIX_NODE is set to {}, which does not run as Node.js. Correct or remove the variable, \
                 then start PrismatiX Studio again.{log_hint}",
                path.display()
            ),
            false,
        ),
        Problem::BundledNodeMissing => (
            "PrismatiX Studio is incomplete",
            format!("The Node.js runtime that comes with PrismatiX Studio (node/) is missing. Reinstall PrismatiX Studio.{log_hint}"),
            false,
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
