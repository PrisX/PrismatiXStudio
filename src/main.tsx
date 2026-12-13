import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import "@/styles/globals.css";
import App from "@/App";
import {AppBoundary} from "@/components/shell/AppBoundary";
import {earlyFileUrls, endpoint} from "@/lib/host/bridge";
import {isTauri, windowAction} from "@/lib/host/native";
import {listenForNativeMenu} from "@/lib/host/desktop-events";
import {installBrowserChromeGuard} from "@/lib/host/browser-chrome";
import {forwardErrorsToLog} from "@/lib/report";
import {recordToasts} from "@/lib/messages-log";
import {applyStoredLocale, persistLocaleWith, useLocale} from "@/lib/i18n";
import {applyStoredAppearance} from "@/lib/appearance";
import {getPref, loadPrefs, setPref} from "@/lib/prefs";
import {applyStoredWorkspaceMode} from "@/lib/workspace-mode";
import {applyStoredUiScale} from "@/lib/ui-scale";

document.documentElement.lang = useLocale.getState().locale;
// The language and the other per-user preferences live in the settings file (lib/prefs.ts).
persistLocaleWith((locale) => void setPref("locale", locale));
// The page's errors reach studio.log, so a problem report has them (lib/report.ts).
forwardErrorsToLog();
// Toasts are kept for the status bar's Recent messages (lib/messages-log.ts).
recordToasts();
// macOS Quit (⌘Q) closes the window as its close button does, saving first; it works even after a crash.
listenForNativeMenu(() => void windowAction("close"));
// Reload, print and the WebView's own menu stay out of the desktop app (a development run keeps reload).
if (isTauri()) installBrowserChromeGuard({development: import.meta.env.DEV});

const root = createRoot(document.getElementById("root")!);
const render = (generation: number) => root.render(
  <StrictMode>
    <AppBoundary>
      <App key={generation} />
    </AppBoundary>
  </StrictMode>,
);

// File URLs (fileUrl) are made while rendering and carry the bridge's port
// and token, which the desktop app learns from the shell once the bridge has
// started. Wait for them (a moment at most) before the first render; should
// the bridge take longer, draw again once it is there if any URL was made
// with a guess, so no image or font is left pointing nowhere.
// The preferences (language first) are read from the settings file in the
// same wait, so the first frame is already in the author's language.
const ready = endpoint().then(() => true, () => true);
const prefsReady = ready.then(() => loadPrefs()).then(() => {
  applyStoredLocale(getPref("locale"));
  applyStoredAppearance();
  applyStoredUiScale();
  applyStoredWorkspaceMode();
  return true;
}, () => true);
// The AI assistant's side in this page: off unless the author turned it on for the open project (lib/mcp/host.ts).
void prefsReady.then(() => import("@/lib/mcp/host")).then((module) => module.startAssistantHost()).catch(() => undefined);
const waited = isTauri() ? await Promise.race([prefsReady, new Promise<false>((resolve) => setTimeout(() => resolve(false), 3000))]) : await prefsReady;
render(0);
if (!waited) void ready.then(() => earlyFileUrls() > 0 && render(1));
