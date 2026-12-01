import {isTauri} from "./native";

// Events the desktop shell sends the page (src-tauri/src/desktop.rs):
// - `native-menu`: an item of the macOS menu bar (about, preferences, help,
//   quit), routed into the Studio's own screens;
// - `open-path`: paths to open (the command line, a second launch, a file
//   association, macOS "open with"), plus the ones from before the page
//   listened (`launch_paths`).

type MenuHandler = () => void;
const menuHandlers = new Map<string, MenuHandler>();

/** Runs `handler` when the native menu item `id` is chosen; returns how to stop. */
export function onNativeMenu(id: string, handler: MenuHandler): () => void {
  menuHandlers.set(id, handler);
  return () => {
    if (menuHandlers.get(id) === handler) menuHandlers.delete(id);
  };
}

let menuListening: Promise<unknown> | null = null;

/**
 * Listens for the native menu for the page's life (main.tsx, before React
 * mounts, so Quit works even when the app crashed): Quit confirms it got the
 * request (else the shell exits after a moment) and closes the window the
 * way its close button does, saving first; other items go to their handler.
 */
export function listenForNativeMenu(closeWindow: () => void): void {
  if (!isTauri() || menuListening) return;
  menuListening = (async () => {
    const {listen} = await import("@tauri-apps/api/event");
    const {invoke} = await import("@tauri-apps/api/core");
    await listen<string>("native-menu", (event) => {
      if (event.payload === "quit") {
        void invoke("quit_ack").catch(() => undefined);
        closeWindow();
        return;
      }
      menuHandlers.get(event.payload)?.();
    });
  })().catch((error: unknown) => {
    menuListening = null;
    console.error("PrismatiX Studio: the native menu is unavailable", error);
  });
}

/**
 * Listens for the shell's events for the page's life: `openPaths` receives
 * every path handed over from now on. Resolves how to stop, and the paths the
 * Studio was started with (the launch opens those instead of the last project).
 */
export async function listenForDesktopEvents(openPaths: (paths: string[]) => void): Promise<{stop: () => void; launched: string[]}> {
  if (!isTauri()) return {stop: () => undefined, launched: []};
  const {listen} = await import("@tauri-apps/api/event");
  const {invoke} = await import("@tauri-apps/api/core");
  const posix = (paths: string[]) => paths.map((path) => path.replaceAll("\\", "/"));
  const stops = await Promise.all([
    listen<string[]>("open-path", (event) => openPaths(posix(event.payload))),
  ]);
  const launched = posix(await invoke<string[]>("launch_paths").catch(() => []));
  return {stop: () => stops.forEach((stop) => stop()), launched};
}
