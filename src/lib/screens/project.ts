// Screen files in the project: writing a Studio layout with its generated
// TSX, creating screens (blank, starter, or a stock screen via the CLI's
// `eject ui`), registering them in prismatix.json, and converting a
// hand-written or canonical screen into a Studio layout with a way back.

import {BridgeError, cli, fs} from "@/lib/host/bridge";
import {isLocale, type Locale} from "@/lib/i18n/locale";
import {currentText, recordDiskChange, untracked} from "@/lib/project/history";
import {basename, useProject} from "@/lib/project/store";
import {routeFileName, studioPathFor, tsxPathFor, type ScreenEntry} from "./files.ts";
import {generateTsx} from "./generate.ts";
import {importCanonical} from "./import.ts";
import {createNode, createPattern} from "./library.ts";
import {emptyDocument, walk, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";
import {backButton, collectionNode, inventoryNode, meterNode, statusPanelNode, type PieceVariables} from "./variable-pieces.ts";
import {addSlotControl, placeLook, projectSlots, slotScreenDocument, slotScreenSource, splitSlot, stockSlot, withPlace, withSlotEntry, withoutSlotEntry} from "./ui-slots.ts";
import {addRowButton, findMenuRow} from "./menu-row.ts";
import {isRestrictedScreen, screensApi} from "./client.ts";
import {reconcileSplashEntry, splashEntryFor} from "./screen-motion.ts";

/** A page's heading takes the screen's name. */
function retitle(node: StudioNode, title: string) {
  walk([node], (item) => {
    if (item.props.name === "Heading") item.props = {...item.props, text: title};
  });
}

/**
 * Adds a button that opens `route` to the HUD's quick menu or the title's
 * menu (one step when a screen is made, B3), copying the row's look and
 * spacing the row evenly again (menu-row.ts). False when that screen is not
 * a Studio layout or has no such row.
 */
export async function addMenuEntry(kind: "quick" | "title", label: string, action: {id: string; arguments?: Record<string, string>}, locale: Locale = "en"): Promise<boolean> {
  const store = useProject.getState();
  if (!store.root) return false;
  const host = store.manifest?.uiEntryPoints?.[kind === "quick" ? "hud" : "title"];
  const studioPath = host ? studioPathFor(`${store.root}/${host}`) : null;
  const doc = studioPath ? await Promise.resolve(store.documents[studioPath]?.text ?? fs.read(studioPath))
    .then((text) => JSON.parse(text) as StudioDocument).catch(() => null) : null;
  const row = doc ? findMenuRow(doc, kind) : null;
  if (studioPath && doc && row) {
    writeStudioScreen(studioPath, addRowButton(doc, row, label, action).document, {immediate: true});
    await flush();
    return true;
  }
  // A built-in HUD or a code-written title has no row the Studio can edit: the button goes into the menu's place
  // (hud.quick-menu, title.menu), where the Player puts it beside its own buttons.
  return addMenuButtonToPlace(kind === "quick" ? "hud.quick-menu" : "title.menu", label, action, locale);
}

async function addMenuButtonToPlace(slot: string, label: string, action: {id: string; arguments?: Record<string, string>}, locale: Locale): Promise<boolean> {
  try {
    const placed = await addToPlace(slot, "button", locale);
    const store = useProject.getState();
    const doc = JSON.parse(store.documents[placed.studioPath]?.text ?? await fs.read(placed.studioPath)) as StudioDocument;
    const names = new Set<string>();
    walk(doc.nodes, (node) => { if (typeof node.props.name === "string") names.add(node.props.name); });
    const route = action.id === "screen.open" ? action.arguments?.argument : undefined;
    const base = route && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(route)
      ? `Open${route[0]!.toUpperCase()}${route.slice(1).replace(/[-_]+(\w)/gu, (_m, char: string) => char.toUpperCase())}` : "MenuButton";
    let name = base;
    for (let index = 2; names.has(name); index += 1) name = `${base}${index}`;
    const named = (nodes: StudioNode[]): StudioNode[] => nodes.map((node) => node.id === placed.nodeId
      ? {...node, props: {...node.props, name, text: label, action: {id: action.id, arguments: action.arguments ?? {}}}}
      : {...node, children: named(node.children ?? [])});
    writeStudioScreen(placed.studioPath, {...doc, nodes: named(doc.nodes)}, {immediate: true});
    await flush();
    return true;
  } catch {
    return false;
  }
}

export function serializeStudio(doc: StudioDocument): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** Writes the layout and its generated TSX through the project store (autosave). */
export function writeStudioScreen(studioPath: string, doc: StudioDocument, options: {immediate?: boolean; history?: boolean} = {}): {studio: string; tsx: string} {
  const store = useProject.getState();
  const studio = serializeStudio(doc);
  const tsx = generateTsx(doc, basename(studioPath)).text;
  store.setText(studioPath, studio, options);
  store.setText(tsxFor(studioPath), tsx, options);
  return {studio, tsx};
}

export function tsxFor(studioPath: string): string {
  return studioPath.replace(/\.studio\.json$/u, ".tsx");
}

async function flush() {
  await useProject.getState().saveAll();
}

/**
 * The language a new screen's own words are written in: the game's (prismatix.json defaultLocale) when the
 * Studio has words for it, else the Studio's. A zh-TW game made from a zh-CN Studio gets 返回, not 返回/没有.
 */
export function contentLocale(studioLocale: Locale): Locale {
  const game = useProject.getState().manifest?.defaultLocale;
  return isLocale(game) ? game : studioLocale;
}

export type Starter = "blank" | "menu" | "overlay" | "splash" | "status" | "inventory" | "collection";

export async function createScreen(route: string, starter: Starter, studioLocale: Locale, options: {title?: string; variables?: PieceVariables} = {}): Promise<string> {
  const locale = contentLocale(studioLocale);
  const store = useProject.getState();
  const root = store.root!;
  const width = store.manifest?.resolution?.width ?? 1920;
  const height = store.manifest?.resolution?.height ?? 1080;
  const file = routeFileName(route);
  const rel = `Content/UI/${file}.tsx`;
  const tsxPath = `${root}/${rel}`;
  if ((await fs.stat(tsxPath)).exists) throw Object.assign(new Error(rel), {code: "exists"});
  const doc = emptyDocument(file, width, height);
  const scale = Math.min(width / 1920, height / 1080);
  const rootNode = doc.nodes[0]!;
  if (starter === "menu") {
    const backdrop = createNode("ColorRect", locale, scale);
    backdrop.props = {name: "Backdrop", fill: true, color: "#0B0D14FF"};
    const heading = createNode("Text", locale, scale);
    heading.props = {...heading.props, name: "Heading", position: [Math.round(144 * scale), Math.round(300 * scale)], size: [Math.round(1200 * scale), Math.round(110 * scale)], text: options.title ?? file, fontSize: Math.round(80 * scale)};
    rootNode.children = [backdrop, heading, createPattern("titleMenu", locale, scale)];
  } else if (starter === "splash") {
    // A startup (logo) screen: the game's name centred on black.
    const backdrop = createNode("ColorRect", locale, scale);
    backdrop.props = {name: "Backdrop", fill: true, color: "#000000FF"};
    const logo = createNode("Text", locale, scale);
    const name = store.manifest?.name ?? file;
    logo.props = {
      ...logo.props, name: "Logo", text: name, fontSize: Math.round(72 * scale), horizontalAlignment: "Center", verticalAlignment: "Center",
      position: [0, Math.round(height / 2 - 80 * scale)], size: [width, Math.round(160 * scale)],
    };
    rootNode.children = [backdrop, logo];
  } else if (starter === "status") {
    rootNode.children = [statusPanelNode(options.variables ?? {numbers: [], texts: [], lists: []}, locale, scale)];
    if (options.title) retitle(rootNode.children[0]!, options.title);
  } else if (starter === "inventory" || starter === "collection") {
    // A list variable's items on a dark page with a heading and 返回: rows with picture, name and description, or a grid of cards.
    // No list in the Story yet: one is declared for it (named after the screen), so the screen has items to show and compiles.
    const list = options.variables?.lists[0] ?? await declareListForScreen(root, route);
    const backdrop = createNode("ColorRect", locale, scale);
    backdrop.props = {name: "Backdrop", fill: true, color: "#0B0D14F2"};
    const heading = createNode("Text", locale, scale);
    heading.props = {...heading.props, name: "Heading", position: [Math.round(144 * scale), Math.round(72 * scale)], size: [Math.round(1200 * scale), Math.round(96 * scale)], text: options.title ?? file, fontSize: Math.round(60 * scale)};
    const body = starter === "inventory" ? inventoryNode(list, locale, scale, [480, 200]) : collectionNode(list, locale, scale);
    rootNode.children = [backdrop, heading, body, backButton(locale, scale)];
  } else if (starter === "overlay") {
    const scrim = createNode("ColorRect", locale, scale);
    scrim.props = {name: "Scrim", fill: true, color: "#000000B3"};
    rootNode.children = [scrim, createPattern("card", locale, scale)];
  }
  const studioPath = studioPathFor(tsxPath);
  writeStudioScreen(studioPath, doc, {immediate: true});
  await flush();
  await store.updateManifest((manifest) => ({
    ...manifest, uiEntryPoints: {...(manifest.uiEntryPoints ?? {}), [route]: rel},
    // The name the author gave it, shown instead of its route (files.ts listScreens).
    ...(options.title && options.title !== route ? {settings: {...manifest.settings, "studio.screenNames": {...(manifest.settings?.["studio.screenNames"] as Record<string, string> | undefined), [route]: options.title}}} : {}),
  }));
  return tsxPath;
}

/**
 * `[var <name>=[]]` in the entry Story, after its opening comments and any
 * top-level `[var]` lines there: where the Story editor declares a new
 * variable. The name comes from the screen's route; a taken one gets a number.
 */
export function withListDeclaration(story: string, route: string): {text: string; name: string} {
  const newline = story.includes("\r\n") ? "\r\n" : "\n";
  const lines = story.split(/\r?\n/u);
  const base = route.replace(/[^A-Za-z0-9_]+/gu, "_").replace(/^[^A-Za-z]+/u, "") || "items";
  let name = base;
  const taken = (candidate: string) => new RegExp(`^\\s*\\[(?:var|local)\\s+${candidate}\\s*=`, "mu").test(story);
  for (let index = 2; taken(name); index += 1) name = `${base}${index}`;
  let at = 0;
  while (at < lines.length && (/^\s*;/u.test(lines[at]!) || lines[at]!.trim() === "")) at += 1;
  if (at < lines.length && /^\s*\[var\s/u.test(lines[at]!)) while (at < lines.length && /^\s*\[var\s/u.test(lines[at]!)) at += 1;
  else while (at > 0 && lines[at - 1]!.trim() === "") at -= 1;
  lines.splice(at, 0, `[var ${name}=[]]`);
  return {text: lines.join(newline), name};
}

async function declareListForScreen(root: string, route: string): Promise<string | undefined> {
  const store = useProject.getState();
  const path = `${root}/Story/main.pxstory`;
  const story = store.documents[path]?.text ?? await fs.read(path).catch(() => null);
  if (story === null) return undefined;
  const {text, name} = withListDeclaration(story, route);
  store.setText(path, text, {immediate: true});
  await flush();
  return name;
}

/** Copies a stock Player screen with the CLI (`eject ui <route>`), which also registers it. */
export async function ejectStock(route: string): Promise<{path: string; error?: string}> {
  const store = useProject.getState();
  const root = store.root!;
  await flush();
  const manifestBefore = store.manifestPath ? await currentText(store.manifestPath) : null;
  const result = await cli.exec(["eject", "ui", route, "--project", root, "--json"], {projectRoot: root, timeoutMs: 120_000});
  const record = result.records.find((item) => Array.isArray((item as {created?: unknown}).created)) as {created?: string[]} | undefined;
  await store.reload();
  // Inside an undo step, what the CLI made can be taken back.
  if (store.manifestPath) await recordDiskChange(store.manifestPath, manifestBefore);
  for (const created of record?.created ?? []) await recordDiskChange(`${root}/${created}`, null);
  if (result.code !== 0) {
    const message = result.records.find((item) => item.severity === "error")?.message ?? result.stderr.trim().split("\n").pop() ?? `exit ${result.code}`;
    return {path: "", error: message};
  }
  const rel = record?.created?.[0] ?? `Content/UI/${routeFileName(route)}.tsx`;
  return {path: `${root}/${rel}`};
}

/**
 * Gives a customised built-in screen back to the Player: its files go to the
 * project's trash and its route leaves uiEntryPoints, so the game shows the
 * stock screen again. Inside a history step, undo puts the files and the
 * route back as they were.
 */
export async function restoreStock(entry: ScreenEntry): Promise<{trashed: string[]}> {
  const store = useProject.getState();
  const root = store.root!;
  if (!entry.route) throw new Error("not a route");
  await flush();
  const files = [...new Set([entry.path, tsxPathFor(entry.path), entry.studioPath])];
  const before = new Map<string, string | null>();
  for (const file of files) before.set(file, await currentText(file));
  const manifestBefore = store.manifestPath ? await currentText(store.manifestPath) : null;
  const trashed: string[] = [];
  for (const file of files) {
    if (before.get(file) === null) continue;
    trashed.push((await fs.trash(file, root)).trashed);
  }
  const route = entry.route;
  await store.updateManifest((manifest) => {
    const routes = {...(manifest.uiEntryPoints ?? {})};
    delete routes[route];
    return {...manifest, uiEntryPoints: routes};
  });
  for (const file of files) if (before.get(file) !== null) await recordDiskChange(file, before.get(file)!);
  if (store.manifestPath) await recordDiskChange(store.manifestPath, manifestBefore);
  await store.refreshFiles();
  return {trashed};
}

export interface ConversionUndo {
  restore(): Promise<void>;
}

/**
 * Turns a hand-written TSX (or canonical .pxui) screen into a Studio layout:
 * compiles it with the project's toolchain, imports the node tree, moves the
 * original to the project trash and writes the layout and generated TSX.
 */
export async function convertScreen(entry: ScreenEntry): Promise<{undo: ConversionUndo; notes: string[]}> {
  const store = useProject.getState();
  const root = store.root!;
  await flush();
  const compiled = await screensApi.compile(root, entry.path);
  // Not trusted: the screen was not compiled. The refusal, said calmly where it is shown (components/studio/error-toast.tsx).
  if (!compiled.document && isRestrictedScreen(compiled)) throw new BridgeError("untrusted", compiled.diagnostics[0]!.message);
  if (!compiled.document) {
    const first = compiled.diagnostics.find((item) => item.severity === "error");
    throw new Error(first ? `${first.code}: ${first.message}${first.details ? ` (${first.details})` : ""}` : "compile failed");
  }
  const canonical = /\.(?:pxui|pxuicomponent)$/iu.test(entry.path);
  const imported = importCanonical(compiled.document, canonical ? {} : {seeds: compiled.seeds, documentIdentity: compiled.documentIdentity});
  const tsxPath = tsxPathFor(entry.path);
  const studioPath = studioPathFor(entry.path);
  const trashedOriginal = (await fs.trash(entry.path, root)).trashed;
  const previousStudio = entry.hasStudio && (await fs.stat(studioPath)).exists ? (await fs.trash(studioPath, root)).trashed : null;
  // Forget cached copies of the files being replaced.
  useProject.setState((state) => {
    const documents = {...state.documents};
    delete documents[entry.path];
    delete documents[studioPath];
    delete documents[tsxPath];
    return {documents};
  });
  writeStudioScreen(studioPath, imported.document, {immediate: true});
  await flush();
  let manifestChanged = false;
  if (canonical) {
    const rel = tsxPath.slice(root.length + 1);
    manifestChanged = true;
    await store.updateManifest((manifest) => ({
      ...manifest,
      uiEntryPoints: entry.route ? {...(manifest.uiEntryPoints ?? {}), [entry.route]: rel} : manifest.uiEntryPoints,
      uiComponents: entry.component ? (manifest.uiComponents ?? []).map((item) => item.id === entry.component!.id ? {...item, source: rel} : item) : manifest.uiComponents,
    }));
  } else await store.refreshFiles();
  return {
    notes: imported.notes,
    undo: {
      async restore() {
        await useProject.getState().saveAll();
        await fs.trash(studioPath, root).catch(() => undefined);
        await fs.trash(tsxPath, root).catch(() => undefined);
        await fs.restore(trashedOriginal, entry.path);
        if (previousStudio) await fs.restore(previousStudio, studioPath);
        useProject.setState((state) => {
          const documents = {...state.documents};
          delete documents[entry.path];
          delete documents[studioPath];
          delete documents[tsxPath];
          return {documents};
        });
        if (manifestChanged) {
          await useProject.getState().updateManifest((manifest) => ({
            ...manifest,
            uiEntryPoints: entry.route ? {...(manifest.uiEntryPoints ?? {}), [entry.route]: entry.source} : manifest.uiEntryPoints,
            uiComponents: entry.component ? (manifest.uiComponents ?? []).map((item) => item.id === entry.component!.id ? {...item, source: entry.source} : item) : manifest.uiComponents,
          }));
        } else await useProject.getState().reload();
      },
    },
  };
}

/** Regenerates the TSX from the Studio layout (taking a detached screen back). */
export async function regenerate(entry: ScreenEntry): Promise<string | null> {
  const store = useProject.getState();
  const root = store.root!;
  const text = await fs.read(entry.studioPath);
  const doc = JSON.parse(text) as StudioDocument;
  let trashed: string | null = null;
  if ((await fs.stat(tsxPathFor(entry.path))).exists) trashed = (await fs.trash(tsxPathFor(entry.path), root)).trashed;
  useProject.setState((state) => {
    const documents = {...state.documents};
    delete documents[tsxPathFor(entry.path)];
    return {documents};
  });
  writeStudioScreen(entry.studioPath, doc, {immediate: true});
  await flush();
  await store.refreshFiles();
  return trashed;
}

/**
 * Keeps a startup screen's `player.splashes` entry naming states the layout
 * has: "" once its enter or exit animation is removed (so the Player plays
 * nothing and does not warn), the default again once it is back. It follows
 * the layout, undo included, so it is not an undo step of its own.
 */
export async function syncSplashEntry(doc: StudioDocument, sources: string[]) {
  const store = useProject.getState();
  const found = splashEntryFor(store.manifest?.settings, sources);
  if (!found) return;
  const next = reconcileSplashEntry(found.entry, doc);
  if (next === found.entry) return;
  await untracked(() => store.updateManifest((manifest) => {
    const list = Array.isArray(manifest.settings?.["player.splashes"]) ? [...manifest.settings["player.splashes"] as unknown[]] : [];
    if (list[found.index] === undefined) return manifest;
    list[found.index] = reconcileSplashEntry(list[found.index] as Record<string, unknown>, doc);
    return {...manifest, settings: {...manifest.settings, "player.splashes": list}};
  }));
}

/**
 * A screen an extension brings, made the project's own: its .pxui copied into
 * Content/UI and named in uiEntryPoints for its route (the project's screen
 * wins over the extension's, each pack's guide.md in PrisX/prismatix-extensions, "The screen"). Returns
 * the copy's path; the caller turns it into a Studio layout.
 */
export async function customizePackScreen(entry: ScreenEntry): Promise<string> {
  const store = useProject.getState();
  const root = store.root!;
  if (!entry.route || !entry.pack) throw new Error("not an extension's screen");
  await flush();
  const extension = entry.source.match(/\.(pxui|tsx)$/iu)?.[1]?.toLowerCase() ?? "pxui";
  let rel = `Content/UI/${routeFileName(entry.route)}.${extension}`;
  for (let n = 2; (await fs.stat(`${root}/${rel}`)).exists; n += 1) rel = `Content/UI/${routeFileName(entry.route)}${n}.${extension}`;
  await fs.mkdir(`${root}/Content/UI`).catch(() => undefined);
  await fs.copy(entry.path, `${root}/${rel}`);
  await recordDiskChange(`${root}/${rel}`, null);
  const route = entry.route;
  await store.updateManifest((manifest) => ({...manifest, uiEntryPoints: {...(manifest.uiEntryPoints ?? {}), [route]: rel}}));
  return `${root}/${rel}`;
}

export async function registerScreen(entry: ScreenEntry, route: string) {
  await useProject.getState().updateManifest((manifest) => ({...manifest, uiEntryPoints: {...(manifest.uiEntryPoints ?? {}), [route]: entry.source}}));
}

export type PlaceControl = "button" | "text" | "meter" | "picture";

/** A new control for a place, sized for a row of buttons (the place lays it out). */
export function placeControlNode(control: PlaceControl, locale: Locale, scale: number, variables?: PieceVariables, look?: ReturnType<typeof placeLook>, direction: "row" | "column" = "row"): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  if (control === "meter") {
    const meter = meterNode(variables?.ranged?.[0] ?? variables?.numbers[0], scale, [0, 0]);
    // A box stretches its children across (a row: to its height); a thin meter keeps its own and sits in the middle.
    const cross = direction === "row" ? "verticalSizeFlags" : "horizontalSizeFlags";
    meter.props = {...meter.props, size: [s(200), s(18)], runtimeProperties: {...(meter.props.runtimeProperties as Record<string, JsonValue> | undefined), [cross]: "ShrinkCenter"}};
    return meter;
  }
  if (control === "picture") {
    const picture = createNode("Image", locale, scale);
    picture.props = {...picture.props, name: "Picture", size: [s(56), s(56)], scaleMode: "Fit", mouseFilter: "Ignore"};
    return picture;
  }
  if (control === "text") {
    const text = createNode("Text", locale, scale);
    text.props = {...text.props, size: [s(220), s(44)], fontSize: s(26), verticalAlignment: "Center", mouseFilter: "Ignore"};
    return text;
  }
  const button = createNode("Button", locale, scale);
  button.props = {...button.props, size: [s(150), s(44)], fontSize: s(22)};
  // A button joins its row as one of the row's own (its kind, pictures, font, colours, size).
  if (look) return {...button, type: look.type, props: {...look.props, name: button.props.name ?? "Button", text: button.props.text ?? "", position: [0, 0]}};
  return button;
}

/**
 * Adds a control to a place (`hud.corner`…), without code: the place is
 * marked on its screen when that screen is a Studio layout without it; the
 * place's controls live in a screen of their own (Content/UI/Slots/…),
 * made and listed in prismatix.json `uiSlots` the first time.
 */
export async function addToPlace(slot: string, control: PlaceControl, studioLocale: Locale, variables?: PieceVariables): Promise<{tsxPath: string; studioPath: string; nodeId: string}> {
  const locale = contentLocale(studioLocale);
  const store = useProject.getState();
  const root = store.root!;
  const parts = splitSlot(slot);
  if (!parts) throw new Error(slot);
  const width = store.manifest?.resolution?.width ?? 1920;
  const height = store.manifest?.resolution?.height ?? 1080;
  const scale = Math.min(width / 1920, height / 1080);
  // The place on its screen.
  const host = store.manifest?.uiEntryPoints?.[parts.route];
  let direction: "row" | "column" = stockSlot(slot)?.direction ?? "row";
  let look: ReturnType<typeof placeLook> = null;
  if (host) {
    const hostStudio = studioPathFor(`${root}/${host}`);
    const text = store.documents[hostStudio]?.text ?? await fs.read(hostStudio).catch(() => null);
    if (text) {
      const doc = JSON.parse(text) as StudioDocument;
      const placed = withPlace(doc, slot);
      if (placed && placed.document !== doc) writeStudioScreen(hostStudio, placed.document, {immediate: true});
      look = placeLook(placed?.document ?? doc, slot);
      walk((placed?.document ?? doc).nodes, (node) => {
        if (node.id === placed?.id) direction = node.type === "VBox" ? "column" : "row";
      });
    }
  }
  // The place's own screen.
  const existing = projectSlots(store.manifest).find((item) => item.slot === slot);
  let rel = existing?.screen;
  if (!rel) {
    rel = slotScreenSource(slot);
    for (let index = 2; (await fs.stat(`${root}/${rel}`)).exists; index += 1) rel = slotScreenSource(slot).replace(/\.tsx$/u, `${index}.tsx`);
  }
  const tsxPath = `${root}/${rel}`;
  const studioPath = studioPathFor(tsxPath);
  const current = store.documents[studioPath]?.text ?? await fs.read(studioPath).catch(() => null);
  const doc = current ? JSON.parse(current) as StudioDocument : slotScreenDocument(slot, width, height);
  const node = placeControlNode(control, locale, scale, variables, look, direction);
  writeStudioScreen(studioPath, addSlotControl(doc, node, direction, Math.round(12 * scale)), {immediate: true});
  await flush();
  const entry = {slot, screen: rel};
  if (!existing) await store.updateManifest((manifest) => withSlotEntry(manifest, entry));
  await store.refreshFiles();
  return {tsxPath, studioPath, nodeId: node.id};
}

/** The project's controls leave a place (their screen stays in Content/UI/Slots, listed as a screen of its own). */
export async function removeFromPlace(entry: {slot: string; screen: string}) {
  await useProject.getState().updateManifest((manifest) => withoutSlotEntry(manifest, entry));
}
