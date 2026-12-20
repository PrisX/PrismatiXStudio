// Canonical UI document -> Studio layout: the reverse of the SDK's lowering.
// Each canonical node becomes the typed JSX component that lowers back to it
// (Text, Slider, ItemsGrid...), with leftover runtime properties kept as
// `runtimeProperties`, so generating TSX from the result and compiling it
// again gives the same canonical document. It is also how the Studio shows a
// hand-written screen: its compiled nodes, read as Studio nodes.

import {canonicalTree, type CanonicalDocument, type CanonicalNode, type CanonicalTree} from "./canonical.ts";
import {canonicalLayout, geometryProps} from "./layout.ts";
import {
  compact, newId, paddingSides, record, type JsonValue, type NodeType, type Props, type StudioDocument, type StudioNode,
} from "./model.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export interface ImportOptions {
  /** Identity seed of each canonical node (bridge screens.compile `seeds`). */
  seeds?: readonly string[];
  documentIdentity?: {id?: string; stableId?: string};
  /** Keep canonical ids on every node (behaviour graphs refer to them). */
  keepIds?: boolean;
  /**
   * Studio ids from the compiled nodes' own ids, so the same control keeps
   * its id each time a hand-written screen is compiled again (its selection
   * and undo follow it across edits written into the file).
   */
  stableStudioIds?: boolean;
}

export interface ImportResult {
  document: StudioDocument;
  /** Canonical node index -> Studio node id. */
  byIndex: Map<number, string>;
  /** Studio node id -> canonical node index. */
  indexOf: Map<string, number>;
  /** Things the Studio layout cannot express exactly. */
  notes: string[];
}

function isColor(value: JsonValue | undefined): value is {type: "color"; value: string} {
  const item = record(value);
  return !!item && item.type === "color" && typeof item.value === "string" && Object.keys(item).length === 2;
}

function vec2(value: JsonValue | undefined): [number, number] | undefined {
  const item = record(value);
  return item && item.type === "vec2" && typeof item.x === "number" && typeof item.y === "number" && Object.keys(item).length === 3
    ? [item.x, item.y] : undefined;
}

function rect(value: JsonValue | undefined): [number, number, number, number] | undefined {
  const item = record(value);
  return item && item.type === "rect" && ["x", "y", "width", "height"].every((key) => typeof item[key] === "number") && Object.keys(item).length === 5
    ? [item.x as number, item.y as number, item.width as number, item.height as number] : undefined;
}

/** Moves runtime properties with a typed prop out of `rp` into `props`. */
function lift(rp: Record<string, JsonValue>, props: Props, keys: Record<string, string | ((value: JsonValue) => [string, JsonValue] | undefined)>) {
  for (const [key, target] of Object.entries(keys)) {
    if (!(key in rp)) continue;
    const value = rp[key]!;
    if (typeof target === "string") {
      props[target] = value;
      delete rp[key];
    } else {
      const converted = target(value);
      if (converted) {
        props[converted[0]] = converted[1];
        delete rp[key];
      }
    }
  }
}

const isString = (name: string) => (value: JsonValue): [string, JsonValue] | undefined => typeof value === "string" ? [name, value] : undefined;
const isNumber = (name: string) => (value: JsonValue): [string, JsonValue] | undefined => typeof value === "number" ? [name, value] : undefined;
const isBoolean = (name: string) => (value: JsonValue): [string, JsonValue] | undefined => typeof value === "boolean" ? [name, value] : undefined;
const oneOf = (name: string, values: readonly string[]) => (value: JsonValue): [string, JsonValue] | undefined =>
  typeof value === "string" && values.includes(value) ? [name, value] : undefined;

const horizontal = oneOf("horizontalAlignment", ["Left", "Center", "Right"]);
// Text that fits its box (engine dff69300).
const fitLifts = {minFontSize: isNumber("minFontSize"), textOverflow: oneOf("textOverflow", ["clip", "ellipsis"]), maxLines: isNumber("maxLines")};
const vertical = oneOf("verticalAlignment", ["Top", "Center", "Bottom"]);
const scaleModes = ["Stretch", "Fit", "Fill", "Original"];

