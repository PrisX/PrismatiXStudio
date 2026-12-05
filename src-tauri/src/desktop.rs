// What any desktop app does around its window: opening a project handed to
// it (the command line, a second launch, a file association, macOS "open
// with"), the macOS menu, a notice when a long task ends in the background,
// and the logs a problem report collects.
//
// Every way of handing the Studio a path ends in one `open-path` event with
// the paths; paths that arrive before the page listens wait in
// `PendingOpens` until it asks (`launch_paths`).

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_notification::NotificationExt;

use crate::applog;

/// The event the page opens projects from (a list of absolute paths).
pub const OPEN_EVENT: &str = "open-path";
/// The event a native menu item sends to the page (its id).
pub const MENU_EVENT: &str = "native-menu";

#[derive(Default)]
pub struct PendingOpens {
    paths: Mutex<Vec<String>>,
    /// Set once the page asked: later paths are sent to it as events.
    listening: Mutex<bool>,
}

/// The arguments that name something on disk: a project folder or a file in
/// one. Flags, the program itself and links (prismatix://, handled by the
/// deep-link plugin) are left out.
pub fn paths_from_args(args: &[String], cwd: Option<&Path>) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-') && !arg.contains("://"))
        .map(|arg| {
            let path = PathBuf::from(arg);
            match (path.is_absolute(), cwd) {
                (false, Some(cwd)) => cwd.join(path),
                _ => path,
            }
        })
        .filter(|path| path.exists())
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .collect()
}

/// Hands paths to the page now, or keeps them until it asks.
pub fn deliver<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    applog::line(format!("open requested: {}", paths.join(", ")));
    let state = app.state::<PendingOpens>();
    let listening = state.listening.lock().map(|flag| *flag).unwrap_or(false);
    if listening {
        let _ = app.emit(OPEN_EVENT, paths);
    } else if let Ok(mut pending) = state.paths.lock() {
        pending.extend(paths);
    }
}

/// The paths the Studio was started with (or handed before the page was
/// ready); from now on new ones come as `open-path` events.
#[tauri::command]
pub fn launch_paths(state: State<'_, PendingOpens>) -> Vec<String> {
    if let Ok(mut listening) = state.listening.lock() {
        *listening = true;
    }
    state
        .paths
        .lock()
        .map(|mut pending| std::mem::take(&mut *pending))
        .unwrap_or_default()
}

/// A line from the page (console.error, a crash screen) for studio.log.
#[tauri::command]
pub fn log_line(message: String) {
    // One line each, and not the whole of a huge value.
    let mut text: String = message.replace(['\r', '\n'], " ⏎ ");
    if text.len() > 4000 {
        let mut cut = 4000;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
        text.push('…');
    }
    applog::line(format!("[ui] {}", hide_tokens(&text)));
}

