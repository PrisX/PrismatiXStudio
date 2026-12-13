import {screenMarks, useAiChanges} from "@/lib/mcp/changes";
import {useScreenEditor} from "@/lib/screens/editor";
import {studioPathFor} from "@/lib/screens/files";
import type {Rect} from "@/lib/screens/layout";
import type {ResolvedScene} from "@/lib/screens/resolve";
import {AiChangeChip} from "@/workspaces/story/AiMark";

// "Changed by AI" on a screen (lib/mcp/changes.ts): the nodes an assistant's
// edit_screen set, added or moved, while the change waits for review. The
// layer list puts the chip on the node's row; the canvas outlines the node
// (neutral and dashed: blue is selection) with the chip at its corner. Both
// open the Story mark's popover, with Keep and Revert.

const none = new Map<string, string>();

/** The marked nodes of the screen open in the editor: node id → change id. */
export function useScreenAiMarks(): Map<string, string> {
  // The editor holds the screen's source (.tsx); a change names its layout (.studio.json).
  const path = useScreenEditor((state) => state.path);
  return useAiChanges((state) => (path && state.batches.length > 0 ? screenMarks(studioPathFor(path), state) : none));
}

/** The chip on a layer row. */
export function LayerAiMark({id, marks}: {id: string; marks: Map<string, string>}) {
  const change = marks.get(id);
  return change ? <AiChangeChip id={change} side="right" className="ml-1" testId="ai-layer-mark" /> : null;
}

/** The outlines and chips of the marked nodes on the canvas, in the canvas's screen space. */
export function CanvasAiMarks({scene, screenRect}: {scene: ResolvedScene; screenRect(rect: Rect): Rect}) {
  const marks = useScreenAiMarks();
  if (marks.size === 0) return null;
  const shown = [...marks].flatMap(([id, change]) => {
    const box = scene.byId.get(id);
    return box && box.shown && !box.editorHidden && !box.ghost ? [{id, change, rect: screenRect(box.rect)}] : [];
  });
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="ai-canvas-marks">
      {shown.map(({id, change, rect}) => (
        <div key={id}>
          <div
            data-ai-node={id}
            // Light dashes over a dark edge: seen on a light screen and a dark one alike.
            className="absolute rounded-[2px] border border-dashed border-white/80 shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
            style={{left: rect.x, top: rect.y, width: Math.max(0, rect.w), height: Math.max(0, rect.h)}}
          />
          {/* Over the node's top-right corner, inside it when there is no room above. */}
          <div
            className="pointer-events-auto absolute"
            style={{left: rect.x + rect.w, top: rect.y, transform: rect.y >= 24 ? "translate(-100%, calc(-100% - 2px))" : "translate(calc(-100% - 2px), 2px)"}}
          >
            <AiChangeChip id={change} side="bottom" testId="ai-node-mark" className="border-white/20 bg-black/75 text-white/80 shadow-card backdrop-blur hover:border-white/40 hover:text-white" />
          </div>
        </div>
      ))}
    </div>
  );
}
