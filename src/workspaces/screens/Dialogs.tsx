import {useState} from "react";
import {showError} from "@/components/studio/error-toast";
import {ArrowRightLeft, LayoutTemplate, Loader2, Minus, Plus, RotateCcw, Square, SquareStack} from "lucide-react";
import {toast} from "sonner";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {addFileAction, historyStep, undoLatest, untracked} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {ejectableStockRoutes, validRoute, routeFileName, type ScreenEntry, type StockRoute} from "@/lib/screens/files";
import {convertScreen, createScreen, ejectStock, type Starter} from "@/lib/screens/project";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";

const dialogClass = "glass-strong border-white/10 bg-popover";

type Choice = {kind: "starter"; starter: Starter} | {kind: "stock"; route: StockRoute};

export function NewScreenDialog({onClose, onCreated}: {onClose(): void; onCreated(path: string, convert: boolean): void}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const manifest = useProject((state) => state.manifest);
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const freeStock = ejectableStockRoutes.filter((route) => !routes.includes(route));
  const [choice, setChoice] = useState<Choice>({kind: "starter", starter: "menu"});
  const [route, setRoute] = useState("extras");
  const [visual, setVisual] = useState(true);
  const [busy, setBusy] = useState(false);
  const effectiveRoute = choice.kind === "stock" ? choice.route : route.trim();
  const error = choice.kind === "stock" ? null
    : !validRoute(effectiveRoute) ? t("new.invalidRoute")
    : routes.includes(effectiveRoute) ? t("new.routeTaken") : null;

  const create = async () => {
    if (error) return;
    setBusy(true);
    try {
      // Creating a screen is one undo step of the workspace: the files go to the trash, the route comes off.
      if (choice.kind === "stock") {
        const result = await historyStep(screensHistory, t("history.created", {route: choice.route}), () => ejectStock(choice.route));
        if (result.error) throw new Error(result.error);
        onCreated(result.path, visual);
      } else {
        const path = await historyStep(screensHistory, t("history.created", {route: effectiveRoute}), () => createScreen(effectiveRoute, choice.starter, locale));
        onCreated(path, false);
      }
      onClose();
    } catch (failure) {
      const value = failure as Error & {code?: string};
      toast.error(value.code === "exists" ? t("new.fileExists", {file: value.message}) : value.message);
    } finally {
      setBusy(false);
    }
  };

  const option = (key: string, selected: boolean, onSelect: () => void, icon: React.ReactNode, title: string, hint: string) => (
    <button
      key={key}
      type="button"
      onClick={onSelect}
      className={cn("flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors", selected ? "border-blue/60 bg-blue/10" : "border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]")}
    >
      <span className={cn("mt-0.5", selected ? "text-blue" : "text-muted-foreground")}>{icon}</span>
      <span className="min-w-0 space-y-0.5">
        <span className="block text-sm text-foreground">{title}</span>
        <span className="block text-xs leading-snug text-faint-foreground">{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-2xl")}>
        <DialogHeader>
          <DialogTitle>{t("new.title")}</DialogTitle>
          <DialogDescription>{t("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <section className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">{t("new.starters")}</h3>
            <div className="grid grid-cols-3 gap-2">
              {option("menu", choice.kind === "starter" && choice.starter === "menu", () => setChoice({kind: "starter", starter: "menu"}), <LayoutTemplate className="size-4" strokeWidth={1.75} />, t("new.menu"), t("new.menuHint"))}
              {option("overlay", choice.kind === "starter" && choice.starter === "overlay", () => setChoice({kind: "starter", starter: "overlay"}), <SquareStack className="size-4" strokeWidth={1.75} />, t("new.overlay"), t("new.overlayHint"))}
              {option("blank", choice.kind === "starter" && choice.starter === "blank", () => setChoice({kind: "starter", starter: "blank"}), <Square className="size-4" strokeWidth={1.75} />, t("new.blank"), t("new.blankHint"))}
            </div>
          </section>
          {freeStock.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">{t("new.stock")}</h3>
              <div className="grid grid-cols-4 gap-2">
                {freeStock.map((stock) => option(stock, choice.kind === "stock" && choice.route === stock, () => setChoice({kind: "stock", route: stock}), <LayoutTemplate className="size-4" strokeWidth={1.75} />, t(`stock.${stock}` as "stock.title"), stock))}
              </div>
              <p className="text-xs leading-relaxed text-faint-foreground">{t("new.stockHint")}</p>
            </section>
          )}
          {choice.kind === "starter" ? (
            <label className="block space-y-1.5">
              <span className="text-sm text-muted-foreground">{t("new.route")}</span>
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={route}
                  onChange={(event) => setRoute(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && !isImeKey(event) && void create()}
                  className="field h-8 w-48 rounded-md px-2.5 font-mono text-sm text-foreground outline-none"
                  aria-invalid={Boolean(error)}
                />
                <span className="font-mono text-xs text-faint-foreground">Content/UI/{routeFileName(effectiveRoute)}.tsx</span>
              </div>
              {error ? <p className="text-xs text-danger">{error}</p> : <p className="text-xs text-faint-foreground">{t("new.routeHint")}</p>}
            </label>
          ) : (
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <Checkbox checked={visual} onCheckedChange={(value) => setVisual(value === true)} className="mt-0.5" />
              <span>
                {t("new.visual")}
                <span className="block text-xs text-faint-foreground">{t("new.visualHint")}</span>
              </span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button onClick={() => void create()} disabled={busy || Boolean(error)}>
            {busy && <Loader2 className="animate-spin" />}
            {t("new.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const screensHistory = "screens";

/** Converts as one undo step: undo puts the original back, redo converts again. */
export async function convertWithUndo(entry: ScreenEntry, label: string): Promise<string[]> {
  return historyStep(screensHistory, label, async () => {
    let conversion = await untracked(() => convertScreen(entry));
    addFileAction({
      undo: () => conversion.undo.restore(),
      redo: async () => {
        conversion = await convertScreen(entry);
      },
    });
    return conversion.notes;
  });
}

export function ConvertDialog({entry, animated, onClose, onConverted}: {entry: ScreenEntry; animated?: boolean; onClose(): void; onConverted(): void}) {
  const t = useT(screens);
  const [busy, setBusy] = useState(false);
  const canonical = /\.(?:pxui|pxuicomponent)$/iu.test(entry.path);
  const convert = async () => {
    setBusy(true);
    try {
      const label = t("history.converted", {name: entry.route ?? entry.label});
      const notes = await convertWithUndo(entry, label);
      onConverted();
      onClose();
      toast.success(t("convert.done"), {
        description: notes.length > 0 ? t("convert.notes", {count: notes.length}) : t("convert.backup"),
        duration: 12_000,
        action: {label: t("convert.undo"), onClick: () => undoLatest(screensHistory, label)},
      });
      void useProject.getState().validate();
    } catch (failure) {
      showError(t("convert.failed"), failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-lg")}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ArrowRightLeft className="size-4 text-muted-foreground" strokeWidth={1.75} />{t("convert.title")}</DialogTitle>
          <DialogDescription className="font-mono text-xs">{entry.source}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>{t("convert.what")}</p>
          <ul className="space-y-1.5">
            <li className="flex gap-2"><Plus className="mt-[3px] size-3 shrink-0 text-success" strokeWidth={1.75} aria-hidden />{t("convert.gain")}</li>
            <li className="flex gap-2"><Plus className="mt-[3px] size-3 shrink-0 text-success" strokeWidth={1.75} aria-hidden />{t("convert.same")}</li>
            <li className="flex gap-2"><Minus className="mt-[3px] size-3 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />{canonical ? t("convert.lossCanonical") : t("convert.loss")}</li>
            {animated && <li className="flex gap-2"><Minus className="mt-[3px] size-3 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />{t("convert.lossAnimation")}</li>}
            <li className="flex gap-2"><RotateCcw className="mt-[3px] size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />{t("convert.backupNote")}</li>
          </ul>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button onClick={() => void convert()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {t("convert.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
