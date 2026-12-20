import {useState} from "react";
import {showError} from "@/components/studio/error-toast";
import {ArrowRightLeft, ChevronDown, LayoutGrid, LayoutTemplate, Loader2, Minus, Package, Plus, RotateCcw, Square, SquareStack, UserSquare, type LucideIcon} from "lucide-react";
import {toast} from "sonner";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {addFileAction, historyStep, undoLatest, untracked} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {ejectableStockRoutes, validRoute, routeFileName, type ScreenEntry, type StockRoute} from "@/lib/screens/files";
import {addMenuEntry, convertScreen, createScreen, ejectStock, type Starter} from "@/lib/screens/project";
import {screenActions} from "@/lib/i18n/messages/screen-actions";
import {Segmented} from "@/components/studio/primitives";
import {usePieceVariables} from "./variable-data";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";

const dialogClass = "glass-strong border-white/10 bg-popover";

type Choice = {kind: "starter"; starter: Starter} | {kind: "stock"; route: StockRoute};

/** A route id for a screen named in any language: its ASCII letters, else `screen`, numbered when taken. */
export function routeForName(name: string, taken: readonly string[]): string {
  const slug = name.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9_-]+/gu, "-").replace(/^[^a-z]+/u, "").replace(/-+$/u, "").slice(0, 40);
  const base = slug || "screen";
  if (!taken.includes(base)) return base;
  for (let number = 2; ; number += 1) if (!taken.includes(`${base}${number}`)) return `${base}${number}`;
}

const starters: {starter: Starter; icon: LucideIcon}[] = [
  {starter: "blank", icon: Square}, {starter: "status", icon: UserSquare}, {starter: "inventory", icon: Package},
  {starter: "collection", icon: LayoutGrid}, {starter: "menu", icon: LayoutTemplate}, {starter: "overlay", icon: SquareStack},
];