const textLifts = {
  fontSize: isNumber("fontSize"), fontPath: isString("font"), letterSpacing: isNumber("letterSpacing"),
  wrap: isBoolean("wrap"), keepColor: isBoolean("keepColor"), outlineSize: isNumber("outlineSize"),
  outlineColor: (value: JsonValue): [string, JsonValue] | undefined => isColor(value) ? ["outlineColor", value.value] : undefined,
  horizontalAlignment: horizontal, verticalAlignment: vertical, ...fitLifts,
};
const buttonLifts = {
  fontSize: isNumber("fontSize"), fontPath: isString("font"), horizontalAlignment: horizontal, verticalAlignment: vertical, ...fitLifts,
  contentPadding: (value: JsonValue): [string, JsonValue] | undefined => {
    const sides = paddingSides(rect(value));
    return sides ? ["contentPadding", sides] : undefined;
  },
};
const statePathLifts = {
  normalPath: isString("normalPath"), hoverPath: isString("hoverPath"), pressedPath: isString("pressedPath"),
  disabledPath: isString("disabledPath"), scaleMode: oneOf("scaleMode", scaleModes),
};

/** A colour runtime property: {type: "color", value} as the SDK writes it, or a plain string. */
function colorValue(value: JsonValue | undefined): string | undefined {
  if (isColor(value)) return value.value;
  return typeof value === "string" ? value : undefined;
}

/**
 * textShadow, textGradient, bold and italic from their lowered runtime
 * properties (text-effects.ts). Only the properties present are written, so
 * the TSX lowers back to the same set.
 */
function liftTextEffects(rp: Record<string, JsonValue>, props: Props) {
  const shadowColor = colorValue(rp.textShadowColor);
  const shadowParts = {x: rp.textShadowOffsetX, y: rp.textShadowOffsetY, blur: rp.textShadowBlur};
  if (shadowColor !== undefined && Object.values(shadowParts).every((value) => value === undefined || typeof value === "number")) {
    props.textShadow = compact({color: shadowColor, ...shadowParts}) as JsonValue;
    for (const name of ["textShadowColor", "textShadowOffsetX", "textShadowOffsetY", "textShadowBlur"]) delete rp[name];
  }
  const from = colorValue(rp.textGradientFrom);
  const to = colorValue(rp.textGradientTo);
  const direction = rp.textGradientDirection;
  if (from !== undefined && to !== undefined && (direction === undefined || direction === "vertical" || direction === "horizontal")) {
    props.textGradient = direction === undefined ? [from, to] : [from, to, direction];
    for (const name of ["textGradientFrom", "textGradientTo", "textGradientDirection"]) delete rp[name];
  }
  for (const [name, prop] of [["fauxBold", "bold"], ["fauxItalic", "italic"]] as const) {
    const value = rp[name];
    if (typeof value !== "number" && typeof value !== "boolean") continue;
    // The SDK lowers `bold` (true) to -1, "follow the font size", `italic`
    // (true) to its 12° slant, and false to 0: they read back as booleans.
    props[prop] = value === 0 ? false
      : (name === "fauxBold" && value === -1) || (name === "fauxItalic" && value === 12) ? true : value;
    delete rp[name];
  }
}

