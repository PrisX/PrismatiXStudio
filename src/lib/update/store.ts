import {create} from "zustand";
import {toast} from "sonner";
import {t} from "@/lib/i18n";
import {update as messages} from "@/lib/i18n/messages/update";
import {app, fs} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";
import {updateSettings} from "@/lib/settings";
import {usePlay} from "@/lib/play";
import {useTasks} from "@/lib/ship/tasks";
import {useProject} from "@/lib/project/store";
import {
  autoCheckDue, holdFor, initialUpdateState, isNewer, parseRelease, parseSupport, reduceUpdate,
  type Hold, type UpdateEvent, type UpdateState, type UpdateSupport, type Work,
} from "./logic.ts";

// The Studio keeping itself up to date. The shell (src-tauri/src/update.rs)
// fetches the manifest, downloads and installs; this store decides when, keeps
// the steps (logic.ts) and talks to the author only when asked or when an
// update exists. A check or download that fails is logged, never shown,
// unless the author asked for the check.

/** Settings keys (~/.prismatix-studio/settings.json). */
const autoKey = "updateAutoCheck";
const lastCheckedKey = "updateLastChecked";

/** How often the scheduler looks whether a check is due. */
const tickMs = 60_000;
/** After a failed automatic check, the next one waits this long (offline is normal). */
const retryMs = 60 * 60_000;
/** Longest applying waits for the saves. */
const saveTimeoutMs = 15_000;

interface UpdateStore {
  support: UpdateSupport | null;
  state: UpdateState;
  autoCheck: boolean;
  lastCheckedAt: number | null;
  /** Why "Save and restart" is waiting, shown in the popover. */
  hold: Hold | null;
  applyFailed: boolean;
  popoverOpen: boolean;
  setPopoverOpen(open: boolean): void;
  /** Learns what this build can do and starts the automatic checks; once. */
  init(): Promise<void>;
  check(manual: boolean): Promise<void>;
  download(): Promise<void>;
  /** Saves every open file, then installs and restarts. */
  apply(): Promise<void>;
  setAutoCheck(on: boolean): Promise<void>;
}

const startedAt = Date.now();
let initialized: Promise<void> | null = null;
let retryAt = 0;

const browserSupport: UpdateSupport = {current: __STUDIO_VERSION__, mode: "off", reason: "browser", downloadPage: null, notesPage: null};

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

/** What the author is doing now that an update must not interrupt. */
export function currentWork(): Work {
  const play = usePlay.getState().status;
  const documents = Object.values(useProject.getState().documents);
  return {
    playing: play === "starting" || play === "running",
    tasks: Object.values(useTasks.getState().tasks).filter((task) => task.status === "running").length,
    unsaved: documents.filter((document) => document.conflict || (document.error && document.text !== document.saved)).length,
  };
}

/** Saves everything; resolves with the files still unsaved (all dirty files when saving takes too long). */
async function saveEverything(): Promise<string[]> {
  const dirty = () => Object.entries(useProject.getState().documents)
    .filter(([, document]) => document.text !== document.saved || document.conflict)
    .map(([path]) => path);
  const timeout = new Promise<string[]>((resolve) => setTimeout(() => resolve(dirty()), saveTimeoutMs));
  return Promise.race([useProject.getState().flush().catch(() => dirty()), timeout]);
}

/** Why this build does not check, for a check the author asked for. */
function offMessage(reason: string | null) {
  if (reason === "development") return "off.development" as const;
  if (reason === "no-key") return "off.no-key" as const;
  if (reason === "browser") return "off.browser" as const;
  return "off.unknown" as const;
}

function remember(change: Record<string, unknown>) {
  return updateSettings((current) => ({...current, ...change}));
}

