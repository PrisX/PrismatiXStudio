import {Component, type ReactNode} from "react";
import {Copy, RotateCcw, TriangleAlert} from "lucide-react";
import {t} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {Button} from "@/components/ui/button";
import {EmptyState, Panel} from "@/components/studio/primitives";

// One workspace failing must not take the shell, the other workspaces or
// unsaved work down with it: show what broke and let the author retry.

interface State {
  error: Error | null;
}

export class WorkspaceBoundary extends Component<{children: ReactNode; name: string}, State> {
  state: State = {error: null};

  static getDerivedStateFromError(error: Error): State {
    return {error};
  }

  componentDidCatch(error: Error) {
    console.error(`PrismatiX Studio: the ${this.props.name} workspace crashed`, error);
  }

  render() {
    const {error} = this.state;
    if (!error) return this.props.children;
    return (
      <Panel className="flex-1">
        <EmptyState
          icon={TriangleAlert}
          title={t(common, "crash.title")}
          description={
            <>
              {t(common, "crash.description")}
              <code className="selectable mt-3 block max-h-32 overflow-auto rounded-md bg-black/40 p-2 text-left font-mono text-2xs whitespace-pre-wrap text-danger">
                {error.message}
              </code>
            </>
          }
        >
          <Button size="sm" onClick={() => this.setState({error: null})}>
            <RotateCcw /> {t(common, "crash.retry")}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(`${error.message}\n${error.stack ?? ""}`)}>
            <Copy /> {t(common, "crash.copy")}
          </Button>
        </EmptyState>
      </Panel>
    );
  }
}