function liftTransitions(rp: Record<string, JsonValue>, props: Props) {
  // showTransition / hideTransition, and a list's itemShowTransition, from
  // their lowered runtime properties (jsx-ui.ts).
  const forms = [
    {prop: "showTransition", seconds: "showTransitionSeconds", x: "showOffsetX", y: "showOffsetY", ease: "showTransitionEase",
      delay: "showDelaySeconds", wipe: "showWipe", scale: "showScale", fade: "showFade"},
    {prop: "hideTransition", seconds: "hideTransitionSeconds", x: "hideOffsetX", y: "hideOffsetY", ease: "hideTransitionEase",
      delay: undefined, wipe: "hideWipe", scale: "hideScale", fade: "hideFade"},
    {prop: "itemShowTransition", seconds: "itemShowTransitionSeconds", x: "itemShowOffsetX", y: "itemShowOffsetY", ease: "itemShowTransitionEase",
      delay: "itemShowDelaySeconds", wipe: "itemShowWipe", scale: "itemShowScale", fade: "itemShowFade"},
  ];
  for (const form of forms) {
    const seconds = rp[form.seconds];
    if (typeof seconds !== "number") continue;
    const x = rp[form.x];
    const y = rp[form.y];
    const ease = rp[form.ease];
    const delay = form.delay ? rp[form.delay] : undefined;
    const wipe = rp[form.wipe];
    const scale = rp[form.scale];
    const fade = rp[form.fade];
    if ((x !== undefined && typeof x !== "number") || (y !== undefined && typeof y !== "number")) continue;
    if (ease !== undefined && !["quad", "linear", "cubic", "back"].includes(ease as string)) continue;
    if ((delay !== undefined && typeof delay !== "number") || (scale !== undefined && typeof scale !== "number") ||
        (fade !== undefined && typeof fade !== "boolean") ||
        (wipe !== undefined && !["none", "left", "right", "up", "down"].includes(wipe as string))) continue;
    props[form.prop] = compact({
      seconds,
      offset: x !== undefined || y !== undefined ? [x ?? 0, y ?? 0] as JsonValue : undefined,
      ease, delay, wipe, scale, fade,
    }) as JsonValue;
    for (const name of [form.seconds, form.x, form.y, form.ease, form.delay, form.wipe, form.scale, form.fade])
      if (name) delete rp[name];
  }
  for (const [name, prop] of [["staggerSeconds", "stagger"], ["hoverScale", "hoverScale"], ["itemHoverScale", "itemHoverScale"]] as const) {
    if (typeof rp[name] !== "number") continue;
    props[prop] = rp[name];
    delete rp[name];
  }
  // showSound / hideSound from showSoundPath, -Variants, -Volume (and the show delay).
  for (const phase of ["show", "hide"] as const) {
    const path = rp[`${phase}SoundPath`];
    const variants = rp[`${phase}SoundVariants`];
    const volume = rp[`${phase}SoundVolume`];
    const delay = phase === "show" ? rp.showSoundDelaySeconds : undefined;
    if (path === undefined && variants === undefined) continue;
    if ((path !== undefined && typeof path !== "string") || (volume !== undefined && typeof volume !== "number") ||
        (delay !== undefined && typeof delay !== "number") ||
        (variants !== undefined && !(Array.isArray(variants) && variants.every((item) => typeof item === "string")))) continue;
    props[`${phase}Sound`] = variants === undefined && volume === undefined && delay === undefined
      ? path as string
      : compact({path, variants, volume, delay}) as JsonValue;
    for (const name of [`${phase}SoundPath`, `${phase}SoundVariants`, `${phase}SoundVolume`, ...(phase === "show" ? ["showSoundDelaySeconds"] : [])]) delete rp[name];
  }
}

function bindingProps(node: CanonicalNode, props: Props) {
  const bind: Record<string, JsonValue> = {};
  for (const [property, binding] of Object.entries(node.bindings ?? {})) {
    const formatter = binding.formatter;
    // A label's template: its words (translated under strings.<key> when it has one), filled in by the engine.
    if (property === "text" && typeof binding.template === "string") {
      props.template = binding.template;
      // A template without a textKey has no path.
      if (typeof binding.path === "string" && binding.path.startsWith("strings.") && binding.path.length > 8) props.textKey = binding.path.slice(8);
      continue;
    }
    if (binding.format && typeof binding.format === "object") {
      bind[property] = compact({path: binding.path, formatter, format: binding.format}) as JsonValue;
      continue;
    }
    // A comparison (`vars.coins > 0`): the condition's text form, as the TSX writes it.
    if (binding.compare && (property === "visible" || property === "enabled")) {
      const {op, value, path} = binding.compare;
      props[property === "visible" ? "visibleWhen" : "enabledWhen"] = `${binding.path} ${op} ${typeof value === "number" ? value : path}`;
      continue;
    }
    if (binding.compare) {
      bind[property] = compact({path: binding.path, compare: binding.compare as unknown as JsonValue}) as JsonValue;
      continue;
    }
    const shorthand = formatter === "Not" ? `!${binding.path}` : formatter === undefined ? binding.path : undefined;
    if (property === "visible" && shorthand !== undefined) props.visibleWhen = shorthand;
    else if (property === "enabled" && shorthand !== undefined) props.enabledWhen = shorthand;
    else if (property === "text" && formatter === undefined && binding.path.startsWith("strings.") && binding.path.length > 8)
      props.textKey = binding.path.slice(8);
    else bind[property] = shorthand !== undefined && !shorthand.startsWith("!!") ? shorthand : compact({path: binding.path, formatter}) as JsonValue;
  }
  if (Object.keys(bind).length > 0) props.bind = bind;
}

