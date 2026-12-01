import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import "@/styles/globals.css";
import App from "@/App";
import {AppBoundary} from "@/components/shell/AppBoundary";
import {earlyFileUrls, endpoint} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";
import {useLocale} from "@/lib/i18n";
import "@/lib/appearance";

document.documentElement.lang = useLocale.getState().locale;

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
const ready = endpoint().then(() => true, () => true);
const waited = isTauri() ? await Promise.race([ready, new Promise<false>((resolve) => setTimeout(() => resolve(false), 3000))]) : await ready;
render(0);
if (!waited) void ready.then(() => earlyFileUrls() > 0 && render(1));
