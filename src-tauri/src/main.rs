// PrismatiX Studio desktop shell. The window hosts the React UI; everything
// that touches the disk, the Authoring SDK or the CLI happens in the Node
// bridge (bridge/server.ts), which this shell starts and owns.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod applog;
mod bridge;
mod process_tree;
mod update;

use tauri::{Manager, RunEvent};

fn main() {
    let app = tauri::Builder::default()
        // First: a second launch (a prismatix:// link clicked in the browser)
        // hands its link to this Studio and brings the window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Self-update (update.rs); it does nothing without a public key.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(bridge::BridgeState::default())
        .manage(update::UpdateState::default())
        .on_window_event(|window, event| {
            #[cfg(target_os = "windows")]
            if let tauri::WindowEvent::Resized(_) = event {
                follow_minimized(window);
            }
            #[cfg(not(target_os = "windows"))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            bridge::bridge_endpoint,
            bridge::bridge_status,
            bridge::bridge_restart,
            update::update_support,
            update::update_check,
            update::update_download,
            update::update_install
        ])
        .setup(|app| {
            applog::init(app.handle());
            applog::line(format!(
                "PrismatiX Studio {} starting ({} {})",
                app.package_info().version,
                std::env::consts::OS,
                std::env::consts::ARCH
            ));
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                apply_window_effects(&window);
            }
            register_links(app);
            bridge::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building PrismatiX Studio");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            bridge::stop(handle);
            applog::line("PrismatiX Studio exited");
        }
    });
}

/// The installer registers prismatix:// links; a development or portable
/// build registers itself here (for this user), so links reach whichever
/// Studio ran last. macOS takes the scheme from the bundle only.
fn register_links(app: &tauri::App) {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        use tauri_plugin_deep_link::DeepLinkExt;
        match app.deep_link().register_all() {
            Ok(()) => applog::line("prismatix:// links registered"),
            Err(error) => applog::line(format!("prismatix:// links not registered: {error}")),
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    let _ = app;
}

/// WebView2 keeps drawing a minimized window as if it were on screen (its
/// page stays "visible", animations and timers run at full rate) unless the
/// host says otherwise. Hidden while minimized, the page gets
/// `visibilitychange` and the browser stops producing frames for it.
#[cfg(target_os = "windows")]
fn follow_minimized(window: &tauri::Window) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static HIDDEN: AtomicBool = AtomicBool::new(false);
    let minimized = window.is_minimized().unwrap_or(false);
    if HIDDEN.swap(minimized, Ordering::SeqCst) == minimized {
        return;
    }
    if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
        let _ = webview.with_webview(move |platform| unsafe {
            let _ = platform.controller().SetIsVisible(!minimized);
        });
    }
}

/// Windows 11 gets Mica behind the translucent UI, Windows 10 gets Acrylic;
/// anything older (or a failure) gets an opaque dark window instead of a
/// see-through one.
#[cfg(target_os = "windows")]
fn apply_window_effects(window: &tauri::WebviewWindow) {
    match window_vibrancy::apply_mica(window, Some(true)) {
        Ok(()) => {
            applog::line("window effect: mica");
            return;
        }
        Err(error) => applog::line(format!("mica unavailable: {error}")),
    }
    match window_vibrancy::apply_acrylic(window, Some((14, 14, 18, 210))) {
        Ok(()) => {
            applog::line("window effect: acrylic");
            return;
        }
        Err(error) => applog::line(format!("acrylic unavailable: {error}")),
    }
    let _ = window.set_background_color(Some(tauri::window::Color(11, 11, 14, 255)));
    applog::line("window effect: none (opaque background)");
}
