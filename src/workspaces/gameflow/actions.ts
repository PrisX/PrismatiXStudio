import {toast} from "sonner";
import {t, useLocale} from "@/lib/i18n";
import {gameflowMessages, type GameflowKey} from "@/lib/i18n/messages/gameflow";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {addFileAction, historyStep, undoLatest, untracked} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {isUntrustedError, showRestricted} from "@/lib/project/trust";
import {setEntryScene} from "@/lib/flow/index-edit";
import {manifestDefaults, patchManifest, patchSetting, settingOf} from "@/lib/project-settings/manifest";
import {catalogPath, emptyCatalog, type GameCatalog} from "@/lib/project-settings/game";
import {listScreens, usesAuthoredAnimation, type ScreenEntry} from "@/lib/screens/files";
import {convertScreen, createScreen, ejectStock, writeStudioScreen, type Starter} from "@/lib/screens/project";
import {isStudioDocument} from "@/lib/screens/model";
import {
  actionForTarget, moveItem, setNodeAction, withMenuRoute, withNavigation, type InputActionEntry, type Navigation, type NavTarget,
  type SplashEntry,
} from "@/lib/gameflow/model";

// Everything Screen flow writes, each edit one step of its history (Ctrl+Z):
// a screen's button action (its layout and generated TSX, as Screens writes
// them), prismatix.json's routes and player.* settings, game.pxgame's input
// actions and the story index's entry scene.

export const gameflowHistory = "gameflow";

export const tr = (key: GameflowKey, values?: Record<string, string | number>) => t(gameflowMessages, key, values);

function done(message: string) {
  toast(message, {action: {label: tr("toast.undo"), onClick: () => undoLatest(gameflowHistory, message)}});
}

function fail(error: unknown) {
  // Not trusted (copying a stock screen, converting one): the calm line with "Trust this project", not a failure.
  if (isUntrustedError(error)) {
    showRestricted();
    return;
  }
  toast.error(tr("toast.failed", {message: error instanceof Error ? error.message : String(error)}));
}

/** Edits made inside another one (part of its step) say nothing of their own. */
let nested = 0;

