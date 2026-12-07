// Play brings the game's window to the front.
//
// Windows lets a process take the foreground only in a few cases: it is the
// foreground process, the foreground process started it or handed it the
// right, or it received the last input. The game's Player is started by the
// CLI, which the bridge started, so none of them holds: the author clicked
// Play in the Studio, and the Studio is the foreground process. Windows then
// shows the new game window without activating it, behind the Studio with a
// flashing taskbar button, which a tester read as "the game started
// minimized". The Studio is the one process that may hand the foreground on:
// once the run names the Player's process, it allows that process to take it
// (AllowSetForegroundWindow) and, as soon as the Player has a visible window,
// brings that window forward itself (restored first if it is minimized).
// Nothing happens when the author has meanwhile moved to another program:
// only a Studio still in front hands the front over.
//
// macOS and Linux: their window managers raise a new window already; nothing
// to do.

/// Brings the game whose Player runs as process `pid` to the front (Windows).
#[tauri::command]
pub fn bring_to_front(pid: u32) {
    #[cfg(windows)]
    windows::bring_to_front(pid);
    #[cfg(not(windows))]
    let _ = pid;
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::time::{Duration, Instant};

    type Hwnd = *mut c_void;
    type EnumProc = unsafe extern "system" fn(Hwnd, isize) -> i32;

    const GW_OWNER: u32 = 4;
    const SW_RESTORE: i32 = 9;
    /// How long a Player may take to show its window (a large game's first frame).
    const WAIT: Duration = Duration::from_secs(20);
    const POLL: Duration = Duration::from_millis(100);

    #[link(name = "user32")]
    extern "system" {
        fn AllowSetForegroundWindow(process_id: u32) -> i32;
        fn GetForegroundWindow() -> Hwnd;
        fn GetWindowThreadProcessId(window: Hwnd, process_id: *mut u32) -> u32;
        fn EnumWindows(callback: EnumProc, parameter: isize) -> i32;
        fn IsWindowVisible(window: Hwnd) -> i32;
        fn IsIconic(window: Hwnd) -> i32;
        fn GetWindow(window: Hwnd, command: u32) -> Hwnd;
        fn ShowWindow(window: Hwnd, command: i32) -> i32;
        fn SetForegroundWindow(window: Hwnd) -> i32;
    }

    /// The process that owns `window`; None for no window.
    fn process_of(window: Hwnd) -> Option<u32> {
        if window.is_null() {
            return None;
        }
        let mut process = 0u32;
        // SAFETY: `process` outlives the call; a stale window handle only makes it fail.
        unsafe { GetWindowThreadProcessId(window, &mut process) };
        (process != 0).then_some(process)
    }

    struct Search {
        process: u32,
        found: Hwnd,
    }

    unsafe extern "system" fn visit(window: Hwnd, parameter: isize) -> i32 {
        // SAFETY: `parameter` is the &mut Search that main_window passes, alive for the whole enumeration.
        let search = unsafe { &mut *(parameter as *mut Search) };
        // SAFETY: plain queries on a window handle Windows just gave out.
        let shown =
            unsafe { IsWindowVisible(window) != 0 && GetWindow(window, GW_OWNER).is_null() };
        if shown && process_of(window) == Some(search.process) {
            search.found = window;
            return 0;
        }
        1
    }

    /// The process's visible top-level window (the game's), if it has one yet.
    fn main_window(process: u32) -> Option<Hwnd> {
        let mut search = Search {
            process,
            found: std::ptr::null_mut(),
        };
        // SAFETY: `visit` only reads `search` through the pointer while EnumWindows runs.
        unsafe { EnumWindows(visit, &mut search as *mut Search as isize) };
        (!search.found.is_null()).then_some(search.found)
    }

    pub fn bring_to_front(pid: u32) {
        let studio = std::process::id();
        // SAFETY: a plain call; it fails harmlessly when the Studio may not hand the front on.
        unsafe { AllowSetForegroundWindow(pid) };
        std::thread::spawn(move || {
            let deadline = Instant::now() + WAIT;
            while Instant::now() < deadline {
                // SAFETY: a plain query.
                match process_of(unsafe { GetForegroundWindow() }) {
                    Some(front) if front == pid => return,
                    // The author moved to another program: theirs stays in front.
                    Some(front) if front != studio => return,
                    _ => {}
                }
                if let Some(window) = main_window(pid) {
                    // SAFETY: plain calls on the game's window; a closed window only makes them fail.
                    unsafe {
                        AllowSetForegroundWindow(pid);
                        if IsIconic(window) != 0 {
                            ShowWindow(window, SW_RESTORE);
                        }
                        SetForegroundWindow(window);
                    }
                    return;
                }
                std::thread::sleep(POLL);
            }
        });
    }
}
