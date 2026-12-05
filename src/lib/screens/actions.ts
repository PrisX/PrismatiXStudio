// Player actions as the typed `actions` builders write them
// (authoring-sdk/src/ui-actions.ts), and the reverse: the builder expression
// for an {id, arguments} pair, so generated TSX reads
// `action={actions.save.slot("$key")}` rather than a spelled-out id.

import type {JsonValue} from "./model.ts";

export interface UiActionValue {
  id: string;
  arguments?: Record<string, JsonValue>;
}

const noArgument: Record<string, string> = {
  "game.start": "actions.game.start",
  "game.continue": "actions.game.continue",
  "app.quit": "actions.app.quit",
  "overlay.close": "actions.screen.close",
  "title.open": "actions.screen.title",
  "save.open": "actions.screen.save",
  "load.open": "actions.screen.load",
  "settings.open": "actions.screen.settings",
  "licenses.open": "actions.screen.licenses",
  "backlog.open": "actions.screen.backlog",
  "gallery.open": "actions.screen.gallery",
  "extra.open": "actions.screen.extra",
  "replay.open": "actions.screen.replay",
  "music.open": "actions.screen.music",
  "flowchart.open": "actions.screen.flowchart",
  "save.quick": "actions.save.quick",
  "load.quick": "actions.load.quick",
  "saveLoad.confirm.accept": "actions.saveLoad.accept",
  "saveLoad.confirm.cancel": "actions.saveLoad.cancel",
  "saveLoad.error.dismiss": "actions.saveLoad.dismissError",
  "saveLoad.pending.cancel": "actions.saveLoad.cancelPending",
  "saveLoad.comment.accept": "actions.saveLoad.acceptComment",
  "saveLoad.comment.cancel": "actions.saveLoad.cancelComment",
  "choice.previous": "actions.choice.previous",
  "choice.next": "actions.choice.next",
  "mode.auto": "actions.mode.auto",
  "mode.skip": "actions.mode.skip",
  "hud.hide": "actions.hud.hide",
  "hud.toolbar.pin": "actions.hud.pinToolbar",
  "voice.replay": "actions.voice.replay",
  "input.accept": "actions.input.accept",
  "input.cancel": "actions.input.cancel",
  "dialog.accept": "actions.dialog.accept",
  "dialog.cancel": "actions.dialog.cancel",
  "dialog.toggleSkip": "actions.dialog.toggleDontAsk",
  "set.fullscreen.toggle": "actions.setting.toggleFullscreen",
  "settings.reset": "actions.setting.reset",
};

const buses = ["master", "bgm", "se", "voice"];
const slotActions: Record<string, string> = {
  "save.slot": "actions.save.slot", "load.slot": "actions.load.slot", "save.delete": "actions.save.delete",
  "save.copy": "actions.save.copy", "save.move": "actions.save.move", "save.comment": "actions.save.comment",
};

const isPlaceholder = (value: unknown): value is string => typeof value === "string" && value.startsWith("$");
const isSlot = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) || isPlaceholder(value);
const literal = (value: unknown) => JSON.stringify(value);

/** The `actions.*` expression that builds exactly this action, if there is one. */
export function actionBuilder(action: UiActionValue): string | null {
  const args = action.arguments ?? {};
  const keys = Object.keys(args);
  const only = (key: string) => keys.length === 1 && keys[0] === key;
  if (keys.length === 0) {
    if (noArgument[action.id]) return noArgument[action.id]!;
    const page = /^settings\.page(\d)$/u.exec(action.id);
    if (page) return `actions.screen.settingsPage(${page[1]})`;
    const step = /^set\.(master|bgm|se|voice)\.(up|down)$/u.exec(action.id);
    if (step) return `actions.setting.volume${step[2] === "up" ? "Up" : "Down"}(${literal(step[1])})`;
    const mute = /^set\.mute\.(master|bgm|se|voice)$/u.exec(action.id);
    if (mute) return `actions.setting.toggleMute(${literal(mute[1])})`;
    return null;
  }
  const builder = slotActions[action.id];
  if (builder && only("slot") && isSlot(args.slot)) return `${builder}(${literal(args.slot)})`;
  switch (action.id) {
    case "screen.open":
      return only("argument") && typeof args.argument === "string" ? `actions.screen.open(${literal(args.argument)})` : null;
    case "saveLoad.page": {
      const value = args.argument;
      return only("argument") && typeof value === "string" && /^-?\d+$/u.test(value) && String(Number(value)) === value
        ? `actions.save.page(${value})` : null;
    }
    case "choice.select":
      return only("index") && (typeof args.index === "number" || isPlaceholder(args.index)) ? `actions.choice.select(${literal(args.index)})` : null;
    case "backlog.voice":
    case "backlog.rollback":
      return only("index") && (typeof args.index === "number" || isPlaceholder(args.index))
        ? `actions.backlog.${action.id.split(".")[1]}(${literal(args.index)})` : null;
    case "backlog.scroll": {
      const value = args.argument;
      return only("argument") && typeof value === "string" && value.trim() !== "" && String(Number(value)) === value
        ? `actions.backlog.scroll(${value})` : null;
    }
    case "cg.view":
      return only("resource") && typeof args.resource === "string" ? `actions.gallery.view(${literal(args.resource)})` : null;
    case "replay.launch":
      return only("argument") && typeof args.argument === "string" ? `actions.replay.launch(${literal(args.argument)})` : null;
    case "option.set": {
      const match = only("argument") && typeof args.argument === "string" ? /^([A-Za-z0-9_]{1,48})=(-?\d+)$/u.exec(args.argument) : null;
      return match && String(Number(match[2])) === match[2] ? `actions.option.set(${literal(match[1])}, ${match[2]})` : null;
    }
    case "set.speed.value":
      return only("value") && typeof args.value === "number" ? `actions.setting.textSpeed(${args.value})` : null;
    case "set.fullscreen.value":
      return only("value") && typeof args.value === "boolean" ? `actions.setting.fullscreen(${args.value})` : null;
    case "set.skipread.value":
      return only("value") && typeof args.value === "boolean" ? `actions.setting.skipReadOnly(${args.value})` : null;
    case "set.language.value":
      return only("locale") && typeof args.locale === "string" ? `actions.setting.language(${literal(args.locale)})` : null;
    default: {
      const volume = /^set\.(master|bgm|se|voice)\.value$/u.exec(action.id);
      if (volume && buses.includes(volume[1]!) && only("value") && typeof args.value === "number")
        return `actions.setting.volume(${literal(volume[1])}, ${args.value})`;
      return null;
    }
  }
}

