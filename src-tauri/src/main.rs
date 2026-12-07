// PrismatiX Studio desktop shell. The window hosts the React UI; everything
// that touches the disk, the Authoring SDK or the CLI happens in the Node
// bridge (bridge/server.ts), which this shell starts and owns.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod applog;
mod bridge;
mod desktop;
mod foreground;
mod process_tree;
mod recovery;
mod update;

use tauri::{Manager, RunEvent};
use tauri_plugin_window_state::StateFlags;

fn main() {
    let app = tauri::Builder::default()
        // First: a second launch (a prismatix:// link clicked in the browser,
        // a project opened from the file manager or a terminal) hands what it
        // was given to this Studio and brings the window forward.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let paths = desktop::paths_from_args(&argv, Some(std::path::Path::new(&cwd)));
            desktop::deliver(app, paths);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // Size, position and maximised state come back at the next launch;
        // a position on a monitor that is gone is not restored.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        // Self-update (update.rs); it does nothing without a public key.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(bridge::BridgeState::default())
        .manage(update::UpdateState::default())
        .manage(desktop::PendingOpens::default())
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
            update::update_install,
            desktop::launch_paths,
            desktop::log_line,
            desktop::log_info,
            desktop::notify,
            desktop::quit_ack,
            foreground::bring_to_front,
            recovery::recovery_write,
            recovery::recovery_remove,
            recovery::recovery_list
        ])
        .on_menu_event(|app, event| desktop::on_menu(app, event.id().as_ref()))
        .setup(|app| {
            applog::init(app.handle());
            applog::line(format!(
                "PrismatiX Studio {} starting ({} {})",
                app.package_info().version,
                std::env::consts::OS,
                std::env::consts::ARCH
            ));
            if let Some(window) = app.get_webview_window("main") {
                fit_to_screen(&window);
            }
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                apply_window_effects(&window);
                #[cfg(not(debug_assertions))]
                disable_browser_keys(&window);
            }
            #[cfg(target_os = "macos")]
            {
                let menu = desktop::menu(app.handle())?;
                app.handle().set_menu(menu)?;
            }
            // A project (or a file in one) named on the command line.
            let cwd = std::env::current_dir().ok();
            let args: Vec<String> = std::env::args().collect();
            desktop::deliver(
                app.handle(),
                desktop::paths_from_args(&args, cwd.as_deref()),
            );
            register_links(app);
            bridge::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building PrismatiX Studio");

    app.run(|handle, event| match event {
        // Something asked the app to exit (macOS Quit from the Dock menu where
        // tao reports it this way, an `exit` call) while the window is still
        // there: the page closes it first, saving and asking as its close
        // button does; `request_quit` exits anyway if the page does not answer.
        // (A Windows log-off and macOS log-out end the app without this event;
        // see RunEvent::Exit below.)
        RunEvent::ExitRequested {
            code: Some(_), api, ..
        } if !desktop::quitting() && handle.get_webview_window("main").is_some() => {
            api.prevent_exit();
            desktop::request_quit(handle);
        }
        // Windows shutdown or log-off (WM_ENDSESSION) and macOS log-out reach
        // the app only here, with no way to wait for the page: what autosave
        // has not written yet is in the recovery journal (src/lib/project/
        // recovery.ts), and the bridge gets its few seconds to finish writes.
        RunEvent::Exit => {
            bridge::stop(handle);
            applog::line("PrismatiX Studio exited");
        }
        // macOS: a project folder or manifest dropped on the Dock icon or
        // opened with the Studio from Finder.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        RunEvent::Opened { urls } => {
            let paths = urls
                .iter()
                .filter_map(|url| url.to_file_path().ok())
                .map(|path| path.to_string_lossy().into_owned())
                .collect();
            desktop::deliver(handle, paths);
        }
        _ => {}
    });
}

/// A first start on a small screen (a 1366×768 laptop at 125 %), where the
/// default size does not fit the work area, opens maximised instead of
/// hanging over the taskbar. A size remembered from before was already
/// restored, and kept on a connected monitor, by the window-state plugin.
fn fit_to_screen(window: &tauri::WebviewWindow) {
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else {
        return;
    };
    let area = monitor.work_area().size;
    if size.width > area.width || size.height > area.height {
        let _ = window.maximize();
    }
}

/// In a released build WebView2's browser shortcuts (Ctrl+R and F5 reload,
/// Ctrl+P print, Ctrl+F find, zoom, Alt+Left back) do nothing; the keys still
/// reach the page, and editing keys (cut, copy, paste, undo) are not touched.
/// The page also stops them (lib/host/browser-chrome.ts) for every platform.
#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn disable_browser_keys(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;
    let result = window.with_webview(|platform| unsafe {
        let settings = platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.Settings())
            .and_then(|settings| settings.cast::<ICoreWebView2Settings3>());
        match settings {
            Ok(settings) => {
                if let Err(error) = settings.SetAreBrowserAcceleratorKeysEnabled(false) {
                    applog::line(format!("browser shortcuts stay on: {error}"));
                }
            }
            Err(error) => applog::line(format!("browser shortcuts stay on: {error}")),
        }
    });
    if let Err(error) = result {
        applog::line(format!("browser shortcuts stay on: {error}"));
    }
    trim_context_menu(window);
}

/// The WebView's own right-click menu keeps what editing needs (cut, copy,
/// paste, select all, spelling) and loses what belongs to a browser: back,
/// forward, reload, save, print, share and inspect. It covers extension
/// frames too. The page already hides the menu outside text fields.
#[cfg(all(target_os = "windows", not(debug_assertions)))]
fn trim_context_menu(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_11;
    use webview2_com::{take_pwstr, ContextMenuRequestedEventHandler};
    use windows_core::{Interface, PWSTR};
    const BROWSER_ITEMS: [&str; 11] = [
        "back",
        "forward",
        "reload",
        "saveAs",
        "saveImageAs",
        "print",
        "share",
        "createQrCode",
        "webCapture",
        "inspectElement",
        "copyLinkLocation",
    ];
    let result = window.with_webview(|platform| unsafe {
        let webview = platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.cast::<ICoreWebView2_11>());
        let Ok(webview) = webview else {
            applog::line("context menu stays whole: WebView2 is too old");
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let items = args.MenuItems()?;
            let mut count = 0u32;
            items.Count(&mut count)?;
            for index in (0..count).rev() {
                let item = items.GetValueAtIndex(index)?;
                let mut name = PWSTR::null();
                item.Name(&mut name)?;
                if BROWSER_ITEMS.contains(&take_pwstr(name).as_str()) {
                    items.RemoveValueAtIndex(index)?;
                }
            }
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(error) = webview.add_ContextMenuRequested(&handler, &mut token) {
            applog::line(format!("context menu stays whole: {error}"));
        }
    });
    if let Err(error) = result {
        applog::line(format!("context menu stays whole: {error}"));
    }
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