/// `token=<value>` (a bridge file URL) becomes `token=[hidden]`: the log never holds the bridge's token.
pub fn hide_tokens(text: &str) -> String {
    const KEY: &str = "token=";
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(KEY) {
        let (before, after) = rest.split_at(at + KEY.len());
        out.push_str(before);
        let end = after
            .find(|c: char| {
                matches!(c, '&' | '"' | '\'' | '<' | '>' | ')' | ']') || c.is_whitespace()
            })
            .unwrap_or(after.len());
        if end > 0 {
            out.push_str("[hidden]");
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

#[derive(Serialize)]
pub struct LogInfo {
    /// The folder the logs are in.
    folder: Option<String>,
    /// The end of studio.log (the shell's and the bridge's lines).
    tail: String,
}

/// Where the logs are and the last `max_bytes` of studio.log (64 KB by default).
#[tauri::command]
pub fn log_info(max_bytes: Option<u64>) -> LogInfo {
    let path = applog::path();
    let tail = path
        .and_then(|path| read_tail(path, max_bytes.unwrap_or(64 * 1024)).ok())
        .unwrap_or_default();
    LogInfo {
        folder: path
            .and_then(|path| path.parent())
            .map(|dir| dir.to_string_lossy().replace('\\', "/")),
        tail,
    }
}

fn read_tail(path: &Path, max_bytes: u64) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let length = file.metadata()?.len();
    let start = length.saturating_sub(max_bytes);
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    // Start at a whole line.
    Ok(if start > 0 {
        text.split_once('\n')
            .map(|(_, rest)| rest.to_owned())
            .unwrap_or(text)
    } else {
        text
    })
}

/// An OS notification (a long task ended while the Studio was in the
/// background). The OS asks the author for permission its own way the first
/// time; a refusal is not an error worth showing.
#[tauri::command]
pub fn notify<R: Runtime>(app: AppHandle<R>, title: String, body: String) {
    if let Err(error) = app.notification().builder().title(title).body(body).show() {
        applog::line(format!("notification not shown: {error}"));
    }
}

/// The macOS menu bar: the app menu routes About, Preferences and Quit into
/// the page (Quit then saves first, as closing the window does), and the
/// Edit menu keeps the text shortcuts (cut, copy, paste, undo) working.
#[cfg(target_os = "macos")]
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
    let name = app.package_info().name.clone();
    let about = MenuItem::with_id(app, "about", format!("About {name}"), true, None::<&str>)?;
    let preferences =
        MenuItem::with_id(app, "preferences", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let quit = MenuItem::with_id(
        app,
        "quit",
        format!("Quit {name}"),
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let app_menu = Submenu::with_items(
        app,
        &name,
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &preferences,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let help_item = MenuItem::with_id(app, "help", format!("{name} Help"), true, None::<&str>)?;
    let help = Submenu::with_items(app, "Help", true, &[&help_item])?;
    Menu::with_items(app, &[&app_menu, &edit, &window, &help])
}

/// Sends a native menu item's id to the page; Quit goes through `request_quit`.
pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id == "quit" {
        request_quit(app);
    } else {
        let _ = app.emit(MENU_EVENT, id.to_owned());
    }
}

// Quitting: the page closes the window the way its close button does (saving
// first, asking about running work). It confirms it got the request
// (`quit_ack`); when it does not within QUIT_ACK_WAIT (the page is gone or
// stuck), the app exits anyway, so Quit always works.

static QUIT_ASKED: AtomicU64 = AtomicU64::new(0);
static QUIT_ACKED: AtomicU64 = AtomicU64::new(0);
static QUITTING: AtomicBool = AtomicBool::new(false);
const QUIT_ACK_WAIT: Duration = Duration::from_secs(4);

/// Whether the app is exiting for good (no more asking the page).
pub fn quitting() -> bool {
    QUITTING.load(Ordering::SeqCst)
}

/// Asks the page to close the window (saving first); exits if it does not answer.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let asked = QUIT_ASKED.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = app.emit(MENU_EVENT, "quit".to_owned());
    let handle = app.clone();
    let _ = std::thread::Builder::new()
        .name("quit".into())
        .spawn(move || {
            std::thread::sleep(QUIT_ACK_WAIT);
            if QUIT_ACKED.load(Ordering::SeqCst) < asked {
                applog::line("quit: the page did not answer; exiting");
                QUITTING.store(true, Ordering::SeqCst);
                handle.exit(0);
            }
        });
}

/// The page got the quit request and is closing the window itself.
#[tauri::command]
pub fn quit_ack() {
    QUIT_ACKED.store(QUIT_ASKED.load(Ordering::SeqCst), Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_never_reach_the_log() {
        assert_eq!(
            hide_tokens("GET /bridge/file?token=ab12&path=x and ?token=zz"),
            "GET /bridge/file?token=[hidden]&path=x and ?token=[hidden]"
        );
        assert_eq!(hide_tokens("no secrets"), "no secrets");
    }

    #[test]
    fn arguments_that_are_not_paths_are_left_out() {
        let dir = std::env::temp_dir();
        let existing = dir.to_string_lossy().into_owned();
        let args = vec![
            "studio.exe".to_owned(),
            "--flag".to_owned(),
            "prismatix://extension/a/b".to_owned(),
            existing.clone(),
            dir.join("surely-not-here-1234")
                .to_string_lossy()
                .into_owned(),
        ];
        assert_eq!(
            paths_from_args(&args, None),
            vec![existing.replace('\\', "/")]
        );
    }

    #[test]
    fn relative_arguments_resolve_against_the_launch_folder() {
        let dir = std::env::temp_dir();
        let name = dir.file_name().unwrap().to_string_lossy().into_owned();
        let parent = dir.parent().unwrap();
        let args = vec!["studio".to_owned(), name.clone()];
        assert_eq!(
            paths_from_args(&args, Some(parent)),
            vec![parent.join(name).to_string_lossy().replace('\\', "/")]
        );
    }
}