interface Context {
  document: CanonicalDocument;
  options: ImportOptions;
  byIndex: Map<number, string>;
  indexOf: Map<string, number>;
  notes: string[];
  /** Nodes the screen's own animations target by id (kept so the preview and the layout find them). */
  animated?: Set<string>;
}

/** The node ids a document's `animations` tracks name (TSX `animate`/`exit` compile to these). */
function animatedNodeIds(animations: unknown): Set<string> {
  const ids = new Set<string>();
  const clips = animations && typeof animations === "object" && Array.isArray((animations as {clips?: unknown}).clips) ? (animations as {clips: unknown[]}).clips : [];
  for (const clip of clips) {
    const tracks = clip && typeof clip === "object" && Array.isArray((clip as {tracks?: unknown}).tracks) ? (clip as {tracks: unknown[]}).tracks : [];
    for (const track of tracks) {
      const nodeId = track && typeof track === "object" ? (track as {nodeId?: unknown}).nodeId : undefined;
      if (typeof nodeId === "string") ids.add(nodeId);
    }
  }
  return ids;
}

function typeFor(node: CanonicalNode, children: CanonicalTree[]): NodeType {
  const rp = node.runtimeProperties ?? {};
  const rt = node.runtimeType;
  if (node.itemSource) {
    if (node.kind === "grid" && rt === "GridView") return "ItemsGrid";
    if (node.kind === "control" && rt === "ListView") return "ItemsList";
    if (node.kind === "control" && rt === "PlacedItemsView" && typeof node.itemSource.placement === "string") return "ItemsPlaced";
    return "Control";
  }
  if (node.assetId !== undefined && !(node.kind === "image" && rt === "TextureRect")) return "Control";
  const plainNode = node.text === undefined;
  switch (`${node.kind}/${rt ?? ""}`) {
    case "group/Control": return plainNode ? "Group" : "Control";
    case "vbox/VBoxContainer": return plainNode ? "VBox" : "Control";
    case "hbox/HBoxContainer": return plainNode ? "HBox" : "Control";
    case "grid/GridView": return plainNode ? "Grid" : "Control";
    case "label/Label": return "Text";
    case "label/RichTextLabel": return "RichTextLabel";
    case "button/Button": return "Button";
    case "button/TextureButton":
      if (typeof rp.bindingAction === "string") return rp.bindingDevice === "wheel" ? "WheelBindingButton" : "KeyBindingButton";
      return "TextureButton";
    case "image/TextureRect": return "Image";
    case "image/MotionRect": return typeof rp.path === "string" && plainNode ? "Motion" : "Control";
    case "image/SpriteText": return Array.isArray(rp.glyphs) && plainNode ? "SpriteText" : "Control";
    case "control/ColorRect": return isColor(rp.color) && plainNode ? "ColorRect" : "Control";
    case "control/LineEdit": return plainNode ? "TextField" : "Control";
    case "control/Slider": return plainNode ? "Slider" : "Control";
    case "control/Control":
      if (rp.modalCapture === true && children.length === 2 && children[0]!.node.name === "ModalBackdrop" && children[1]!.node.name === "ModalPanel") return "Modal";
      return "Control";
    default: return "Control";
  }
}

