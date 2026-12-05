import {useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, valueLabel} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {readParam} from "@/lib/story/edit";
import type {StoryBlock} from "@/lib/story/model";
import {arrangedWithout, type StageState} from "@/lib/story/stage";
import {nearestPosition, onStagePositions, positionFraction, type StagePosition} from "@/lib/story/staging";
import {anchorOf, findCharacter, useElementSize} from "@/components/stage/StageView";
import {InfoTip} from "@/components/studio/info-tip";
import {doc, select, setParams, undo} from "./controller";
import {Avatar} from "./media";

// Dragging a character on the stage preview: it snaps to the named
// positions (the ticks along the floor), Alt places it freely (the nearest
// position plus an x/y offset). While it is dragged, the others' new places
// show as ghosts when they are arranged: a character given a position leaves
// the arranged ones, who share the stage again. The position is written on
// the row that last placed that character: the selected [show]/[move] when it
// is one, else the nearest one above.

interface Drag {
  alias: string;
  /** Where the pointer is, as a fraction of the stage (x) and stage pixels below where it started (y). */
  fraction: number;
  dy: number;
  free: boolean;
  startY: number;
}

/** The [show] or [move] row that placed `alias` last, at or above `index`. */
export function placingRow(blocks: readonly StoryBlock[], index: number, alias: string, matches: (name: string) => boolean): number {
  for (let row = Math.min(index, blocks.length - 1); row >= 0; row -= 1) {
    const block = blocks[row];
    if (block?.kind !== "command" || (block.name !== "show" && block.name !== "move")) continue;
    const character = readParam(block, "character");
    if (character !== undefined && (character === alias || matches(character))) return row;
  }
  return -1;
}

export function StageDragLayer({state, index}: {state: StageState; index: number}) {
  const t = useT(story);
  const manifest = useProject((store) => store.manifest);
  const characters = useProject((store) => store.characters);
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;
  const box = {width: width * scale, height: height * scale, left: (size.width - width * scale) / 2, top: (size.height - height * scale) / 2};
  const [drag, setDrag] = useState<Drag | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  const fractionAt = (event: {clientX: number}) => {
    const rect = stage.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
  };

  const drop = (current: Drag) => {
    const info = findCharacter(characters, current.alias);
    const matches = (name: string) => findCharacter(characters, name) === info && info !== undefined;
    const list = doc?.model.blocks ?? [];
    const row = placingRow(list, index, current.alias, matches);
    const name = info?.displayName ?? current.alias;
    if (row < 0) {
      toast(t("stage.noRow", {name}));
      return;
    }
    const position: StagePosition = nearestPosition(current.fraction, true);
    const fraction = positionFraction(position);
    const changes: Record<string, string | undefined> = {position};
    let offset = 0;
    if (current.free && fraction !== undefined) {
      offset = Math.round((current.fraction - fraction) * width);
      changes.x = offset === 0 ? undefined : String(offset);
      const dy = Math.round(current.dy);
      changes.y = dy === 0 ? undefined : String(dy);
    } else {
      // A snapped position is a fresh placement: no leftover offset.
      changes.x = undefined;
      changes.y = undefined;
    }
    if (!setParams(row, changes, `drag:${row}`)) return;
    if (row !== index) select(row);
    const label = valueLabel(t, position);
    toast(current.free && offset !== 0 ? t("stage.placed", {name, position: label, x: offset}) : t("stage.dragged", {name, position: label}), {
      action: {label: t("action.undo"), onClick: () => undo()},
    });
  };

  const onPointerDown = (alias: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDrag({alias, fraction: fractionAt(event), dy: 0, free: event.altKey, startY: event.clientY});
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    setDrag({...drag, fraction: fractionAt(event), dy: scale > 0 ? (event.clientY - drag.startY) / scale : 0, free: event.altKey});
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    const finished = {...drag, fraction: fractionAt(event), free: event.altKey};
    setDrag(null);
    // A click without a move is not a drag.
    const character = state.characters.find((item) => item.alias === finished.alias);
    if (character && Math.abs(finished.fraction - character.at) < 0.01 && !finished.free) return;
    drop(finished);
  };

  const ghosts = drag && state.arrange ? arrangedWithout(state, drag.alias) : null;
  const snapped = drag ? nearestPosition(drag.fraction, true) : null;
  const snappedAt = snapped ? positionFraction(snapped) ?? (snapped === "offstage-left" ? -0.04 : 1.04) : 0;

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {scale > 0 && (
        <div ref={stage} className="absolute" style={box}>
          {/* The named positions along the floor, shown while dragging. */}
          {drag && onStagePositions.map((position) => (
            <span key={position} className={cn("absolute bottom-0 h-3 w-px -translate-x-1/2", snapped === position ? "h-5 bg-blue" : "bg-white/50")}
              style={{left: `${positionFraction(position)! * 100}%`}} />
          ))}
          {drag && ghosts && [...ghosts].map(([alias, at]) => (
            <span key={alias} className="absolute bottom-[4%] -translate-x-1/2 rounded-full border border-dashed border-white/70 bg-black/30 p-0.5"
              style={{left: `${at * 100}%`}}>
              <Avatar name={alias} size={22} className="opacity-70" />
            </span>
          ))}
          {drag && snapped && (
            <span className="absolute bottom-[4%] -translate-x-1/2 rounded-full ring-2 ring-blue" style={{left: `${(drag.free ? drag.fraction : snappedAt) * 100}%`}}>
              <Avatar name={drag.alias} size={30} />
            </span>
          )}
          {drag && snapped && (
            <span className="absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-black/70 px-2 py-0.5 text-sm text-white">
              {valueLabel(t, snapped)}
            </span>
          )}
          {state.characters.map((character) => {
            const info = findCharacter(characters, character.alias);
            const anchor = anchorOf(info);
            const handleWidth = 0.16;
            const left = character.offstage === "left" ? -handleWidth : character.offstage === "right" ? 1 : character.at - handleWidth * anchor + (character.x ?? 0) / width;
            return (
              <button
                key={character.alias}
                type="button"
                aria-label={info?.displayName ?? character.alias}
                title={t("stage.dragHint")}
                onPointerDown={onPointerDown(character.alias)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                className={cn("group/actor pointer-events-auto absolute bottom-0 cursor-grab touch-none rounded-t-md outline-none",
                  "hover:outline-1 hover:outline-dashed hover:outline-white/60 focus-visible:outline-2 focus-visible:outline-blue",
                  drag?.alias === character.alias && "cursor-grabbing opacity-40")}
                style={{left: `${left * 100}%`, width: `${handleWidth * 100}%`, height: "72%"}}
              >
                <span className="absolute top-1 left-1/2 hidden -translate-x-1/2 rounded bg-black/70 px-1.5 text-sm whitespace-nowrap text-white group-hover/actor:block">
                  {info?.displayName ?? character.alias}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {state.characters.length > 0 && !drag && (
        <span className="pointer-events-auto absolute top-1.5 right-1.5">
          <InfoTip>{t("stage.dragHint")}</InfoTip>
        </span>
      )}
    </div>
  );
}
