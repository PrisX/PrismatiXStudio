// Self-update: asks for the newest Studio, downloads it in the background
// and, when the author says so, installs it and starts the Studio again.
//
// The manifest is the latest.json the build workflow assembles for every
// platform and a release carries (.github/workflows/build.yml,
// docs/releasing.md). Every download is checked against the public key the
// build carries (`plugins.updater.pubkey`, merged in by CI from a repository
// variable) and must be signed for the version the manifest announces
// (`requireSignedVersion` in tauri.conf.json).
//
// What a build can do (`update_support`):
// - "install": checks, downloads and installs itself: Windows (NSIS or MSI),
//   a Linux AppImage, and a macOS app CI signed and notarized (it compiles
//   with PRISMATIX_MACOS_SELF_UPDATE=1).
// - "notify": checks and says that a newer version exists, which the author
//   downloads by hand: a .deb or .rpm, a macOS app that is not notarized, a
//   release binary run outside an installer.
// - "off": never asks. A development run, and a build without a public key
//   (local builds, forks).
//
// Nothing here runs on its own: the UI decides when to check (src/lib/update/).
// A check or download that fails is written to the app log and returned as an
// error the UI keeps to itself.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::utils::config::BundleType;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{RemoteRelease, Update, UpdaterExt};

use crate::applog;

// Where updates come from. These three addresses are the only place that
// names them; when the project's website moves, change them here
// (docs/releasing.md). A build that sets `plugins.updater.endpoints` asks
// there instead of MANIFEST_URL (a local test of an update).
macro_rules! releases {
    () => {
        "https://github.com/PrisX/PrismatiXStudio/releases"
    };
}
/// The latest.json of the newest release, which says whether a newer version exists.
pub const MANIFEST_URL: &str = concat!(releases!(), "/latest/download/latest.json");
/// Where a person downloads the Studio by hand, for builds that cannot
/// replace themselves.
pub const DOWNLOAD_PAGE: &str = concat!(releases!(), "/latest");
/// A version's full release notes, `{version}` replaced.
pub const NOTES_PAGE: &str = concat!(releases!(), "/tag/v{version}");

fn notes_page(version: &str) -> String {
    NOTES_PAGE.replace("{version}", version)
}

/// Longest a check waits for the manifest.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// Longest a download may take (the installer carries the engine).
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);
/// How often download progress reaches the UI.
const PROGRESS_EVERY: Duration = Duration::from_millis(150);

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Install,
    Notify,
    Off,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSupport {
    /// This Studio's version.
    current: String,
    mode: Mode,
    /// Why the mode is not "install": development, no-key, package, macos,
    /// unbundled.
    reason: Option<&'static str>,
    download_page: &'static str,
    /// This version's full release notes.
    notes_page: String,
}

/// A newer release, as the manifest describes it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    version: String,
    notes: Option<String>,
    /// Seconds since 1970, when the manifest has a date.
    date: Option<i64>,
    /// The release's full notes: the manifest's `page`, else NOTES_PAGE.
    page: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    received: u64,
    total: Option<u64>,
}

#[derive(Default)]
pub struct UpdateState {
    /// The update the last check found, in "install" mode.
    pending: Mutex<Option<Update>>,
    /// Its package, downloaded and verified: (version, bytes).
    downloaded: Mutex<Option<(String, Vec<u8>)>>,
    /// Set once the Windows installer is about to start (the bridge is stopped).
    leaving: Arc<AtomicBool>,
}

fn configured(app: &AppHandle, key: &str) -> Option<serde_json::Value> {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get(key))
        .cloned()
}

fn support(app: &AppHandle) -> (Mode, Option<&'static str>) {
    if cfg!(debug_assertions) {
        return (Mode::Off, Some("development"));
    }
    let key = configured(app, "pubkey");
    let has_key = key
        .as_ref()
        .and_then(|value| value.as_str())
        .is_some_and(|value| !value.trim().is_empty());
    if !has_key {
        return (Mode::Off, Some("no-key"));
    }
    match tauri::utils::platform::bundle_type() {
        Some(BundleType::Nsis | BundleType::Msi | BundleType::AppImage) => (Mode::Install, None),
        Some(BundleType::App | BundleType::Dmg) => {
            if option_env!("PRISMATIX_MACOS_SELF_UPDATE") == Some("1") {
                (Mode::Install, None)
            } else {
                (Mode::Notify, Some("macos"))
            }
        }
        Some(BundleType::Deb | BundleType::Rpm) => (Mode::Notify, Some("package")),
        None => (Mode::Notify, Some("unbundled")),
    }
}

fn failed(what: &str, error: impl std::fmt::Display) -> String {
    let message = format!("update: {what} failed: {error}");
    applog::line(&message);
    message
}

#[tauri::command]
pub fn update_support(app: AppHandle) -> UpdateSupport {
    let (mode, reason) = support(&app);
    let current = app.package_info().version.to_string();
    UpdateSupport {
        notes_page: notes_page(&current),
        current,
        mode,
        reason,
        download_page: DOWNLOAD_PAGE,
    }
}