// The stock Player's actions (authoring-sdk/src/player-actions.ts). The
// bridge returns the SDK's own table (screens.contract); this copy is the
// fallback while it loads and drives the picker's grouping.
export type ArgumentType = "integer" | "boolean" | "string";
export interface PlayerActionSpec {
  argument?: {key: string; type: ArgumentType};
  category: string;
  owner?: "ui";
}

export const fallbackPlayerActions: Record<string, PlayerActionSpec> = {
  "game.start": {category: "Game"}, "game.continue": {category: "Game"}, "app.quit": {category: "Game"},
  "hud.hide": {category: "Game"}, "input.accept": {category: "Game"}, "input.cancel": {category: "Game"}, "mode.auto": {category: "Game"}, "mode.skip": {category: "Game"},
  "choice.select": {argument: {key: "index", type: "integer"}, category: "Game"},
  "choice.previous": {category: "Game"}, "choice.next": {category: "Game"}, "voice.replay": {category: "Game"},
  "backlog.voice": {argument: {key: "index", type: "integer"}, category: "Backlog"},
  "backlog.rollback": {argument: {key: "index", type: "integer"}, category: "Backlog"},
  "backlog.scroll": {argument: {key: "argument", type: "string"}, category: "Backlog", owner: "ui"},
  "hud.toolbar.pin": {category: "Game", owner: "ui"},
  "screen.open": {argument: {key: "argument", type: "string"}, category: "Navigation"},
  "title.open": {category: "Navigation"}, "save.open": {category: "Navigation"}, "load.open": {category: "Navigation"},
  "settings.open": {category: "Navigation"}, "licenses.open": {category: "Navigation"}, "backlog.open": {category: "Navigation"}, "gallery.open": {category: "Navigation"},
  "extra.open": {category: "Navigation"}, "replay.open": {category: "Navigation"}, "music.open": {category: "Navigation"},
  "flowchart.open": {category: "Navigation"}, "overlay.close": {category: "Navigation"},
  "dialog.accept": {category: "Confirmation"}, "dialog.cancel": {category: "Confirmation"}, "dialog.toggleSkip": {category: "Confirmation"},
  "save.slot": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "load.slot": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "saveLoad.page": {argument: {key: "argument", type: "string"}, category: "Save"},
  "save.quick": {category: "Save"}, "load.quick": {category: "Save"},
  "save.delete": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "save.copy": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "save.move": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "save.comment": {argument: {key: "slot", type: "integer"}, category: "Save"},
  "saveLoad.pending.cancel": {category: "Save"}, "saveLoad.comment.accept": {category: "Save"}, "saveLoad.comment.cancel": {category: "Save"},
  "set.master.value": {argument: {key: "value", type: "integer"}, category: "Settings"},
  "set.bgm.value": {argument: {key: "value", type: "integer"}, category: "Settings"},
  "set.se.value": {argument: {key: "value", type: "integer"}, category: "Settings"},
  "set.voice.value": {argument: {key: "value", type: "integer"}, category: "Settings"},
  "set.speed.value": {argument: {key: "value", type: "integer"}, category: "Settings"},
  "set.mute.master": {category: "Settings"}, "set.mute.bgm": {category: "Settings"}, "set.mute.se": {category: "Settings"}, "set.mute.voice": {category: "Settings"},
  "set.fullscreen.toggle": {category: "Settings"},
  "set.language.value": {argument: {key: "locale", type: "string"}, category: "Settings"},
  "settings.reset": {category: "Settings"},
  "option.set": {argument: {key: "argument", type: "string"}, category: "Settings"},
  "cg.view": {argument: {key: "resource", type: "string"}, category: "Gallery"},
  "replay.launch": {argument: {key: "argument", type: "string"}, category: "Replay"},
};

/** The typed argument of an action the Player declares, if it takes one. */
export function actionArgument(table: Record<string, PlayerActionSpec>, id: string) {
  return table[id]?.argument;
}

export function actionNamespaceIsPlayer(table: Record<string, PlayerActionSpec>, id: string): boolean {
  const namespace = id.slice(0, id.indexOf("."));
  return Object.keys(table).some((key) => key.startsWith(`${namespace}.`));
}