/** Builds a Modal's props from its backdrop and panel, or null when they are not the SDK's own. */
function modalProps(node: CanonicalNode, children: CanonicalTree[]): Props | null {
  const [backdrop, panel] = [children[0]!.node, children[1]!.node];
  const backdropRp = {...backdrop.runtimeProperties};
  const props: Props = {};
  const fill = canonicalLayout({fill: true}, false, false, node.layout.width, node.layout.height);
  const sameFill = JSON.stringify(backdrop.layout) === JSON.stringify(fill);
  if (!sameFill || backdropRp.focusMode !== "None" || !backdrop.visible || backdrop.locked || Object.keys(backdrop.bindings ?? {}).length > 0) return null;
  if (backdrop.accessibilityRole || backdrop.accessibilityDescription || backdrop.accessibilityFocusOrder !== undefined) return null;
  if (backdrop.runtimeType === "Button") {
    const appearance = backdrop.appearance ?? {};
    if (backdrop.text !== "" || Object.keys(appearance).length !== 1 || typeof appearance.backgroundColor !== "string") return null;
    if (Object.keys(backdropRp).length !== 1) return null;
    if (appearance.backgroundColor !== "#00000099") props.backdropColor = appearance.backgroundColor;
  } else if (backdrop.runtimeType === "TextureButton") {
    const path = backdropRp.normalPath;
    if (typeof path !== "string" || backdropRp.hoverPath !== path || backdropRp.pressedPath !== path || backdropRp.scaleMode !== "Stretch") return null;
    if (Object.keys(backdropRp).length !== 5 || backdrop.appearance || backdrop.text !== undefined) return null;
    props.backdropPath = path;
  } else return null;
  if (backdrop.onClick) props.backdropAction = backdrop.onClick as unknown as JsonValue;
  if (backdrop.accessibilityLabel !== undefined) props.backdropLabel = backdrop.accessibilityLabel;
  // The panel: Control({name: "ModalPanel", ...panel, mouseFilter: "Stop"}).
  const panelRp = panel.runtimeProperties ?? {};
  if (panel.kind !== "control" || panel.runtimeType !== "Control" || Object.keys(panelRp).length !== 1 || panelRp.mouseFilter !== "Stop") return null;
  if (panel.appearance || panel.onClick || panel.text !== undefined || !panel.visible || panel.locked || Object.keys(panel.bindings ?? {}).length > 0) return null;
  if (panel.accessibilityLabel || panel.accessibilityRole || panel.accessibilityDescription || panel.accessibilityFocusOrder !== undefined) return null;
  const expected = canonicalLayout({x: panel.layout.x, y: panel.layout.y, width: panel.layout.width, height: panel.layout.height}, false, false, node.layout.width, node.layout.height);
  if (JSON.stringify(expected) !== JSON.stringify(panel.layout)) return null;
  props.panel = {x: panel.layout.x, y: panel.layout.y, width: panel.layout.width, height: panel.layout.height};
  return props;
}

