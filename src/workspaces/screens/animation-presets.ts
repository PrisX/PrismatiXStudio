import {record, type JsonValue, type Props, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {isItemsView} from "@/lib/screens/motion";
import {setProps} from "@/lib/screens/ops";

// Ready-made entrances, and copying a control's animation to others. Every
// preset is plain showTransition fields the Player supports; applying one
// keeps the control's own delay.

/** The props that make up a control's animation. */
export const animationKeys = [
  "showTransition", "hideTransition", "linearTransition", "stagger", "hoverScale", "itemShowTransition", "itemHoverScale", "showSound", "hideSound",
] as const;

export type PresetId = "fade" | "fadeUp" | "slideLeft" | "slideRight" | "drop" | "pop" | "zoom" | "wipe" | "cascade";

export interface Preset {
  id: PresetId;
  /** The show transition it writes. */
  show: Record<string, JsonValue>;
  /** Plays on a parent's children (or a list's items), one after another. */
  cascade?: number;
}

export const presets: Preset[] = [
  {id: "fade", show: {seconds: 0.3, offset: [0, 0]}},
  {id: "fadeUp", show: {seconds: 0.4, offset: [0, 32], ease: "cubic"}},
  {id: "slideLeft", show: {seconds: 0.45, offset: [-96, 0], ease: "cubic"}},
  {id: "slideRight", show: {seconds: 0.45, offset: [96, 0], ease: "cubic"}},
  {id: "drop", show: {seconds: 0.5, offset: [0, -64], ease: "back"}},
  {id: "pop", show: {seconds: 0.35, offset: [0, 0], scale: 0.6, ease: "back"}},
  {id: "zoom", show: {seconds: 0.5, offset: [0, 0], scale: 1.15, ease: "cubic"}},
  {id: "wipe", show: {seconds: 0.5, offset: [0, 0], wipe: "left", fade: false, ease: "cubic"}},
  {id: "cascade", show: {seconds: 0.35, offset: [0, 24], ease: "cubic"}, cascade: 0.07},
];

/** Whether a preset can go on the node (a cascade needs children or a list). */
export function presetFits(preset: Preset, node: StudioNode): boolean {
  return !preset.cascade || node.children.length > 0 || isItemsView(node);
}

function same(a: JsonValue | undefined, b: JsonValue | undefined) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** The preset a node's animation is, if any. */
export function presetOf(node: StudioNode): PresetId | undefined {
  const strip = (value: JsonValue | undefined) => {
    const object = record(value);
    if (!object) return undefined;
    const {delay: _delay, ...rest} = object;
    return rest as JsonValue;
  };
  for (const preset of presets) {
    if (preset.cascade) {
      const items = isItemsView(node);
      if (node.props.stagger !== preset.cascade) continue;
      if (items ? same(strip(node.props.itemShowTransition), preset.show) : node.children.length > 0 && node.children.every((child) => same(strip(child.props.showTransition), preset.show))) return preset.id;
    } else if (same(strip(node.props.showTransition), preset.show)) return preset.id;
  }
  return undefined;
}

const withDelay = (show: Record<string, JsonValue>, current: JsonValue | undefined): JsonValue => {
  const delay = record(current)?.delay;
  return (typeof delay === "number" && delay > 0 ? {...show, delay} : {...show}) as JsonValue;
};

/** Applies a preset to the nodes, as one change. */
export function applyPreset(doc: StudioDocument, nodes: StudioNode[], preset: Preset): StudioDocument {
  let next = doc;
  for (const node of nodes) {
    if (!presetFits(preset, node)) continue;
    if (!preset.cascade) {
      next = setProps(next, [node.id], (props) => ({...props, showTransition: withDelay(preset.show, props.showTransition)}));
    } else if (isItemsView(node)) {
      next = setProps(next, [node.id], (props) => ({...props, stagger: preset.cascade, itemShowTransition: withDelay(preset.show, props.itemShowTransition)}));
    } else {
      next = setProps(next, [node.id], (props) => ({...props, stagger: preset.cascade}));
      next = setProps(next, node.children.map((child) => child.id), (props) => ({...props, showTransition: withDelay(preset.show, props.showTransition)}));
    }
  }
  return next;
}

// Copy and paste ---------------------------------------------------------------------

let clipboard: Props | null = null;
const listeners = new Set<() => void>();

export const animationClipboard = {
  get: () => clipboard,
  set(node: StudioNode) {
    const copied: Props = {};
    for (const key of animationKeys) if (node.props[key] !== undefined) copied[key] = structuredClone(node.props[key]);
    clipboard = copied;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** Replaces the nodes' animation with the copied one. */
export function pasteAnimation(doc: StudioDocument, ids: string[]): StudioDocument {
  const copied = clipboard;
  if (!copied) return doc;
  return setProps(doc, ids, (props) => {
    const next: Props = {...props};
    for (const key of animationKeys) next[key] = copied[key] === undefined ? undefined : structuredClone(copied[key]);
    return next;
  });
}

/** Takes every animation prop off the nodes. */
export function clearAnimation(doc: StudioDocument, ids: string[]): StudioDocument {
  return setProps(doc, ids, (props) => {
    const next: Props = {...props};
    for (const key of animationKeys) next[key] = undefined;
    return next;
  });
}

export function hasAnimation(node: StudioNode): boolean {
  return animationKeys.some((key) => node.props[key] !== undefined);
}
