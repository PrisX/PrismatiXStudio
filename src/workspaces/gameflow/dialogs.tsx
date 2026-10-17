import {useEffect, useState} from "react";
import {Loader2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import {useProject} from "@/lib/project/store";
import {routeFileName, validRoute} from "@/lib/screens/files";
import {screenId, type GameFlow} from "@/lib/gameflow/model";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Segmented} from "@/components/studio/primitives";
import {useGameflowUi} from "./ui";
import {createFlowScreen} from "./actions";
import {rowOf, setRowTarget} from "./connect";

// A new screen from Game flow: the same Studio screen the Screens workspace
// makes (layout, generated TSX, registered route), optionally added as a
// startup screen or reached from the row it was dragged from, all as one step.

type Starter = "menu" | "overlay" | "splash" | "blank";

function freeRoute(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let index = 2; ; index += 1) if (!taken.includes(`${base}${index}`)) return `${base}${index}`;
}

export function NewScreenDialog({flow}: {flow: GameFlow}) {
  const t = useT(gameflowMessages);
  const request = useGameflowUi((state) => state.newScreen);
  const manifest = useProject((state) => state.manifest);
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const [route, setRoute] = useState("");
  const [starter, setStarter] = useState<Starter>("menu");
  const [splash, setSplash] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!request) return;
    const taken = Object.keys(useProject.getState().manifest?.uiEntryPoints ?? {});
    const base = request.route ?? (request.splash ? "logo" : "extras");
    setRoute(request.route && !taken.includes(request.route) ? request.route : freeRoute(base, taken));
    setStarter(request.starter ?? (request.splash ? "splash" : "menu"));
    setSplash(request.splash ?? false);
  }, [request]);

  if (!request) return null;
  const trimmed = route.trim();
  const error = !validRoute(trimmed) ? t("dialog.newScreen.invalid") : routes.includes(trimmed) ? t("dialog.newScreen.taken") : null;
  const close = () => useGameflowUi.getState().openNewScreen(null);

  const create = async () => {
    if (error || busy) return;
    setBusy(true);
    const connect = request.connect;
    if (request.at && !splash) useGameflowUi.getState().place(screenId(trimmed), request.at);
    const created = await createFlowScreen({
      route: trimmed, starter, splash,
      connect: connect ? async (made) => {
        // The row is looked up again: the project was reloaded by the creation.
        const row = rowOf(flow, connect.source, connect.handle);
        await setRowTarget(row, `screen:${made}`);
      } : undefined,
    });
    setBusy(false);
    if (created) {
      close();
      useGameflowUi.getState().select({type: "node", id: splash ? "launch" : screenId(trimmed)});
    } else useGameflowUi.getState().forget(screenId(trimmed));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent className={cn("glass-strong border-white/10 bg-popover", "sm:max-w-md")}>
        <DialogHeader>
          <DialogTitle>{t("dialog.newScreen.title")}</DialogTitle>
          <DialogDescription>
            {t("dialog.newScreen.body")}
            {request.connect && <span className="mt-1 block text-foreground">{t("dialog.newScreen.connect", {from: request.connect.label})}</span>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs text-muted-foreground">{t("dialog.newScreen.route")}</span>
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={route}
                spellCheck={false}
                onChange={(event) => setRoute(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && void create()}
                className="field h-8 w-44 rounded-md px-2.5 font-mono text-sm text-foreground outline-none"
                aria-invalid={Boolean(error)}
              />
              <span className="truncate font-mono text-2xs text-faint-foreground">Content/UI/{routeFileName(trimmed)}.tsx</span>
            </div>
            {error && trimmed ? <p className="text-2xs text-danger">{error}</p> : <p className="text-2xs text-faint-foreground">{t("dialog.newScreen.routeHint")}</p>}
          </label>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">{t("dialog.newScreen.starter")}</span>
            <Segmented<Starter>
              value={starter}
              onChange={setStarter}
              options={[
                {value: "menu", label: t("dialog.newScreen.menu")},
                {value: "overlay", label: t("dialog.newScreen.overlay")},
                {value: "splash", label: t("dialog.newScreen.splash")},
                {value: "blank", label: t("dialog.newScreen.blank")},
              ]}
            />
          </div>
          {!request.connect && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <Checkbox checked={splash} onCheckedChange={(value) => setSplash(value === true)} className="mt-0.5" />
              <span>{t("dialog.newScreen.asSplash")}</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>{t("dialog.cancel")}</Button>
          <Button onClick={() => void create()} disabled={busy || Boolean(error)}>
            {busy && <Loader2 className="animate-spin" />}
            {t("dialog.newScreen.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
