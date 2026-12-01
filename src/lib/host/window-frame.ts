import {create} from "zustand";
import {isTauri} from "./native";

// The desktop window's own state as the title bar shows it: maximised (the
// button then restores) and full screen; and the window's title, which names
// the open project so the taskbar, Alt+Tab and the Dock say which is which.

export const appName = "PrismatiX Studio";

/** "My Game — PrismatiX Studio", or the app's name alone on Home. */
export function windowTitle(project: string | null | undefined): string {
  const name = project?.trim();
  return name ? `${name} — ${appName}` : appName;
}

export const useWindowFrame = create<{maximized: boolean; fullscreen: boolean}>(() => ({maximized: false, fullscreen: false}));

async function currentWindow() {
  const {getCurrentWindow} = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

/** Follows maximise and full screen for the page's life. */
export async function followWindowFrame(): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  const window = await currentWindow();
  const read = async () => {
    const [maximized, fullscreen] = await Promise.all([window.isMaximized(), window.isFullscreen()]).catch(() => [false, false]);
    useWindowFrame.setState({maximized, fullscreen});
  };
  await read();
  return window.onResized(() => void read());
}

let lastTitle: string | null = null;

export async function setWindowTitle(project: string | null | undefined) {
  const title = windowTitle(project);
  document.title = title;
  if (!isTauri() || title === lastTitle) return;
  lastTitle = title;
  await (await currentWindow()).setTitle(title).catch(() => undefined);
}

export async function toggleFullscreen() {
  if (!isTauri()) {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    else await document.documentElement.requestFullscreen().catch(() => undefined);
    return;
  }
  const window = await currentWindow();
  const next = !(await window.isFullscreen());
  await window.setFullscreen(next);
  useWindowFrame.setState({fullscreen: next});
}
