import type {StudioNode} from "./model.ts";

// Which element of a screen an engine finding is about, when it has no TSX
// line of its own: `validate`/`build` add the element's name to a UI check
// (`… ("Heading")`, engine d61c9a7b), the Player names the screen and element
// of a binding it cannot make (`… (Content/UI/Items.pxui, Heading.text)`),
// and the compiled document's index stays in `details` (`nodes[2].bindings.visible:…`).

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

export function diagnosticElement(diagnostic: {message?: string; details?: unknown}): DiagnosticElement {
  const message = diagnostic.message ?? "";
  const details = typeof diagnostic.details === "string" ? diagnostic.details : "";
  const player = /\([^(),]+\.pxui(?:component)?, ([^().,\s]+)\.[\w.]+\)\s*$/u.exec(message)?.[1];
  const cli = /\("([^"]+)"\)\s*$/u.exec(message)?.[1];
  const index = /^nodes\[(\d+)\]/u.exec(details)?.[1];
  const name = player ?? cli;
  return {...(name ? {name} : {}), ...(index !== undefined ? {index: Number(index)} : {})};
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
