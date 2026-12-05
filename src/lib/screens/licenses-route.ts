// A way to the Licenses screen (licenses.open): the stock title and settings
// have one; a project that replaced both needs one of its own, or players
// cannot read the licences the game ships (`pack` warns: PXCLI1229). The fix
// puts a quiet "Licenses" button in the top-right corner of the project's
// title screen (or its settings screen) when that screen is a Studio layout,
// as one undo step; a hand-written screen opens in Screens instead.

import {fs} from "@/lib/host/bridge";
import {historyStep} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {studioPathFor} from "./files.ts";
import {newId, type StudioDocument, type StudioNode} from "./model.ts";
import {writeStudioScreen} from "./project.ts";
import {stockText} from "./stock-text.ts";

/** Whether any part of `doc` opens the Licenses screen. */
export function opensLicenses(doc: StudioDocument): boolean {
  const walk = (nodes: readonly StudioNode[]): boolean => nodes.some((node) => {
    const action = node.props.action as {id?: unknown} | undefined;
    return (action && typeof action === "object" && action.id === "licenses.open") || walk(node.children);
  });
  return walk(doc.nodes);
}

/** `doc` with a Licenses button in its top-right corner (in the first group that fills the screen, else at the top level). */
export function withLicensesButton(doc: StudioDocument, label: string): StudioDocument {
  const scale = doc.scene.width / 1920;
  const s = (value: number) => Math.round(value * scale);
  const w = s(200);
  const button: StudioNode = {
    id: newId(), type: "Button", children: [],
    props: {
      name: "Licenses", position: [doc.scene.width - s(40) - w, s(28)], size: [w, s(48)], text: label, fontSize: s(22),
      style: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF14", textColor: "#FFFFFFA6", hoverTextColor: "#FFFFFFFF", cornerRadius: s(6)},
      action: {id: "licenses.open", arguments: {}}, focusMode: "All", accessibilityLabel: label,
    },
  };
  const root = doc.nodes.find((node) => node.type === "Group" && node.props.fill === true);
  if (!root) return {...doc, nodes: [...doc.nodes, button]};
  return {...doc, nodes: doc.nodes.map((node) => (node === root ? {...node, children: [...node.children, button]} : node))};
}

export type LicensesFix =
  | {done: "added"; route: string; path: string}
  | {done: "open"; route: string; path: string}
  | {done: "none"};

/**
 * Adds the Licenses button to the project's title screen (else its settings
 * screen). A screen without a Studio layout is not changed: the answer says
 * which screen to open.
 */
export async function addLicensesButton(scope: string, label: string): Promise<LicensesFix> {
  const {root, manifest, abs} = useProject.getState();
  const defaultLocale = manifest?.defaultLocale ?? "zh-TW";
  if (!root) return {done: "none"};
  for (const route of ["title", "settings"]) {
    const source = manifest?.uiEntryPoints?.[route];
    if (typeof source !== "string") continue;
    const path = abs(source);
    const studioPath = studioPathFor(path);
    const text = await useProject.getState().loadText(studioPath).catch(() => null);
    if (text === null) continue;
    let doc: StudioDocument;
    try {
      doc = JSON.parse(text) as StudioDocument;
    } catch {
      continue;
    }
    if (opensLicenses(doc)) return {done: "added", route, path};
    const word = stockText("licenses.title", defaultLocale) ?? label;
    await historyStep(scope, label, () => {
      writeStudioScreen(studioPath, withLicensesButton(doc, word), {immediate: true});
    });
    await useProject.getState().saveAll();
    return {done: "added", route, path};
  }
  // Hand-written screens: the author adds the button where it fits.
  for (const route of ["title", "settings"]) {
    const source = manifest?.uiEntryPoints?.[route];
    if (typeof source === "string" && (await fs.stat(abs(source)).catch(() => null))?.exists) return {done: "open", route, path: abs(source)};
  }
  return {done: "none"};
}
