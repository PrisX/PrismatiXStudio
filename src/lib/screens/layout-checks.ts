// What a screen's layout gets wrong before anyone plays it: a picture or
// sound file that is not in the project, a control partly or wholly outside
// the screen, text that does not fit its box in one of the game's languages
// (with long names and options), and, for a game played by touch, a control
// smaller than a fingertip. Each problem names its control so the problems
// list can select it; a control off the screen can be moved back in one step.
//
// The engine draws every screen at the project's resolution and letterboxes
// it into the window, so a layout is the same at 16:9, 4:3 or 21:9: "outside
// the screen" means outside that resolution.
//
// This module has no React or app imports so node can run it in tests.

import {movable} from "./ops.ts";
import {nodeName, nodeSpecs, num, paddingSides, record, walk, type StudioDocument, type StudioNode} from "./model.ts";
import {defaultFontSize, type Box, type ResolvedScene} from "./resolve.ts";

export type LayoutIssueKind = "missingFile" | "outside" | "partlyOutside" | "overflow" | "touchSmall";

export const layoutIssueCodes: Record<LayoutIssueKind, string> = {
  missingFile: "PXSTUDIO-UI-FILE",
  outside: "PXSTUDIO-UI-OFFSCREEN",
  partlyOutside: "PXSTUDIO-UI-CLIPPED",
  overflow: "PXSTUDIO-UI-OVERFLOW",
  touchSmall: "PXSTUDIO-UI-TOUCH",
};

export interface LayoutIssue {
  kind: LayoutIssueKind;
  code: string;
  severity: "error" | "warning";
  nodeId: string;
  name: string;
  /** missingFile: the file as the screen names it. */
  file?: string;
  /** overflow: the languages (locale ids) it overflows in. */
  languages?: string[];
  /** touchSmall: the control's smaller side and the least it should be, in game pixels. */
  size?: {actual: number; least: number};
  /** outside / partlyOutside: how far to move it to bring it in (game pixels). */
  move?: {dx: number; dy: number};
}

/** Props that name a file in the project. */
const fileProps = [
  "path", "normalPath", "hoverPath", "pressedPath", "disabledPath", "backdropPath",
  "railPath", "railHoverPath", "railPressedPath", "knobPath", "knobHoverPath", "knobPressedPath",
  "font", "hoverSoundPath", "activateSoundPath", "showSound", "hideSound",
] as const;

/** A value that is a file path (`Assets/UI/a.png`), not a font face (`|b`) or a bound value. */
function filePath(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "" || value.startsWith("|") || value.includes("$")) return undefined;
  return /\.[A-Za-z0-9]{2,5}$/u.test(value) ? value.replaceAll("\\", "/") : undefined;
}

/** Controls a player taps. */
const tapped = new Set(["Button", "TextureButton", "KeyBindingButton", "WheelBindingButton", "Toggle", "Radio"]);

/** The least side of a control tapped with a finger: about 5 mm on a 6-inch phone, as a share of the game's height. */
export const touchShare = 0.075;

export interface LayoutCheckOptions {
  /** The screen with every control drawn (no sample data): where things are. */
  design: ResolvedScene;
  /** The screen with sample data in each language to check (long names, four options). */
  languages: {locale: string; scene: ResolvedScene}[];
  /** Project-relative paths of the project's files ("/" separated); none given: files are not checked. */
  files?: ReadonlySet<string>;
  /** Files the Player or the Studio provides without the project having them. */
  provided?: (path: string) => boolean;
  /** The game is played by touch (an Android or iOS build, or player.touchProfile "on"). */
  touch?: boolean;
  measure: (text: string, fontSize: number) => {w: number; h: number};
}

function screenOverhang(box: Box, width: number, height: number): {dx: number; dy: number; outside: boolean} {
  const r = box.rect;
  const outside = r.x >= width || r.y >= height || r.x + r.w <= 0 || r.y + r.h <= 0;
  // The move that brings it in (as far as it fits).
  const dx = r.w > width ? -r.x : r.x < 0 ? -r.x : r.x + r.w > width ? width - r.x - r.w : 0;
  const dy = r.h > height ? -r.y : r.y < 0 ? -r.y : r.y + r.h > height ? height - r.y - r.h : 0;
  return {dx: Math.round(dx), dy: Math.round(dy), outside};
}

/** Whether `box`'s text is wider (or, wrapped, taller) than its box. */
export function textOverflows(box: Box, measure: LayoutCheckOptions["measure"]): boolean {
  const props = box.node.props;
  const text = box.text;
  if (!text || box.placeholder || !nodeSpecs[box.node.type].text) return false;
  // A box sized by its text always holds it.
  if (props.size === undefined && props.width === undefined && props.fill !== true && box.placement !== "flow") return false;
  const fontSize = num(props.fontSize, defaultFontSize);
  const padding = paddingSides(props.contentPadding) ?? [0, 0, 0, 0];
  const width = box.rect.w - padding[0] - padding[2];
  const height = box.rect.h - padding[1] - padding[3];
  if (width <= 0 || height <= 0) return false;
  const size = measure(text, fontSize);
  // The measure pads 4 px; a pixel or two of difference is the font's, not the layout's.
  const slack = 2;
  // Vertical lines (top to bottom, right to left): a column per box height, each a line's height wide.
  if (props.vertical === true) {
    const columns = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil((measure(line, fontSize).w - 4) / height)), 0);
    return columns * fontSize * 1.35 > width + Math.max(slack, fontSize * 0.2);
  }
  if (props.wrap === true) {
    let lines = 0;
    for (const line of text.split("\n")) lines += Math.max(1, Math.ceil((measure(line, fontSize).w - 4) / width));
    return lines * fontSize * 1.35 > height + Math.max(slack, fontSize * 0.2);
  }
  return size.w - 4 > width + slack;
}

