// Ready-made HUD layers the Insert panel adds, wired the way the Player
// drives them: the confirmation (ConfirmDialog on dialog.visible, accept and
// cancel, a backdrop that cancels), the [input] panel (input.visible, the
// TextField named TextInput, accept and cancel), the choices (ChoiceList on
// dialogue.choices, ignoring the mouse around a choice button) and the
// notice (NoticePanel, which the Player slides in on a new chapter or song).
//
// On a screen built from the library they are the library's pieces in the
// screen's own style; otherwise the Insert panel's plain look. Each goes in
// at the top of its band (layer-roles.ts), so a dialog lands over the window.
//
// No React or app imports, so node can run it in tests.

import type {Locale} from "../i18n/locale.ts";
import {makeCtx, libraryFolder} from "../library/kit.ts";
import {choiceList, confirmDialog, inputPanel, noticePanel} from "../library/pieces.ts";
import {styleIds, styles, type StyleId} from "../library/styles.ts";
import {bandInsertIndex, derivedRole, layerRoot, roleBand, topLayers, type LayerRole} from "./layer-roles.ts";import {createPattern, inputPanel as plainInputPanel, noticePanel as plainNoticePanel} from "./library.ts";
import {allNames, insertNodes, nodeName, uniqueName, walk, type StudioDocument, type StudioNode} from "./model.ts";

export type HudLayerKind = "confirm" | "input" | "choices" | "notice";
export const hudLayerKinds: readonly HudLayerKind[] = ["confirm", "input", "choices", "notice"];

/** The role each comes with. */
export const hudLayerRoles: Record<HudLayerKind, LayerRole> = {confirm: "modal", input: "modal", choices: "overlay", notice: "overlay"};

/** The control the Player looks the layer up by: a screen has one of each. */
const playerControl: Record<HudLayerKind, {name: string; type?: StudioNode["type"]}> = {
  confirm: {name: "ConfirmDialog"},
  input: {name: "TextInput", type: "TextField"},
  choices: {name: "ChoiceList"},
  notice: {name: "NoticePanel"},
};

/** The layer of this kind the screen already has (the one holding the Player's control). */
export function existingHudLayer(doc: StudioDocument, kind: HudLayerKind): StudioNode | null {
  const wanted = playerControl[kind];
  let found: StudioNode | null = null;
  for (const layer of topLayers(doc)) {
    walk([layer], (node) => {
      if (found) return false;
      if (nodeName(node) === wanted.name && (!wanted.type || node.type === wanted.type)) found = layer;
    });
    if (found) return found;
  }
  return null;
}

/** The library style the screen is drawn in, from the art it uses. */
export function screenStyle(doc: StudioDocument): StyleId | null {
  const counts = new Map<StyleId, number>();
  const prefix = `${libraryFolder}/`;
  const visit = (value: unknown) => {
    if (typeof value === "string" && value.startsWith(prefix)) {
      const skin = value.slice(prefix.length).split("/")[0];
      const id = styleIds.find((style) => styles[style].skin === skin);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  walk(doc.nodes, (node) => {
    Object.values(node.props).forEach(visit);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** A new layer of `kind` for the screen. */
export function buildHudLayer(kind: HudLayerKind, doc: StudioDocument, locale: Locale): StudioNode {
  const {width, height} = doc.scene;
  const style = screenStyle(doc);
  if (style) {
    const ctx = makeCtx(width, height, locale, "");
    const look = styles[style];
    if (kind === "confirm") return confirmDialog(ctx, look);
    if (kind === "input") return inputPanel(ctx, look);
    if (kind === "choices") return choiceList(ctx, look);
    return noticePanel(ctx, look);
  }
  const scale = Math.min(width / 1920, height / 1080);
  if (kind === "confirm") return createPattern("confirmDialog", locale, scale);
  if (kind === "input") return plainInputPanel(locale, scale, width, height);
  if (kind === "choices") return createPattern("choiceList", locale, scale);
  return plainNoticePanel(locale, scale);
}

/** Adds the layer at the top of its band; its name stays the Player's (made unique only on a clash). */
export function addHudLayer(doc: StudioDocument, layer: StudioNode): {document: StudioDocument; id: string} {
  const root = layerRoot(doc);
  const named = {...layer, props: {...layer.props, name: uniqueName(nodeName(layer), allNames(doc.nodes))}};
  const index = bandInsertIndex(doc, roleBand(derivedRole(named, doc), named, doc));
  return {document: {...doc, nodes: insertNodes(doc.nodes, root?.id ?? null, [named], index)}, id: named.id};
}
