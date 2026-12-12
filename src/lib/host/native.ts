// Native window and dialog features. In the desktop app they come from Tauri;
// in a browser session they degrade to in-app equivalents.

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const platform: "windows" | "macos" | "linux" = (() => {
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/Mac OS X|Macintosh/u.test(agent)) return "macos";
  if (/Windows/u.test(agent)) return "windows";
  return "linux";
})();

export const modKey = platform === "macos" ? "⌘" : "Ctrl";

/** Lets the bridge serve what the user picked or dropped (lib/host/access.ts); loaded late, bridge.ts imports this module. */
async function grant(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return paths;
  const {grantFileAccess} = await import("./access");
  await grantFileAccess(paths).catch((error: unknown) => console.error("PrismatiX Studio: could not grant file access", error));
  return paths;
}

/** Asks for a folder; `defaultPath`: where the picker opens (the folder the dialog shows now). */
export async function pickFolder(title?: string, defaultPath?: string): Promise<string | null> {
  if (!isTauri()) return null;
  const {open} = await import("@tauri-apps/plugin-dialog");
  const result = await open({directory: true, multiple: false, title, ...(defaultPath ? {defaultPath} : {})});
  if (typeof result !== "string") return null;
  const [folder] = await grant([result.replaceAll("\\", "/")]);
  return folder ?? null;
}

export async function pickFiles(options: {title?: string; extensions?: string[]; name?: string; directory?: boolean} = {}): Promise<string[]> {
  if (!isTauri()) return [];
  const {open} = await import("@tauri-apps/plugin-dialog");
  const result = await open({
    multiple: true,
    directory: options.directory ?? false,
    title: options.title,
    filters: options.extensions ? [{name: options.name ?? "Files", extensions: options.extensions}] : undefined,
  });
  if (result === null) return [];
  return grant((Array.isArray(result) ? result : [result]).map((item) => String(item).replaceAll("\\", "/")));
}

/** The desktop app's own version; installed builds have no package.json. */
export async function appVersion(): Promise<string | null> {
  if (!isTauri()) return null;
  const {getVersion} = await import("@tauri-apps/api/app");
  return getVersion().catch(() => null);
}

export async function windowAction(action: "minimize" | "toggleMaximize" | "close") {
  if (!isTauri()) return;
  const {getCurrentWindow} = await import("@tauri-apps/api/window");
  const window = getCurrentWindow();
  if (action === "minimize") await window.minimize();
  else if (action === "toggleMaximize") await window.toggleMaximize();
  else await window.close();
}

/**
 * Brings the game whose Player is process `pid` to the front (Windows would
 * leave a window the Studio did not start itself behind the Studio;
 * src-tauri/src/foreground.rs). Nothing outside the desktop app.
 */
export async function bringToFront(pid: number): Promise<void> {
  if (!isTauri()) return;
  const {invoke} = await import("@tauri-apps/api/core");
  await invoke("bring_to_front", {pid}).catch(() => undefined);
}

/** Brings the Studio's own window forward (the game stopped at a breakpoint while it was in front). */
export async function focusStudio(): Promise<void> {
  if (!isTauri()) return;
  const {getCurrentWindow} = await import("@tauri-apps/api/window");
  const window = getCurrentWindow();
  await window.unminimize().catch(() => undefined);
  await window.setFocus().catch(() => undefined);
}

/** Paths of files dropped onto the window (desktop app only). */
export async function onFileDrop(handler: (paths: string[], position: {x: number; y: number}) => void, hover?: (active: boolean) => void): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  const {getCurrentWebview} = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === "over" || event.payload.type === "enter") hover?.(true);
    else if (event.payload.type === "leave") hover?.(false);
    else if (event.payload.type === "drop") {
      hover?.(false);
      const {position} = event.payload;
      void grant(event.payload.paths.map((item) => item.replaceAll("\\", "/"))).then((paths) => handler(paths, position));
    }
  });
}