/** Runs one edit as one undo step, with a toast that offers Undo. */
async function edit(label: string, run: () => Promise<unknown> | unknown, options: {quiet?: boolean} = {}): Promise<boolean> {
  try {
    nested += 1;
    try {
      await historyStep(gameflowHistory, label, run);
    } finally {
      nested -= 1;
    }
    if (!options.quiet && nested === 0) done(label);
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

function project() {
  return useProject.getState();
}

function screenEntry(route: string): ScreenEntry | undefined {
  const state = project();
  return listScreens(state.root ?? "", state.manifest, state.files).find((entry) => entry.route === route);
}

export function targetText(target: NavTarget | {kind: "hideHud"} | {kind: "stay"}): string {
  switch (target.kind) {
    case "screen": return target.route;
    case "title": return tr("target.title");
    case "story": return target.scene ? tr("target.storyScene", {scene: target.scene}) : tr("target.story");
    case "continue": return tr("target.continue");
    case "back": return tr("target.back");
    case "quit": return tr("target.quit");
    case "none": return tr("target.none");
    case "hideHud": return tr("target.hideHud");
    case "stay": return tr("target.stay");
  }
}

// Buttons ----------------------------------------------------------------------------

/** Points a button of a Studio screen somewhere else (or removes its action). */
export async function retargetButton(route: string, key: string, buttonName: string, target: NavTarget, options: {quiet?: boolean} = {}): Promise<boolean> {
  const entry = screenEntry(route);
  if (!entry) return false;
  const label = target.kind === "none" ? tr("history.removeAction", {button: buttonName}) : tr("history.retarget", {button: buttonName, target: targetText(target)});
  return edit(label, async () => {
    const text = await project().loadText(entry.studioPath);
    const doc = JSON.parse(text) as unknown;
    if (!isStudioDocument(doc)) throw new Error(tr("toast.readOnly"));
    writeStudioScreen(entry.studioPath, setNodeAction(doc, key, actionForTarget(target)), {immediate: true});
  }, options);
}

// Screens ----------------------------------------------------------------------------

export function setStartScreen(route: string) {
  return edit(tr("history.start", {route}), () => patchManifest(["entry", "ui"], route));
}

export interface CreateOptions {
  route: string;
  starter: Starter;
  splash?: boolean;
  /** Point this row at the new screen. */
  connect?: (route: string) => Promise<unknown>;
}

export async function createFlowScreen(options: CreateOptions): Promise<boolean> {
  const locale = useLocale.getState().locale;
  return edit(tr("history.created", {route: options.route}), async () => {
    await createScreen(options.route, options.starter, locale);
    if (options.splash) {
      const source = project().manifest?.uiEntryPoints?.[options.route];
      if (source) await writeSplashes([...splashes(), {scene: source, minimumDuration: 3, skippable: true}]);
    }
    await options.connect?.(options.route);
  });
}

/**
 * Converts a hand-written screen to a Studio layout; undo puts the original
 * back. A screen written with animate/exit/states opens in Screens instead,
 * whose convert dialog says what the conversion would turn into keyframes.
 */
export async function convertToStudio(route: string) {
  const entry = screenEntry(route);
  if (!entry) return false;
  if (/\.[jt]sx$/iu.test(entry.path) && usesAuthoredAnimation(await project().loadText(entry.path).catch(() => null))) {
    useNav.getState().show({workspace: "screens", item: route});
    toast(tr("toast.animatedScreen"));
    return false;
  }
  return edit(tr("history.converted", {route}), async () => {
    let conversion = await untracked(() => convertScreen(entry));
    addFileAction({
      undo: () => conversion.undo.restore(),
      redo: async () => {
        conversion = await convertScreen(entry);
      },
    });
  });
}

/** `base`, or `base2`, `base3`… whichever no route has yet. */
export function freeRoute(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let index = 2; ; index += 1) if (!taken.includes(`${base}${index}`)) return `${base}${index}`;
}

/** Copies a stock screen into the project (eject) and makes it a Studio layout, then runs `connect`, as one step. */
export function copyStockScreen(route: string, connect?: (route: string) => Promise<unknown>) {
  return edit(tr("history.converted", {route}), async () => {
    const result = await ejectStock(route);
    if (result.error) throw new Error(result.error);
    await project().reload();
    const entry = screenEntry(route);
    if (!entry) throw new Error(route);
    let conversion = await untracked(() => convertScreen(entry));
    addFileAction({
      undo: () => conversion.undo.restore(),
      redo: async () => {
        conversion = await convertScreen(entry);
      },
    });
    await connect?.(route);
  });
}

// Startup screens ----------------------------------------------------------------------

export function splashes(): SplashEntry[] {
  const value = settingOf<SplashEntry[]>(project().manifest, "player.splashes");
  return Array.isArray(value) ? value : [];
}

function writeSplashes(next: SplashEntry[]) {
  return patchSetting("player.splashes", next.length === 0 ? undefined : next);
}

export function addSplash(route: string) {
  const source = project().manifest?.uiEntryPoints?.[route];
  if (!source) return Promise.resolve(false);
  return edit(tr("history.splashAdded", {route}), () => writeSplashes([...splashes(), {scene: source, minimumDuration: 3, skippable: true}]));
}

export function removeSplash(index: number) {
  return edit(tr("history.splashRemoved", {n: index + 1}), () => writeSplashes(splashes().filter((_, at) => at !== index)));
}

export function moveSplash(index: number, to: number) {
  return edit(tr("history.splashMoved"), () => writeSplashes(moveItem(splashes(), index, to)));
}

export function editSplash(index: number, change: Partial<SplashEntry>) {
  return edit(tr("history.splashEdited", {n: index + 1}), () => writeSplashes(splashes().map((splash, at) => {
    if (at !== index) return splash;
    const merged: SplashEntry = {...splash, ...change};
    for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
    return merged;
  })), {quiet: true});
}

// Settings -----------------------------------------------------------------------------

function navigation(): Navigation | undefined {
  return settingOf<Navigation>(project().manifest, "player.navigation");
}

/** "stay", "title", "quit" or a route. */
export function setAfterStoryEnd(value: string, shown: string) {
  return edit(tr("history.after", {target: shown}), () => patchSetting("player.navigation", withNavigation(navigation(), "afterStoryEnd", value)));
}

/** "hideHud", "none" or a route. */
export function setRightClick(value: string, shown: string) {
  return edit(tr("history.rightClick", {target: shown}), () => patchSetting("player.navigation", withNavigation(navigation(), "gameRightClick", value)));
}

export function setConfirmation(operation: "exit" | "returnToTitle", asks: boolean) {
  const current = settingOf<Record<string, unknown>>(project().manifest, "player.confirmations") ?? {};
  const next = {...current};
  if (asks) next[operation] = current[operation] ?? {};
  else delete next[operation];
  return edit(tr("history.confirm"), () => patchSetting("player.confirmations", Object.keys(next).length === 0 ? undefined : next));
}

// Input actions (Content/game.pxgame) ----------------------------------------------------

async function updateCatalog(update: (catalog: GameCatalog) => GameCatalog) {
  const state = project();
  const path = catalogPath(state.root ?? "", state.manifest);
  let catalog: GameCatalog;
  try {
    catalog = JSON.parse(await state.loadText(path)) as GameCatalog;
  } catch {
    catalog = emptyCatalog();
  }
  await state.writeJson(path, update(catalog));
  // Name the catalog in the manifest, as Project → Game data does, so every tool reads it.
  if (!state.manifest?.gameCatalog) await patchManifest(["gameCatalog"], manifestDefaults.gameCatalog);
}

/** The built-in Esc (`menu`) action opens `route` during the game, or nothing. */
export function setMenuRoute(route: string | null, shown: string) {
  return edit(tr("history.menuKey", {target: shown}), () => updateCatalog((catalog) => {
    const next = {...catalog};
    const actions = withMenuRoute(catalog.inputActions as InputActionEntry[] | undefined, route);
    if (actions === undefined || actions.length === 0) delete next.inputActions;
    else next.inputActions = actions as GameCatalog["inputActions"];
    return next;
  }));
}

/** An authored input action with a route opens another screen. */
export function setInputRoute(id: string, route: string) {
  return edit(tr("history.inputRoute", {key: id, target: route}), () => updateCatalog((catalog) => ({
    ...catalog,
    inputActions: (catalog.inputActions ?? []).map((action) => (action.id === id ? {...action, route} : action)),
  })));
}

// Story ---------------------------------------------------------------------------------

export function setEntry(sceneId: string) {
  const state = project();
  const index = state.storyIndex;
  if (!index) return Promise.resolve(false);
  const path = state.abs(state.manifest?.storyIndex ?? "Story/story.pxindex");
  return edit(tr("history.entry", {scene: sceneId}), () => state.writeJson(path, setEntryScene(index, sceneId)));
}

// Opening and playing -------------------------------------------------------------------

export function openScreen(route: string) {
  useNav.getState().show({workspace: "screens", item: route});
}

export function openScene(sceneId: string | undefined) {
  const scene = project().scenes.find((item) => item.id === sceneId) ?? project().scenes[0];
  if (scene) useNav.getState().show({workspace: "story", path: scene.path});
}

/** The real game from launch (splashes, title...), as players get it. */
export function playGame() {
  void usePlay.getState().start();
}

/** One screen in the live Preview. */
export function previewScreen(route: string) {
  void usePlay.getState().start({route});
}

/** The real game from a scene (the QA Player plays there). */
export function playScene(sceneId: string) {
  void usePlay.getState().start({at: sceneId});
}

export function copyText(text: string) {
  void navigator.clipboard.writeText(text).then(() => toast(tr("toast.copied", {text})), () => undefined);
}