function importNode(tree: CanonicalTree, ctx: Context, containerOwned: boolean, parentWidth: number, parentHeight: number): StudioNode {
  const {node} = tree;
  const root = node.parentId === null;
  let type = typeFor(node, tree.children);
  const rp: Record<string, JsonValue> = {...(node.runtimeProperties ?? {})};
  const props: Props = {name: node.name};
  const seed = ctx.options.seeds?.[tree.index];
  if (ctx.options.keepIds || ctx.animated?.has(node.id)) props.id = node.id;
  else if (seed !== undefined && seed !== node.name) {
    if (uuidPattern.test(seed) && seed.toLowerCase() === node.id) props.id = node.id;
    else props.stableId = seed;
  }
  Object.assign(props, geometryProps(node.layout, containerOwned, root, parentWidth, parentHeight));
  if (!node.visible) props.visible = false;
  if (node.locked) props.locked = true;

  let modal: Props | null = null;
  if (type === "Modal") {
    modal = modalProps(node, tree.children);
    if (!modal) type = "Control";
  }

  // Common interaction and transition runtime properties.
  lift(rp, props, {
    focusMode: oneOf("focusMode", ["None", "Click", "All"]), mouseFilter: oneOf("mouseFilter", ["Stop", "Pass", "Ignore"]),
    modalCapture: isBoolean("modalCapture"), hoverSoundPath: isString("hoverSoundPath"), activateSoundPath: isString("activateSoundPath"),
    clipContent: isBoolean("clipContent"), linearTransition: isBoolean("linearTransition"),
  });
  liftTransitions(rp, props);

  switch (type) {
    case "Text":
      lift(rp, props, textLifts);
      liftTextEffects(rp, props);
      break;
    case "RichTextLabel":
      lift(rp, props, {...textLifts, vertical: isBoolean("vertical"), verticalRows: isNumber("verticalRows"), lineHeight: isNumber("lineHeight")});
      liftTextEffects(rp, props);
      break;
    case "Button":
      lift(rp, props, buttonLifts);
      break;
    case "TextureButton":
      lift(rp, props, {...buttonLifts, ...statePathLifts});
      break;
    case "KeyBindingButton":
    case "WheelBindingButton": {
      lift(rp, props, {...buttonLifts, ...statePathLifts});
      const texts = type === "KeyBindingButton"
        ? ["bindingAction", "bindingPrompt", "unboundText", "bindingConflictText", "bindingConfirmText", "bindingLimitText"]
        : ["bindingAction", "bindingPrompt", "unboundText", "wheelUpText", "wheelDownText"];
      const flags = type === "KeyBindingButton"
        ? ["escapeCancelsBinding", "allowSharedBinding", "confirmSharedBinding", "deleteClearsBinding", "addCapturedBinding", "selectableBindingKeys"]
        : ["escapeCancelsBinding", "deleteClearsBinding"];
      lift(rp, props, Object.fromEntries([...texts.map((key) => [key, isString(key)]), ...flags.map((key) => [key, isBoolean(key)])]));
      if (type === "WheelBindingButton") {
        lift(rp, props, {wheelThreshold: isNumber("wheelThreshold")});
        if (rp.bindingDevice === "wheel") delete rp.bindingDevice;
        // WheelBindingButton writes its default prompt itself.
        if (props.bindingPrompt === "Scroll up or down") delete props.bindingPrompt;
        else if (props.bindingPrompt === undefined) {
          // Without a prompt the lowering would add the default one.
          type = "TextureButton";
          rp.bindingDevice = "wheel";
          rp.bindingAction = props.bindingAction ?? "";
          delete props.bindingAction;
          for (const key of [...texts, ...flags, "wheelThreshold"]) {
            if (props[key] !== undefined) {
              rp[key] = props[key]!;
              delete props[key];
            }
          }
        }
      }
      break;
    }
    case "Image":
      lift(rp, props, {
        path: isString("path"), scaleMode: oneOf("scaleMode", scaleModes), lockAspectRatio: isBoolean("lockAspectRatio"),
        opacity: isNumber("opacity"), region: (value) => {
          const cell = rect(value);
          return cell && cell.every((item) => item >= 0) ? ["region", cell] : undefined;
        },
      });
      if (node.assetId !== undefined) props.assetId = node.assetId;
      break;
    case "Motion":
      lift(rp, props, {path: isString("path"), autoplay: isBoolean("autoplay"), playing: isBoolean("playing"), speed: isNumber("speed"), position: isNumber("playhead")});
      break;
    case "SpriteText":
      lift(rp, props, {glyphs: (value) => Array.isArray(value) ? ["glyphs", value] : undefined, text: isString("text"), advance: isNumber("advance")});
      break;
    case "ColorRect":
      lift(rp, props, {color: (value) => isColor(value) ? ["color", value.value] : undefined});
      if (props.mouseFilter === "Ignore") delete props.mouseFilter;
      else if (props.mouseFilter === undefined) {
        // ColorRect ignores the mouse unless told otherwise; keep an explicit absence.
        type = "Control";
        rp.color = {type: "color", value: props.color as string};
        delete props.color;
      }
      break;
    case "TextField":
      lift(rp, props, {text: isString("text"), placeholder: isString("placeholder")});
      break;
    case "Slider":
      lift(rp, props, {
        minimum: isNumber("minimum"), maximum: isNumber("maximum"), step: isNumber("step"), value: isNumber("value"),
        railPath: isString("railPath"), railHoverPath: isString("railHoverPath"), railPressedPath: isString("railPressedPath"),
        knobPath: isString("knobPath"), knobHoverPath: isString("knobHoverPath"), knobPressedPath: isString("knobPressedPath"),
        railHeight: isNumber("railHeight"), knobSize: isNumber("knobSize"), fillRailToValue: isBoolean("fillRailToValue"),
        optionKey: isString("option"),
      });
      break;
    case "ItemsGrid":
    case "ItemsList": {
      props.items = node.itemSource as unknown as JsonValue;
      lift(rp, props, {
        ...(type === "ItemsGrid" ? {columns: isNumber("columns")} : {}),
        itemExtent: (value) => {
          const v = vec2(value);
          return v ? ["itemExtent", v] : undefined;
        },
        gap: (value) => {
          const v = vec2(value);
          return v ? ["gap", v] : undefined;
        },
        overscan: isNumber("overscan"),
      });
      break;
    }
    case "ItemsPlaced": {
      props.items = node.itemSource as unknown as JsonValue;
      const area = rect(rp.choiceArea);
      const pitch = rp.choicePitch;
      const rows = rp.choiceRows;
      if (area && typeof pitch === "number" && (rows === undefined || typeof rows === "string") && area[2] > 0 && area[3] > 0) {
        const parsedRows: Record<string, number[]> = {};
        let valid = true;
        for (const part of (rows ?? "").split(";").filter(Boolean)) {
          const [count, offsets] = part.split(":");
          const values = (offsets ?? "").split(",").map(Number);
          if (!count || values.some((value) => !Number.isFinite(value)) || values.length !== Number(count)) valid = false;
          else parsedRows[count] = values;
        }
        if (valid && (rows === undefined || rows !== "")) {
          props.choiceLayout = compact({area, pitch: pitch === 0 ? undefined : pitch, rows: Object.keys(parsedRows).length > 0 ? parsedRows : undefined}) as JsonValue;
          delete rp.choiceArea;
          delete rp.choicePitch;
          delete rp.choiceRows;
        }
      }
      break;
    }
    case "Modal":
      Object.assign(props, modal);
      delete props.modalCapture;
      if (node.accessibilityRole === "dialog") {
        // Modal names itself a dialog.
      }
      break;
    case "Control":
      if (node.kind !== "control") props.kind = node.kind;
      if (node.runtimeType !== "Control") props.runtimeType = node.runtimeType ?? null;
      if (node.runtimeType === undefined) {
        ctx.notes.push(`${node.name}: no runtimeType`);
        delete props.runtimeType;
      }
      if (node.itemSource) props.itemSource = node.itemSource as unknown as JsonValue;
      if (node.assetId !== undefined) ctx.notes.push(`${node.name}: assetId is kept only on images`);
      break;
    default:
      break;
  }

  if (node.text !== undefined && type !== "TextField" && type !== "SpriteText") props.text = node.text;
  else if (node.text !== undefined) {
    // Their own `text` lives in runtime properties; a canonical text field is unusual.
    ctx.notes.push(`${node.name}: canonical text on ${type}`);
  }
  if (node.appearance && Object.keys(node.appearance).length > 0) props.style = {...node.appearance} as JsonValue;
  if (node.onClick) props.action = {id: node.onClick.id, arguments: node.onClick.arguments ?? {}};
  if (node.accessibilityLabel !== undefined) props.accessibilityLabel = node.accessibilityLabel;
  const defaultRole = type === "Slider" ? "slider" : type === "Modal" ? "dialog" : undefined;
  if (node.accessibilityRole !== undefined && node.accessibilityRole !== defaultRole) props.accessibilityRole = node.accessibilityRole;
  if (defaultRole && node.accessibilityRole === undefined) ctx.notes.push(`${node.name}: ${type} always has a role`);
  if (node.accessibilityDescription !== undefined) props.accessibilityDescription = node.accessibilityDescription;
  if (node.accessibilityFocusOrder !== undefined) props.accessibilityFocusOrder = node.accessibilityFocusOrder;
  bindingProps(node, props);
  if (node.componentInstance) props.componentInstance = node.componentInstance as JsonValue;
  if (node.componentSlot) props.componentSlot = node.componentSlot as JsonValue;
  if (Object.keys(rp).length > 0) props.runtimeProperties = rp;

  const id = ctx.options.stableStudioIds && typeof node.id === "string" && node.id !== "" && !ctx.indexOf.has(`c-${node.id}`) ? `c-${node.id}` : newId();
  ctx.byIndex.set(tree.index, id);
  ctx.indexOf.set(id, tree.index);
  const ownsLayout = ["stack", "hbox", "vbox", "grid"].includes(node.kind);
  let childTrees = tree.children;
  if (type === "Modal") {
    // The backdrop and panel are the Modal's own; the panel's children are its children.
    ctx.byIndex.set(tree.children[0]!.index, id);
    ctx.byIndex.set(tree.children[1]!.index, id);
    const panel = tree.children[1]!;
    childTrees = panel.children;
    return {
      id, type, props: compact(props),
      children: childTrees.map((child) => importNode(child, ctx, false, panel.node.layout.width, panel.node.layout.height)),
    };
  }
  return {
    id, type, props: compact(props),
    children: childTrees.map((child) => importNode(child, ctx, ownsLayout, node.layout.width, node.layout.height)),
  };
}