export function NewScreenDialog({onClose, onCreated}: {onClose(): void; onCreated(path: string, convert: boolean): void}) {
  const t = useT(screens);
  const tn = useT(screenActions);
  const locale = useLocale((state) => state.locale);
  const manifest = useProject((state) => state.manifest);
  const pieceVariables = usePieceVariables();
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const freeStock = ejectableStockRoutes.filter((route) => !routes.includes(route));
  const [choice, setChoice] = useState<Choice>({kind: "starter", starter: "blank"});
  const [name, setName] = useState("");
  const [route, setRoute] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [openFrom, setOpenFrom] = useState<"none" | "quick" | "title">("none");
  const [visual, setVisual] = useState(true);
  const [busy, setBusy] = useState(false);
  const shownName = name.trim() || tn(`new.default.${choice.kind === "starter" ? choice.starter : "blank"}` as "new.default.blank");
  const effectiveRoute = choice.kind === "stock" ? choice.route : (route ?? routeForName(shownName, routes)).trim();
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
        const path = await historyStep(screensHistory, t("history.created", {route: effectiveRoute}), async () => {
          const created = await createScreen(effectiveRoute, choice.starter, locale, {title: shownName, variables: pieceVariables});
          // One step more: a button that opens it, in the quick menu or the title's menu.
          if (openFrom !== "none" && !await addMenuEntry(openFrom, shownName, {id: "screen.open", arguments: {argument: effectiveRoute}}, locale)) toast.warning(tn("new.noMenu"));
          return created;
        });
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
          <DialogDescription>{tn("new.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <section className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">{t("new.starters")}</h3>
            <div className="grid grid-cols-3 gap-2">
              {starters.map(({starter, icon: Icon}) => option(starter, choice.kind === "starter" && choice.starter === starter, () => setChoice({kind: "starter", starter}),
                <Icon className="size-4" strokeWidth={1.75} />, tn(`new.${starter}` as "new.blank"), tn(`new.${starter}.hint` as "new.blank.hint")))}
            </div>
          </section>
          {freeStock.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">{t("new.stock")}</h3>
              <div className="grid grid-cols-4 gap-2">
                {freeStock.map((stock) => option(stock, choice.kind === "stock" && choice.route === stock, () => setChoice({kind: "stock", route: stock}), <LayoutTemplate className="size-4" strokeWidth={1.75} />, t(`stock.${stock}` as "stock.title"), stock))}
              </div>
              <p className="text-xs leading-relaxed text-faint-foreground">{tn("new.stockHint")}</p>
            </section>
          )}
          {choice.kind === "starter" ? (
            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-sm text-muted-foreground">{tn("new.name")}</span>
                <input
                  autoFocus
                  value={name}
                  placeholder={shownName}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && !isImeKey(event) && void create()}
                  className="field h-8 w-72 rounded-md px-2.5 text-sm text-foreground outline-none"
                />
              </label>
              <div className="space-y-1.5">
                <span className="block text-sm text-muted-foreground">{tn("new.openFrom")}</span>
                <Segmented size="sm" value={openFrom} onChange={(next) => setOpenFrom(next as "none" | "quick" | "title")}
                  options={[{value: "none", label: tn("new.openFrom.none")}, {value: "quick", label: tn("new.openFrom.quick")}, {value: "title", label: tn("new.openFrom.title")}]} />
              </div>
              <div>
                <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className="flex h-7 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                  <ChevronDown className={cn("size-3.5 transition-transform", !details && "-rotate-90")} strokeWidth={2} />{tn("new.details")}
                </button>
                {details && (
                  <div className="space-y-1 pt-1 pl-4">
                    <span className="block text-sm text-muted-foreground">{tn("new.routeId")}</span>
                    <div className="flex items-center gap-2">
                      <input value={effectiveRoute} onChange={(event) => setRoute(event.target.value)} aria-invalid={Boolean(error)}
                        className="field h-8 w-48 rounded-md px-2.5 font-mono text-sm text-foreground outline-none" />
                      <span className="font-mono text-xs text-faint-foreground">Content/UI/{routeFileName(effectiveRoute)}.tsx</span>
                    </div>
                    <p className="text-xs text-faint-foreground">{tn("new.routeIdHint")}</p>
                  </div>
                )}
                {error && <p className="text-xs text-danger">{error}</p>}
              </div>
            </div>
          ) : (
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <Checkbox checked={visual} onCheckedChange={(value) => setVisual(value === true)} className="mt-0.5" />
              <span>
                {t("new.visual")}
                <span className="block text-xs text-faint-foreground">{tn("new.visualHint")}</span>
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
  const tn = useT(screenActions);
  const [files, setFiles] = useState(false);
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
          <DialogTitle className="flex items-center gap-2"><ArrowRightLeft className="size-4 text-muted-foreground" strokeWidth={1.75} />{tn("convert.title")}</DialogTitle>
          <DialogDescription>{entry.route ?? entry.label}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>{tn("convert.what")}</p>
          <ul className="space-y-1.5">
            <li className="flex gap-2"><Plus className="mt-[3px] size-3 shrink-0 text-success" strokeWidth={1.75} aria-hidden />{tn("convert.gain")}</li>
            <li className="flex gap-2"><Plus className="mt-[3px] size-3 shrink-0 text-success" strokeWidth={1.75} aria-hidden />{tn("convert.same")}</li>
            <li className="flex gap-2"><Minus className="mt-[3px] size-3 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />{canonical ? tn("convert.lossCanonical") : tn("convert.loss")}</li>
            {animated && <li className="flex gap-2"><Minus className="mt-[3px] size-3 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />{tn("convert.lossAnimation")}</li>}
            <li className="flex gap-2"><RotateCcw className="mt-[3px] size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />{tn("convert.backupNote")}</li>
          </ul>
          <div>
            <button type="button" aria-expanded={files} onClick={() => setFiles(!files)} className="flex h-7 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              <ChevronDown className={cn("size-3.5 transition-transform", !files && "-rotate-90")} strokeWidth={2} />{tn("convert.files")}
            </button>
            {files && <p className="pl-4 font-mono text-xs break-all text-faint-foreground">{entry.source}</p>}
          </div>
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