/// Asks the manifest for a newer version; None when there is none (or this
/// build does not ask).
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, UpdateState>,
) -> Result<Option<Release>, String> {
    let (mode, _) = support(&app);
    if mode == Mode::Off {
        return Ok(None);
    }
    // The comparator sees every release the manifest announces: in "notify"
    // mode it keeps the newer one and declines it, so the check never looks
    // for a package this build could not install.
    let seen: Arc<Mutex<Option<RemoteRelease>>> = Arc::default();
    let record = Arc::clone(&seen);
    let install = mode == Mode::Install;
    let mut builder = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .version_comparator(move |current, release| {
            let newer = release.version > current;
            if newer {
                if let Ok(mut slot) = record.lock() {
                    *slot = Some(release);
                }
            }
            newer && install
        });
    // Windows: the installer replaces files the bridge's Node.js holds open,
    // so the bridge stops (closing its writes) before the installer starts.
    let handle = app.clone();
    let leaving = Arc::clone(&state.leaving);
    builder = builder.on_before_exit(move || {
        leaving.store(true, Ordering::SeqCst);
        crate::bridge::stop(&handle);
        handle.cleanup_before_exit();
    });
    let custom = configured(&app, "endpoints")
        .and_then(|value| value.as_array().map(|list| !list.is_empty()))
        .unwrap_or(false);
    if !custom {
        let url = MANIFEST_URL
            .parse()
            .map_err(|error| failed("reading the manifest address", error))?;
        builder = builder
            .endpoints(vec![url])
            .map_err(|error| failed("setting the manifest address", error))?;
    }
    let updater = builder
        .build()
        .map_err(|error| failed("preparing the check", error))?;
    let found = updater
        .check()
        .await
        .map_err(|error| failed("checking for updates", error))?;

    if let Some(update) = found {
        let release = Release {
            version: update.version.clone(),
            notes: update.body.clone(),
            date: update.date.map(|date| date.unix_timestamp()),
            page: update
                .raw_json
                .get("page")
                .and_then(|page| page.as_str())
                .map_or_else(|| notes_page(&update.version), str::to_owned),
        };
        applog::line(format!(
            "update: PrismatiX Studio {} is available",
            release.version
        ));
        if let Ok(mut downloaded) = state.downloaded.lock() {
            if downloaded
                .as_ref()
                .is_some_and(|(version, _)| *version != update.version)
            {
                *downloaded = None;
            }
        }
        if let Ok(mut pending) = state.pending.lock() {
            *pending = Some(update);
        }
        return Ok(Some(release));
    }
    let newer = seen.lock().ok().and_then(|mut slot| slot.take());
    Ok(newer.map(|release| {
        applog::line(format!(
            "update: PrismatiX Studio {} is available (download it by hand)",
            release.version
        ));
        let version = release.version.to_string();
        Release {
            page: notes_page(&version),
            version,
            notes: release.notes,
            date: release.pub_date.map(|date| date.unix_timestamp()),
        }
    }))
}

/// Downloads and verifies the update the last check found, reporting progress.
#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    state: State<'_, UpdateState>,
    on_progress: Channel<Progress>,
) -> Result<(), String> {
    if support(&app).0 != Mode::Install {
        return Err(failed("downloading", "this build does not install updates"));
    }
    let Some(mut update) = state.pending.lock().ok().and_then(|slot| slot.clone()) else {
        return Err(failed("downloading", "no update was found first"));
    };
    let ready = state.downloaded.lock().ok().is_some_and(|slot| {
        slot.as_ref()
            .is_some_and(|(version, _)| *version == update.version)
    });
    if ready {
        return Ok(());
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    applog::line(format!("update: downloading {}", update.download_url));
    let mut received: u64 = 0;
    let mut sent = Instant::now();
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if sent.elapsed() >= PROGRESS_EVERY || total == Some(received) {
                    sent = Instant::now();
                    let _ = on_progress.send(Progress { received, total });
                }
            },
            || {},
        )
        .await
        .map_err(|error| failed("downloading", error))?;
    applog::line(format!(
        "update: {} downloaded and verified",
        update.version
    ));
    if let Ok(mut slot) = state.downloaded.lock() {
        *slot = Some((update.version.clone(), bytes));
    }
    Ok(())
}

/// Installs the downloaded update and starts the Studio again. The UI saves
/// every open file first. On Windows the installer takes over (it starts the
/// Studio when it is done); elsewhere the new version replaces this one in
/// place and the Studio restarts.
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    if support(&app).0 != Mode::Install {
        return Err(failed("installing", "this build does not install updates"));
    }
    let Some(update) = state.pending.lock().ok().and_then(|slot| slot.clone()) else {
        return Err(failed("installing", "no update was found first"));
    };
    // The package stays in memory until the Studio exits, so an install that
    // fails can be tried again without downloading it again.
    let downloaded = state
        .downloaded
        .lock()
        .map_err(|error| failed("installing", error))?;
    let Some((_, bytes)) = downloaded
        .as_ref()
        .filter(|(version, _)| *version == update.version)
    else {
        return Err(failed("installing", "the update was not downloaded"));
    };
    // Checked before anything stops, so a bad package leaves the Studio as it is.
    update
        .verify(bytes)
        .map_err(|error| failed("verifying the download", error))?;
    applog::line(format!(
        "update: installing PrismatiX Studio {} over {}",
        update.version, update.current_version
    ));
    match update.install(bytes) {
        Ok(()) => {
            applog::line("update: installed; restarting");
            app.restart()
        }
        Err(error) => {
            let message = failed("installing", error);
            // The bridge already stopped for the installer: start afresh on
            // this version rather than stay without it.
            if state.leaving.load(Ordering::SeqCst) {
                app.restart()
            }
            Err(message)
        }
    }
}