export function importCanonical(document: CanonicalDocument, options: ImportOptions = {}): ImportResult {
  const tree = canonicalTree(document);
  const ctx: Context = {document, options, byIndex: new Map(), indexOf: new Map(), notes: [],
    animated: document.format === "PrismatiXUIScene" ? animatedNodeIds(document.animations) : undefined};
  const behaviours = (document.behaviorGraph?.nodes.length ?? 0) + (document.behaviorTriggers?.length ?? 0) + (document.visualStateGroups?.length ?? 0) > 0;
  // Behaviour graphs and component interfaces refer to node ids. A canonical
  // .pxui has authored ids rather than seeds, so it keeps them too.
  const component = document.format === "PrismatiXUIComponent";
  if (behaviours || component || options.seeds === undefined) {
    ctx.options = {...options, keepIds: true, documentIdentity: {id: document.id}};
    options = ctx.options;
  }
  const nodes = tree ? [importNode(tree, ctx, false, document.width, document.height)] : [];
  const extra: Record<string, JsonValue> = {};
  if (options.documentIdentity?.id) extra.id = options.documentIdentity.id;
  if (options.documentIdentity?.stableId) extra.stableId = options.documentIdentity.stableId;
  if (document.revision !== undefined && document.revision !== 1) extra.revision = document.revision;
  if (document.theme?.length) extra.theme = document.theme as unknown as JsonValue;
  if (document.format === "PrismatiXUIScene") {
    if (document.behaviorGraph && (document.behaviorGraph.nodes.length || document.behaviorGraph.links.length || document.behaviorGraph.groups.length))
      extra.behaviorGraph = document.behaviorGraph as unknown as JsonValue;
    if (document.behaviorTriggers?.length) extra.behaviorTriggers = document.behaviorTriggers;
    if (document.visualStateGroups?.length) extra.visualStateGroups = document.visualStateGroups;
    if (document.animations !== undefined) extra.animations = document.animations;
  } else if (document.componentInterface) {
    const face = document.componentInterface as {properties?: unknown[]; signals?: unknown[]; slots?: unknown[]; metadata?: unknown};
    if (face.metadata !== undefined || face.properties?.length || face.signals?.length || face.slots?.length) extra.componentInterface = document.componentInterface;
  }
  return {
    document: {
      format: "PrismatiXStudioLayout",
      schemaRevision: 1,
      scene: compact({
        kind: document.format === "PrismatiXUIComponent" ? "component" as const : "scene" as const,
        name: document.name, width: document.width, height: document.height,
        extra: Object.keys(extra).length > 0 ? extra : undefined,
      }),
      nodes,
    },
    byIndex: ctx.byIndex,
    indexOf: ctx.indexOf,
    notes: ctx.notes,
  };
}
