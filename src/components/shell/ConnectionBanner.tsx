import {useEffect, useState, useSyncExternalStore, type ReactNode} from "react";
import {AlertTriangle, Check, EyeOff, Loader2} from "lucide-react";
import {create} from "zustand";
import {useT} from "@/lib/i18n";
import {connection as messages} from "@/lib/i18n/messages/connection";
import {bridgeConnection, on, onBridgeConnection, restartBridge} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";

// A small notice at the top of the window while the Studio's background
// service (the bridge) restarts, once it is back (for a moment), when it
// could not be restarted, and while the open project's file watch is lost.
// The page keeps all its state through a restart (lib/host/bridge.ts).

/** Project roots whose watch is lost or was given up, as `fs.watchState` last said. */
const useWatchProblems = create<{problems: Record<string, "lost" | "stopped">}>(() => ({problems: {}}));

on<{root: string; state: "lost" | "restored" | "stopped"}>("fs.watchState", ({root, state}) => {
  useWatchProblems.setState(({problems}) => {
    const next = {...problems};
    if (state === "restored") delete next[root];
    else next[root] = state;
    return {problems: next};
  });
});

onBridgeConnection((state) => {
  if (state !== "reconnected") return;
  // A restarted bridge watches the project afresh.
  useWatchProblems.setState({problems: {}});
  // Saves that failed while it was away go now rather than at their next retry.
  void useProject.getState().retrySaves();
});

/** How long "Reconnected" stays. */
const reconnectedMs = 3000;

export function ConnectionBanner() {
  const t = useT(messages);
  const state = useSyncExternalStore(onBridgeConnection, bridgeConnection);
  const root = useProject((project) => project.root);
  const watch = useWatchProblems((watches) => (root ? watches.problems[root] : undefined));
  const [showReconnected, setShowReconnected] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (state !== "reconnected") return;
    setShowReconnected(true);
    const timer = setTimeout(() => setShowReconnected(false), reconnectedMs);
    return () => clearTimeout(timer);
  }, [state]);
  useEffect(() => {
    if (state !== "failed") setRetrying(false);
  }, [state]);

  let content: ReactNode = null;
  if (state === "reconnecting") {
    content = (
      <span className="flex items-center gap-2" title={t("reconnecting.hint")}>
        <Loader2 className="size-3.5 animate-spin text-faint-foreground" />
        {t("reconnecting")}
      </span>
    );
  } else if (state === "failed") {
    content = (
      <span className="flex items-center gap-2" title={t("failed.hint")}>
        <AlertTriangle className="size-3.5 text-destructive" />
        {t("failed")}
        <button
          type="button"
          disabled={retrying}
          className="ml-1 rounded-md border border-white/10 px-2 py-0.5 text-foreground hover:bg-white/5 disabled:opacity-50"
          onClick={() => {
            setRetrying(true);
            void restartBridge().catch(() => setRetrying(false));
          }}
        >
          {t("retry")}
        </button>
      </span>
    );
  } else if (state === "reconnected" && showReconnected) {
    content = (
      <span className="flex items-center gap-2">
        <Check className="size-3.5 text-success" />
        {t("reconnected")}
      </span>
    );
  } else if (watch) {
    content = (
      <span className="flex items-center gap-2" title={t(watch === "lost" ? "watch.lost.hint" : "watch.stopped.hint")}>
        <EyeOff className="size-3.5 text-warning" />
        {t(watch === "lost" ? "watch.lost" : "watch.stopped")}
      </span>
    );
  }
  if (!content) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-12 z-50 flex justify-center px-4">
      <div role="status" aria-live="polite" className="glass-strong pointer-events-auto rounded-full border border-white/10 px-3 py-1.5 text-sm text-muted-foreground shadow-lg">
        {content}
      </div>
    </div>
  );
}
