import {Component, type ReactNode} from "react";
import {ChevronRight, Copy, Loader2, RotateCcw, TriangleAlert, X} from "lucide-react";
import {t} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {isTauri, platform} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {journalNow} from "@/lib/project/recovery";
import {Button} from "@/components/ui/button";

// The last line of defence: an error that escapes every workspace boundary
// (the title bar, Home, a dialog) would otherwise leave an empty window. The
// edits are still in memory, so leaving (reload or close) saves them first and
// says so when some could not be saved. Draws without any of the app's
// providers, which may be what failed.

type Leave = "reload" | "close";

interface State {
  error: Error | null;
  busy: Leave | null;
  /** Files still unsaved after the last attempt; leaving again goes ahead anyway. */
  unsaved: {count: number; leave: Leave} | null;
  copied: boolean;
}

/** Longest a leave waits for saves before reporting what is still unsaved. */
const saveTimeoutMs = 8000;

function unsavedPaths(): string[] {
  const documents = useProject.getState().documents;
  return Object.keys(documents).filter((path) => documents[path]!.text !== documents[path]!.saved || documents[path]!.conflict);
}

async function saveWhatCan(): Promise<number> {
  try {
    const timeout = new Promise<string[]>((resolve) => setTimeout(() => resolve(unsavedPaths()), saveTimeoutMs));
    return (await Promise.race([useProject.getState().flush(), timeout])).length;
  } catch {
    return unsavedPaths().length;
  }
}

async function closeWindow() {
  const {getCurrentWindow} = await import("@tauri-apps/api/window");
  // destroy(): the close guard that asks about unsaved files is part of the app that failed.
  await getCurrentWindow().destroy();
}

export class AppBoundary extends Component<{children: ReactNode}, State> {
  state: State = {error: null, busy: null, unsaved: null, copied: false};

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {error};
  }

  componentDidCatch(error: Error, info: {componentStack?: string | null}) {
    console.error("PrismatiX Studio: the app crashed", error, info.componentStack);
  }

  private async leave(how: Leave) {
    if (this.state.busy) return;
    const confirmed = this.state.unsaved?.leave === how;
    if (!confirmed) {
      this.setState({busy: how});
      const count = await saveWhatCan();
      this.setState({busy: null});
      if (count > 0) {
        this.setState({unsaved: {count, leave: how}});
        return;
      }
    }
    // Leaving with edits that could not be saved: they wait in the recovery journal for the next open.
    if (confirmed) await journalNow().catch(() => undefined);
    if (how === "reload") window.location.reload();
    else void closeWindow().catch((error: unknown) => console.error("PrismatiX Studio: could not close the window", error));
  }

  private copy(error: Error) {
    const details = `${error.name}: ${error.message}\n${error.stack ?? ""}`;
    void navigator.clipboard.writeText(details).then(() => this.setState({copied: true}), () => undefined);
  }

  render() {
    const {error, busy, unsaved, copied} = this.state;
    if (!error) return this.props.children;
    const native = isTauri();
    const anyway = (how: Leave) => unsaved?.leave === how;
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <header data-tauri-drag-region className="drag-region flex h-11 shrink-0 items-center justify-end pr-1.5">
          {native && platform !== "macos" && (
            <button
              type="button"
              aria-label={anyway("close") ? t(common, "appCrash.closeAnyway") : t(common, "window.close")}
              title={anyway("close") ? t(common, "appCrash.closeAnyway") : undefined}
              onClick={() => void this.leave("close")}
              className="no-drag flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-danger/80 hover:text-white"
            >
              {busy === "close" ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
            </button>
          )}
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-16 text-center">
          <TriangleAlert className="size-5 text-faint-foreground" strokeWidth={1.5} />
          <div className="max-w-sm space-y-1">
            <p className="text-sm font-semibold tracking-[-0.01em]">{t(common, "appCrash.title")}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{t(common, "appCrash.description")}</p>
          </div>
          {unsaved && (
            <p role="alert" className="max-w-sm text-xs leading-relaxed text-warning">{t(common, "appCrash.unsaved", {count: unsaved.count})}</p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" disabled={busy !== null} onClick={() => void this.leave("reload")}>
              {busy === "reload" ? <Loader2 className="animate-spin" /> : <RotateCcw />}
              {t(common, anyway("reload") ? "appCrash.reloadAnyway" : "appCrash.reload")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => this.copy(error)}>
              <Copy /> {t(common, copied ? "toast.copied" : "crash.copy")}
            </Button>
          </div>
          <details className="group w-full max-w-md text-left">
            <summary className="mx-auto flex w-fit cursor-pointer list-none items-center gap-1 text-2xs text-faint-foreground hover:text-muted-foreground">
              <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
              {t(common, "appCrash.details")}
            </summary>
            <code className="selectable mt-2 block max-h-40 overflow-auto rounded-md bg-black/40 p-2 font-mono text-2xs whitespace-pre-wrap text-danger">
              {error.message}
            </code>
          </details>
        </div>
      </div>
    );
  }
}