export function layoutChecks(doc: StudioDocument, options: LayoutCheckOptions): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const {width, height} = doc.scene;
  const nodes = new Map<string, StudioNode>();
  walk(doc.nodes, (node) => {
    nodes.set(node.id, node);
  });

  // Files the screen names that the project does not have.
  if (options.files) {
    walk(doc.nodes, (node) => {
      const seen = new Set<string>();
      for (const prop of fileProps) {
        const file = filePath(node.props[prop]);
        if (!file || seen.has(file) || options.files!.has(file) || options.provided?.(file)) continue;
        seen.add(file);
        issues.push({kind: "missingFile", code: layoutIssueCodes.missingFile, severity: "error", nodeId: node.id, name: nodeName(node), file});
      }
      const runtime = record(node.props.runtimeProperties);
      const runtimePath = filePath(runtime?.path);
      if (runtimePath && !seen.has(runtimePath) && !options.files!.has(runtimePath) && !options.provided?.(runtimePath)) {
        issues.push({kind: "missingFile", code: layoutIssueCodes.missingFile, severity: "error", nodeId: node.id, name: nodeName(node), file: runtimePath});
      }
    });
  }

  // Controls outside the screen (every control drawn, as while designing).
  for (const box of options.design.boxes) {
    if (box.ghost || box.placement === "root" || box.editorHidden || box.node.props.fill === true) continue;
    // Something that covers the screen (a backdrop bigger than it) is meant to, and a band across its whole width or height bleeds past the edges on purpose.
    if (box.rect.w >= width * 0.95 && box.rect.h >= height * 0.95) continue;
    if (box.rect.w >= width || box.rect.h >= height) continue;
    if (box.rect.w <= 0 || box.rect.h <= 0) continue;
    const {dx, dy, outside} = screenOverhang(box, width, height);
    // Inside a clipping parent (a scrolled list) a control may sit past its edge.
    if (outside) {
      issues.push({kind: "outside", code: layoutIssueCodes.outside, severity: "warning", nodeId: box.id, name: nodeName(box.node), ...(movable(box) ? {move: {dx, dy}} : {})});
      continue;
    }
    if (box.clip) continue;
    const tolerance = Math.max(2, Math.round(Math.min(width, height) * 0.004));
    if (Math.abs(dx) > tolerance || Math.abs(dy) > tolerance) {
      // Its parent is already outside: one problem, on the parent.
      const parent = box.parentId ? options.design.byId.get(box.parentId) : undefined;
      if (parent && parent.placement !== "root" && (Math.abs(screenOverhang(parent, width, height).dx) > tolerance || Math.abs(screenOverhang(parent, width, height).dy) > tolerance)) continue;
      issues.push({kind: "partlyOutside", code: layoutIssueCodes.partlyOutside, severity: "warning", nodeId: box.id, name: nodeName(box.node), ...(movable(box) ? {move: {dx, dy}} : {})});
    }
  }

  // Text that does not fit, per language (an item template's copies count as the template).
  const overflowing = new Map<string, Set<string>>();
  for (const {locale, scene} of options.languages) {
    for (const box of scene.boxes) {
      if (!box.shown || box.editorHidden || !textOverflows(box, options.measure)) continue;
      // A line in a clipping box that ends where the text does is cut there on purpose (a save slot's last line).
      if (box.clip && box.node.props.wrap !== true && box.clip.x >= box.rect.x - 2 && box.clip.x + box.clip.w <= box.rect.x + box.rect.w + 2) continue;
      const id = box.node.id;
      if (!nodes.has(id)) continue;
      const set = overflowing.get(id) ?? new Set<string>();
      set.add(locale);
      overflowing.set(id, set);
    }
  }
  for (const [id, locales] of overflowing) {
    const node = nodes.get(id)!;
    issues.push({kind: "overflow", code: layoutIssueCodes.overflow, severity: "warning", nodeId: id, name: nodeName(node), languages: [...locales]});
  }

  // Controls too small to tap.
  if (options.touch) {
    const least = Math.round(height * touchShare);
    const reported = new Set<string>();
    for (const box of options.design.boxes) {
      const id = box.node.id;
      if (reported.has(id) || box.editorHidden || !tapped.has(box.node.type) || !nodes.has(id)) continue;
      const actual = Math.round(Math.min(box.rect.w, box.rect.h));
      if (actual >= least || actual <= 0) continue;
      reported.add(id);
      issues.push({kind: "touchSmall", code: layoutIssueCodes.touchSmall, severity: "warning", nodeId: id, name: nodeName(box.node), size: {actual, least}});
    }
  }
  return issues;
}
