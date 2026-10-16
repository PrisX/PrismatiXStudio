// PrismatiX Studio desktop shell. The window hosts the React UI; everything
// that touches the disk, the Authoring SDK or the CLI happens in the Node
// bridge (bridge/server.ts), which this shell starts and owns.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod applog;
mod bridge;

use tauri::{Manager, RunEvent};

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(bridge::BridgeState::default())
        .invoke_handler(tauri::generate_handler![bridge::bridge_endpoint])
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
