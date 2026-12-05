import {isGeneratedLabel} from "@/lib/story/analyze";
import {labelHead, mayLeaveScene, namesInScope, reachableLabelRows, subroutines} from "@/lib/story/scope";
import {doc, useEditor} from "./controller";
import {inferType, type ProjectScan, type ScannedVariable} from "./scan";

// What the pickers offer at a position in the open scene (lib/story/scope.ts):
// the variables a line there can read, and the labels a jump, an option or a
// [call] there can go to. Nothing out of reach is offered, so jumping into or
// out of a subroutine, or reading another subroutine's parameter, is not
// something a picker can do.

export interface ReachVariable {
  name: string;
  type: ScannedVariable["type"] | "unknown";
  /** A game variable, or a name only this place reaches. */
  kind: "game" | "param" | "local" | "loop";
  scope?: string;
}

/** The row of `id` in the open scene, else the line being edited or selected. */
export function rowOf(id?: string): number {
  const blocks = doc?.model.blocks ?? [];
  if (id) {
    const at = blocks.findIndex((block) => block.id === id);
    if (at >= 0) return at;
  }
  const state = useEditor.getState();
  return state.editing?.index ?? state.draft?.at ?? state.focus;
}

/** The variables a line at `row` reads: its subroutine's parameters and locals, its loops' variables, then the game's. */
export function variablesAt(scan: ProjectScan, row: number): ReachVariable[] {
  const blocks = doc?.model.blocks ?? [];
  const own = namesInScope(blocks, row).map((name): ReachVariable => ({
    name: name.name,
    kind: name.kind,
    type: name.kind === "loop" ? "unknown" : inferType(name.raw ?? ""),
  }));
  const shadowed = new Set(own.map((item) => item.name));
  // This scene's declarations count before the project scan has caught up with an edit.
  const game: ReachVariable[] = scan.variables.map((variable) => ({name: variable.name, type: variable.type, kind: "game", scope: variable.scope}));
  for (const variable of doc?.facts.variables ?? []) {
    if (!game.some((item) => item.name === variable.name)) game.push({name: variable.name, type: inferType(variable.value === "" ? "\"\"" : rawOf(variable.value), variable.type), kind: "game", scope: variable.scope});
  }
  return [...own.reverse(), ...game.filter((item) => !shadowed.has(item.name))];
}

/** A decoded [var] value as it would be written, for its type. */
function rawOf(value: string): string {
  return /^(?:-?\d+(?:\.\d+)?|true|false|\[.*\]|\{.*\})$/su.test(value.trim()) ? value : JSON.stringify(value);
}

export interface LabelChoice {
  /** What the field writes: the label, or `label scene=id` for another scene. */
  value: string;
  name: string;
  sceneId?: string;
  line?: number;
  /** A subroutine's parameters (for [call]). */
  params?: {name: string; raw: string}[];
}

/**
 * The labels a jump or option at `row` may go to (`jump`), or the
 * subroutines a [call] there may call (`call`): in this scene by row, and in
 * other scenes when the line is not inside a subroutine.
 */
export function labelChoices(scan: ProjectScan, row: number, purpose: "jump" | "call", sceneId: string | undefined, takesScene: boolean): LabelChoice[] {
  const blocks = doc?.model.blocks ?? [];
  const lineOf = (index: number) => doc?.facts.lineOf.get(blocks[index]!.id);
  const choices: LabelChoice[] = [];
  if (purpose === "jump") {
    for (const index of reachableLabelRows(blocks, row)) {
      const name = labelHead((blocks[index] as {name: string}).name).name;
      choices.push({value: name, name, line: lineOf(index)});
    }
  } else {
    // Any label may be called; subroutines first, then the rest (not one inside a subroutine).
    const subs = subroutines(blocks);
    for (const sub of subs) choices.push({value: sub.name, name: sub.name, line: lineOf(sub.row), params: sub.params});
    blocks.forEach((block, index) => {
      if (block.kind !== "label" || isGeneratedLabel(block.name)) return;
      if (subs.some((sub) => index >= sub.row && index <= sub.end)) return;
      const name = labelHead(block.name).name;
      choices.push({value: name, name, line: lineOf(index)});
    });
  }
  if (!takesScene || (purpose === "jump" && !mayLeaveScene(blocks, row))) return choices;
  for (const [id, labels] of scan.labels) {
    if (id === sceneId) continue;
    const subs = scan.subroutines.get(id) ?? [];
    for (const name of labels) {
      const sub = subs.find((item) => item.name === name);
      // A subroutine is reached only by [call]; a jump never goes there.
      if (purpose === "jump" && sub) continue;
      if (purpose === "call" && !sub) continue;
      choices.push({value: `${name} scene=${id}`, name, sceneId: id, ...(sub ? {params: sub.params} : {})});
    }
  }
  return choices;
}
