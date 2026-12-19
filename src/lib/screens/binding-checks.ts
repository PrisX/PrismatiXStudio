// Bindings that will find nothing when the game runs, found while editing
// (A3/D1): a control showing a Story variable that the Story does not declare
// (or a field its type has not), and a control bound to a bare word ("stamina")
// that is no data at all: the Player's PXUI2116 "Binding path does not exist on
// the ViewModel", said in the author's words with the control's name, and,
// when the word is a variable's name, a fix that binds the variable itself.
//
// Engine paths are left to the engine's own check: only what is certainly
// wrong is reported here, so this list and Play agree.
//
// No React or app imports: node tests run it.

import {conditionPaths, parseCondition} from "./conditions.ts";
import {nodeName, record, walk, type StudioDocument} from "./model.ts";
import {fieldsByType, legacyVariableRoot, parseVariablePath, variablePath, type VariableField} from "../variables/paths.ts";
import {parseTemplate, templateVariables} from "../variables/format.ts";
import type {StoryValueType} from "../variables/meta.ts";

export interface BindingIssue {
  kind: "missingVariable" | "missingPath";
  code: "PXSTUDIO-UI-VARIABLE" | "PXSTUDIO-UI-BINDING";
  nodeId: string;
  name: string;
  /** What the control asks for: the binding's key (text, value, visible…) and its path. */
  key: string;
  path: string;
  /** missingVariable: the variable named. */
  variable?: string;
  /** A variable with the bare word's name: bind that instead. */
  fix?: {key: string; path: string};
}

export const bindingIssueCode = {missingVariable: "PXSTUDIO-UI-VARIABLE", missingPath: "PXSTUDIO-UI-BINDING"} as const;

/** The field a bare word bound under `key` means for a variable of `type`. */
function fieldFor(key: string, type: StoryValueType): VariableField {
  if (key === "visible" || key === "enabled" || key === "visibleWhen" || key === "enabledWhen") return type === "list" || type === "table" ? "empty" : "value";
  if (key === "value") return "value";
  return "text";
}

export function bindingChecks(document: StudioDocument, declared: ReadonlyMap<string, StoryValueType>): BindingIssue[] {
  const issues: BindingIssue[] = [];
  walk(document.nodes, (node) => {
    const bindings: [string, string][] = [];
    for (const [key, value] of Object.entries(record(node.props.bind) ?? {})) {
      const path = typeof value === "string" ? value : record(value)?.path;
      if (typeof path === "string") bindings.push([key, path]);
    }
    // A condition: each path it reads (a comparison has two), with "not" kept on a path alone.
    for (const key of ["visibleWhen", "enabledWhen"]) {
      const text = node.props[key];
      if (typeof text !== "string") continue;
      const parsed = parseCondition(text);
      if (parsed?.compare) for (const path of conditionPaths(text)) bindings.push([`${key}:compare`, path]);
      else bindings.push([key, text]);
    }
    const items = record(node.props.items)?.path;
    if (typeof items === "string" && items) bindings.push(["items", items]);
    // A text with values: each Story variable it names ({學力}, {gold:,}, {vars.體力.percent}).
    if (typeof node.props.template === "string") {
      for (const part of parseTemplate(node.props.template)) {
        const name = part.variable ?? (part.path ? parseVariablePath(part.path)?.name : undefined);
        if (name && !declared.has(name.normalize("NFKC")))
          issues.push({kind: "missingVariable", code: bindingIssueCode.missingVariable, nodeId: node.id, name: nodeName(node), key: "template", path: part.written ?? name, variable: name});
      }
    }
    for (const [key, raw] of bindings) {
      const path = raw.startsWith("!") ? raw.slice(1) : raw;
      if (!path || path.startsWith("item.") || path.startsWith("$")) continue;
      const variable = parseVariablePath(path);
      if (variable && !variable.legacy) {
        const type = declared.get(variable.name);
        if (!type || !(fieldsByType[type] ?? []).includes(variable.field)) {
          issues.push({kind: "missingVariable", code: bindingIssueCode.missingVariable, nodeId: node.id, name: nodeName(node), key, path: raw, variable: variable.name});
        }
        continue;
      }
      // What the Studio's story-data extension published before the engine did: nothing publishes it now.
      if (path.startsWith(`${legacyVariableRoot}.`)) {
        const fix = variable && declared.has(variable.name) && !key.endsWith(":compare") ? {key, path: `${raw.startsWith("!") ? "!" : ""}${variablePath(variable.name, variable.field)}`} : undefined;
        issues.push({kind: "missingPath", code: bindingIssueCode.missingPath, nodeId: node.id, name: nodeName(node), key, path: raw, ...(fix ? {fix} : {})});
        continue;
      }
      // Every piece of data the Player or an extension publishes has a dot; a bare word is a variable's name typed in.
      if (!path.includes(".")) {
        const type = declared.get(path.normalize("NFKC"));
        // A side of a comparison is fixed in the condition's own menus, not by rebinding.
        const fix = type && !key.endsWith(":compare") ? {key, path: `${raw.startsWith("!") ? "!" : ""}${variablePath(path, fieldFor(key, type))}`} : undefined;
        issues.push({kind: "missingPath", code: bindingIssueCode.missingPath, nodeId: node.id, name: nodeName(node), key, path: raw, ...(fix ? {fix} : {})});
      }
    }
  });
  return issues;
}

/** The Story variables a screen shows or checks, by name, in the order they first appear (bindings, conditions, lists and texts with values). */
export function screenVariables(document: StudioDocument): string[] {
  const names: string[] = [];
  const add = (name: string | undefined) => {
    if (name && !names.includes(name)) names.push(name);
  };
  walk(document.nodes, (node) => {
    const paths: string[] = [];
    for (const value of Object.values(record(node.props.bind) ?? {})) {
      const path = typeof value === "string" ? value : record(value)?.path;
      if (typeof path === "string") paths.push(path);
    }
    for (const key of ["visibleWhen", "enabledWhen"]) if (typeof node.props[key] === "string") paths.push(...conditionPaths(node.props[key] as string));
    const items = record(node.props.items)?.path;
    if (typeof items === "string") paths.push(items);
    for (const path of paths) add(parseVariablePath(path.replace(/^!/u, ""))?.name);
    if (typeof node.props.template === "string") for (const name of templateVariables(node.props.template)) add(name);
  });
  return names;
}
