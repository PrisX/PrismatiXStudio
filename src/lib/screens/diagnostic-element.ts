import type {StudioNode} from "./model.ts";

// Which element of a screen an engine finding is about, when it has no TSX
// line of its own: `validate`/`build` add the element's name to a UI check
// (`… ("Heading")`, engine d61c9a7b), the Player names the screen and element
// of a binding it cannot make (`… (Content/UI/Items.pxui, Heading.text)`),
// and the compiled document's index stays in `details` (`nodes[2].bindings.visible:…`).
// Since engine 140898e5 a finding carries `element: {id, name?}` itself.

export interface DiagnosticElement {
  /** The element's name, as the author gave it. */
  name?: string;
  /** Its index in the compiled screen document. */
  index?: number;
}

/** Whether a finding's file is a screen: its TSX, or the document the engine compiles from it. */
export function isScreenFile(file: string): boolean {
  return /\.(?:tsx|jsx|pxui|pxuicomponent)$/iu.test(file);
}

export function diagnosticElement(diagnostic: {message?: string; details?: unknown; element?: unknown}): DiagnosticElement {
  const message = diagnostic.message ?? "";
  const details = typeof diagnostic.details === "string" ? diagnostic.details : "";
  const given = diagnostic.element && typeof diagnostic.element === "object" ? diagnostic.element as {name?: unknown} : undefined;
  const player = /\([^(),]+\.pxui(?:component)?, ([^().,\s]+)\.[\w.]+\)\s*$/u.exec(message)?.[1];
  const cli = /\("([^"]+)"\)\s*$/u.exec(message)?.[1];
  const index = /^nodes\[(\d+)\]/u.exec(details)?.[1];
  const name = (typeof given?.name === "string" && given.name !== "" ? given.name : undefined) ?? player ?? cli;
  return {...(name ? {name} : {}), ...(index !== undefined ? {index: Number(index)} : {})};
}

const structural = new Set(["Group", "VBox", "HBox", "Grid"]);

/**
 * The node of a Studio-made screen a finding is about: the one at its index in
 * the compiled document (the generated TSX keeps the layout's order; several
 * top-level nodes sit in an implicit root), when that node has the finding's
 * name; else the first node with that name.
 */
export function nodeForElement(nodes: readonly StudioNode[], element: DiagnosticElement): string | undefined {
  if (element.index !== undefined) {
    const order: StudioNode[] = [];
    const visit = (list: readonly StudioNode[]) => {
      for (const node of list) {
        order.push(node);
        visit(node.children);
      }
    };
    visit(nodes);
    const implicitRoot = !(nodes.length === 1 && structural.has(nodes[0]!.type));
    const node = order[element.index - (implicitRoot ? 1 : 0)];
    if (node && (element.name === undefined || node.props.name === element.name)) return node.id;
  }
  if (element.name === undefined) return undefined;
  const named: string[] = [];
  const collect = (list: readonly StudioNode[]) => {
    for (const node of list) {
      if (node.props.name === element.name) named.push(node.id);
      collect(node.children);
    }
  };
  collect(nodes);
  return named[0];
}

/** The first node named `name` (a depth-first walk, as the Player finds names). */
export function nodeNamed(nodes: readonly StudioNode[], name: string): string | undefined {
  for (const node of nodes) {
    if (node.props.name === name) return node.id;
    const inner = nodeNamed(node.children, name);
    if (inner) return inner;
  }
  return undefined;
}