export const useUpdate = create<UpdateStore>((set, get) => {
  const dispatch = (event: UpdateEvent) => set((store) => ({state: reduceUpdate(store.state, event)}));

  return {
    support: null,
    state: initialUpdateState,
    autoCheck: true,
    lastCheckedAt: null,
    hold: null,
    applyFailed: false,
    popoverOpen: false,
    setPopoverOpen: (open) => set({popoverOpen: open}),

    init() {
      initialized ??= (async () => {
        if (!isTauri()) {
          set({support: browserSupport});
          return;
        }
        const support = parseSupport(await invoke("update_support").catch(() => null));
        const settings = await app.readSettings().catch(() => ({} as Record<string, unknown>));
        const last = settings[lastCheckedKey];
        set({
          support: {...support, current: support.current || __STUDIO_VERSION__},
          autoCheck: settings[autoKey] !== false,
          lastCheckedAt: typeof last === "number" && Number.isFinite(last) ? last : null,
        });
        if (support.mode === "off") return;
        setInterval(() => {
          const store = get();
          const now = Date.now();
          if (now < retryAt) return;
          if (!autoCheckDue({now, startedAt, lastCheckedAt: store.lastCheckedAt, enabled: store.autoCheck, mode: store.support?.mode ?? "off", phase: store.state.phase, work: currentWork()})) return;
          void store.check(false);
        }, tickMs);
      })();
      return initialized;
    },

    async check(manual) {
      await get().init();
      const support = get().support;
      if (!support || support.mode === "off") {
        if (manual) toast.info(t(messages, offMessage(support?.reason ?? null)));
        return;
      }
      const phase = get().state.phase;
      if (phase !== "idle" && phase !== "available") {
        // Already downloading or ready: show where it stands.
        if (manual) set({popoverOpen: true});
        return;
      }
      dispatch({type: "check", manual});
      const toastId = manual ? toast.loading(t(messages, "check.checking")) : undefined;
      try {
        const release = parseRelease(await invoke<unknown>("update_check"));
        const now = Date.now();
        set({lastCheckedAt: now});
        void remember({[lastCheckedKey]: now}).catch(() => undefined);
        if (release && isNewer(release.version, support.current)) {
          dispatch({type: "found", release});
          if (manual) {
            toast.dismiss(toastId);
            set({popoverOpen: true});
          }
        } else {
          dispatch({type: "none"});
          if (manual) toast.success(t(messages, "check.current", {version: support.current}), {id: toastId});
        }
      } catch (error) {
        // Offline, a moved manifest, a release without this platform: logged by the shell too.
        console.warn("PrismatiX Studio: update check failed", error);
        retryAt = Date.now() + retryMs;
        dispatch({type: "checkFailed"});
        if (manual) toast.info(t(messages, "check.failed"), {id: toastId});
      }
    },

    async download() {
      const {state, support} = get();
      if (state.phase !== "available" || support?.mode !== "install") return;
      dispatch({type: "download"});
      try {
        const {Channel} = await import("@tauri-apps/api/core");
        const channel = new Channel<{received: number; total: number | null}>();
        channel.onmessage = (progress) => dispatch({type: "progress", received: progress.received, total: progress.total ?? null});
        await invoke("update_download", {onProgress: channel});
        dispatch({type: "downloaded"});
      } catch (error) {
        console.warn("PrismatiX Studio: update download failed", error);
        dispatch({type: "downloadFailed"});
      }
    },

    async apply() {
      if (get().state.phase !== "ready") return;
      set({applyFailed: false});
      const before = holdFor({...currentWork(), unsaved: 0});
      if (before) {
        set({hold: before});
        return;
      }
      dispatch({type: "apply"});
      set({hold: null});
      const unsaved = await saveEverything();
      // Saving can take a moment: Play or a build may have started meanwhile.
      const hold = unsaved.length > 0 ? "unsaved" : holdFor({...currentWork(), unsaved: 0});
      if (hold) {
        set({hold});
        dispatch({type: "held"});
        return;
      }
      try {
        // Resolves only when installing failed: otherwise the Studio restarts.
        await invoke("update_install");
      } catch (error) {
        console.error("PrismatiX Studio: update install failed", error);
        set({applyFailed: true});
      }
      dispatch({type: "held"});
    },

    async setAutoCheck(on) {
      const previous = get().autoCheck;
      set({autoCheck: on});
      try {
        await remember({[autoKey]: on});
      } catch {
        set({autoCheck: previous});
        toast.error(t(messages, "prefs.saveFailed"));
      }
    },
  };
});

// A hold clears itself once what it waited for is over.
function clearHold() {
  const hold = useUpdate.getState().hold;
  if (!hold) return;
  const work = currentWork();
  if ((hold === "unsaved" && work.unsaved === 0) || (hold === "play" && !work.playing) || (hold === "task" && work.tasks === 0)) useUpdate.setState({hold: null});
}
usePlay.subscribe(clearHold);
useTasks.subscribe(clearHold);
useProject.subscribe(clearHold);

/** The version of the engine inside this Studio (scripts/bundle-engine.mjs), or null without one. */
export async function bundledEngineVersion(): Promise<string | null> {
  try {
    const {studioRoot} = await app.info();
    const text = await fs.read(`${studioRoot}/engine/tools/node_modules/@prisx/prismatix-cli/package.json`);
    const version = (JSON.parse(text) as {version?: unknown}).version;
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}
