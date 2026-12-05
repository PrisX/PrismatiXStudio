// Keeps the bridge and what it starts from outliving the Studio, including
// when the Studio is killed and gets no chance to stop them.
//
// Windows: the bridge runs in a Job Object that kills its processes when the
// last handle to it closes; the Studio holds the only one, and Windows closes
// it when the Studio ends in any way. The job lets the bridge's own children
// out (silent breakaway), because a program the bridge opens for the user (an
// editor, the file's default app) must keep running like any program the user
// opened, and Node cannot start one with an explicit breakaway flag.
// What still ends with the bridge is what Node's own jobs cover: Node puts
// every child it starts without `detached` in a kill-on-close job that also
// lets children out, so a chain of Node processes (bridge -> CLI -> game, the
// CLI workers) ends with the bridge. A program started by something other than
// Node (the node that cmd.exe starts for a .cmd shim such as pnpm or npm) is
// in no job and can outlive a Studio that is killed. Covering it too needs
// the job to keep children in, with the programs opened for the user started
// from outside it (by the shell, or through a launcher that breaks away).
//
// macOS and Linux: the bridge leads a new process group, which its children
// join unless they are started `detached` (their own session). A small `sh`
// watcher waits on a pipe only the Studio writes to; once the Studio is gone
// the pipe closes and the watcher ends the group (TERM, then KILL).

use std::process::{Child, Command};

#[cfg(unix)]
use std::process::{ChildStdin, Stdio};
#[cfg(unix)]
use std::time::{Duration, Instant};

use crate::applog;

/// Sets up `command` (before it is spawned) to start the bridge.
pub fn prepare(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(not(unix))]
    let _ = command;
}

/// Ties a just-started bridge to the Studio's lifetime.
pub fn guard(child: &Child) -> TreeGuard {
    #[cfg(windows)]
    {
        match windows::Job::for_child(child) {
            Ok(job) => TreeGuard { job: Some(job) },
            Err(error) => {
                applog::line(format!("bridge: no job object ({error})"));
                TreeGuard { job: None }
            }
        }
    }
    #[cfg(unix)]
    {
        let group = child.id() as i32;
        let watcher = match unix::watcher(group) {
            Ok(watcher) => Some(watcher),
            Err(error) => {
                applog::line(format!("bridge: no exit watcher ({error})"));
                None
            }
        };
        TreeGuard { group, watcher }
    }
}

pub struct TreeGuard {
    #[cfg(windows)]
    job: Option<windows::Job>,
    #[cfg(unix)]
    group: i32,
    /// The watcher and the pipe that keeps it waiting.
    #[cfg(unix)]
    watcher: Option<(Child, ChildStdin)>,
}

impl TreeGuard {
    /// Ends whatever is left of the bridge's tree once the bridge itself has
    /// stopped (or was killed).
    pub fn end(&mut self) {
        #[cfg(windows)]
        if let Some(job) = self.job.take() {
            job.terminate();
        }
        #[cfg(unix)]
        {
            unix::end_group(self.group);
            // Stop the watcher before its pipe closes, so it never signals a
            // group id the system may have handed out again.
            if let Some((mut watcher, pipe)) = self.watcher.take() {
                let _ = watcher.kill();
                let _ = watcher.wait();
                drop(pipe);
            }
        }
    }
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::io;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    type Handle = *mut c_void;

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK: u32 = 0x0000_1000;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[repr(C)]
    #[derive(Default)]
    struct BasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    /// JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimitInformation {
        basic_limit_information: BasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attributes: *const c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(
            job: Handle,
            class: i32,
            information: *const c_void,
            length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn TerminateJobObject(job: Handle, exit_code: u32) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }

    pub struct Job(Handle);

    // The handle is only used through the calls above, which any thread may make.
    unsafe impl Send for Job {}

    impl Job {
        pub fn for_child(child: &Child) -> io::Result<Job> {
            // SAFETY: plain Win32 calls on handles this function owns or borrows
            // for the duration of the call; `information` outlives the call.
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let job = Job(handle);
                let mut information = ExtendedLimitInformation::default();
                information.basic_limit_information.limit_flags =
                    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
                if SetInformationJobObject(
                    job.0,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                    (&information as *const ExtendedLimitInformation).cast(),
                    std::mem::size_of::<ExtendedLimitInformation>() as u32,
                ) == 0
                {
                    return Err(io::Error::last_os_error());
                }
                if AssignProcessToJobObject(job.0, child.as_raw_handle() as Handle) == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(job)
            }
        }

        pub fn terminate(self) {
            // SAFETY: the handle is valid until Drop closes it.
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle was opened by CreateJobObjectW and is closed once.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::thread;

    const SIGTERM: i32 = 15;
    const SIGKILL: i32 = 9;

    extern "C" {
        fn kill(pid: i32, signal: i32) -> i32;
    }

    /// Waits for its stdin to close, then ends process group $1. It ignores
    /// the terminal's signals (a Ctrl+C in `tauri dev` reaches the Studio's
    /// group, not this one's) and is stopped with SIGKILL when not needed.
    const WATCHER: &str = "trap '' INT HUP TERM; read line; \
        kill -s TERM -- \"-$1\" 2>/dev/null || exit 0; sleep 3; kill -s KILL -- \"-$1\" 2>/dev/null; exit 0";

    pub fn watcher(group: i32) -> io::Result<(Child, ChildStdin)> {
        let mut child = Command::new("/bin/sh")
            .args([
                "-c",
                WATCHER,
                "prismatix-bridge-watcher",
                &group.to_string(),
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()?;
        let pipe = child.stdin.take().expect("piped stdin");
        Ok((child, pipe))
    }

    /// TERM to the group, KILL to whatever is still in it a second later.
    pub fn end_group(group: i32) {
        if group <= 1 {
            return;
        }
        // SAFETY: kill(2) with a negative pid signals a process group; no memory is shared.
        unsafe {
            if kill(-group, SIGTERM) != 0 {
                return;
            }
            let deadline = Instant::now() + Duration::from_millis(1000);
            while Instant::now() < deadline {
                if kill(-group, 0) != 0 {
                    return;
                }
                thread::sleep(Duration::from_millis(50));
            }
            kill(-group, SIGKILL);
        }
    }
}
