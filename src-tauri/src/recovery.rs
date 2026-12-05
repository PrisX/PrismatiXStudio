// The recovery journal: the text of documents whose edits have not reached
// the disk for a couple of seconds (a save failing, the bridge down), kept
// under the Studio's own local (not roaming) data folder so it survives the
// app or the computer stopping. It does not go through the bridge, which may
// be what is down. The next open of the project offers each file back (src/
// lib/project/recovery.ts); an entry is removed once its file saves.
//
//   <local app data>/recovery/<project hash>/<file hash>.json
//     {"project": "...", "path": "...", "text": "...", "baseHash": "...", "at": ms}
//
// Kept small: at most MAX_ENTRIES files per project and MAX_TEXT bytes each
// (a larger text is refused with `too-large`, and the page says so). The
// commands are async, so the file work runs off the main thread.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};
use tokio::fs;

const MAX_ENTRIES: usize = 100;
pub const MAX_TEXT: usize = 8 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    project: String,
    path: String,
    text: String,
    /// Hash of the text the file held when the edits began (what the editor last loaded or saved).
    #[serde(default)]
    base_hash: Option<String>,
    at: u64,
}

/// FNV-1a, 64 bit: a stable file name for a path (case folded, as Windows compares paths).
fn key(value: &str) -> String {
    let normal = value.replace('\\', "/");
    let normal = if cfg!(windows) {
        normal.to_lowercase()
    } else {
        normal
    };
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in normal.trim_end_matches('/').bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn folder<R: Runtime>(app: &AppHandle<R>, project: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(base.join("recovery").join(key(project)))
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// The journal files of a project with their modification times, from the directory alone.
async fn files_in(dir: &Path) -> Vec<(PathBuf, SystemTime)> {
    let mut found = Vec::new();
    let Ok(mut read) = fs::read_dir(dir).await else {
        return found;
    };
    while let Ok(Some(item)) = read.next_entry().await {
        let path = item.path();
        if path.extension().map_or(true, |ext| ext != "json") {
            continue;
        }
        let modified = item
            .metadata()
            .await
            .and_then(|meta| meta.modified())
            .unwrap_or(UNIX_EPOCH);
        found.push((path, modified));
    }
    found
}

/// Keeps the newest text of one file; drops the oldest entries beyond the limit.
#[tauri::command]
pub async fn recovery_write<R: Runtime>(
    app: AppHandle<R>,
    project: String,
    path: String,
    text: String,
    base_hash: Option<String>,
) -> Result<(), String> {
    if text.len() > MAX_TEXT {
        return Err("too-large".into());
    }
    let dir = folder(&app, &project)?;
    fs::create_dir_all(&dir)
        .await
        .map_err(|error| error.to_string())?;
    let entry = Entry {
        project,
        path: path.clone(),
        text,
        base_hash,
        at: now(),
    };
    let body = serde_json::to_vec(&entry).map_err(|error| error.to_string())?;
    let name = key(&path);
    let target = dir.join(format!("{name}.json"));
    let temporary = dir.join(format!("{name}.json.tmp"));
    fs::write(&temporary, body)
        .await
        .map_err(|error| error.to_string())?;
    fs::rename(&temporary, &target)
        .await
        .map_err(|error| error.to_string())?;
    let mut files = files_in(&dir).await;
    if files.len() > MAX_ENTRIES {
        files.sort_by_key(|(_, modified)| *modified);
        let extra = files.len() - MAX_ENTRIES;
        for (file, _) in files.into_iter().take(extra) {
            let _ = fs::remove_file(file).await;
        }
    }
    Ok(())
}

/// Forgets one file's text (it saved, or the author restored or discarded it).
#[tauri::command]
pub async fn recovery_remove<R: Runtime>(
    app: AppHandle<R>,
    project: String,
    path: String,
) -> Result<(), String> {
    let dir = folder(&app, &project)?;
    match fs::remove_file(dir.join(format!("{}.json", key(&path)))).await {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
    }
    // An empty project folder goes too.
    let _ = fs::remove_dir(&dir).await;
    Ok(())
}

/// The texts kept for a project, newest first.
#[tauri::command]
pub async fn recovery_list<R: Runtime>(
    app: AppHandle<R>,
    project: String,
) -> Result<Vec<Entry>, String> {
    let dir = folder(&app, &project)?;
    let mut entries = Vec::new();
    for (file, _) in files_in(&dir).await {
        let Ok(bytes) = fs::read(&file).await else {
            continue;
        };
        if let Ok(entry) = serde_json::from_slice::<Entry>(&bytes) {
            entries.push(entry);
        }
    }
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.at));
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::key;

    #[test]
    fn keys_are_stable_and_ignore_slashes_at_the_end() {
        assert_eq!(key("C:/Games/demo"), key("C:/Games/demo/"));
        assert_eq!(key("C:\\Games\\demo"), key("C:/Games/demo"));
        assert_ne!(key("C:/Games/demo"), key("C:/Games/demo2"));
        assert_eq!(key("a").len(), 16);
    }
}
