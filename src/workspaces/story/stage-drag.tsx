import {useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent} from "react";
import {toast} from "sonner";
import {create} from "zustand";
import {Camera, Image as ImageIcon, LogOut, RotateCcw, Search, UserRoundPlus} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {direction as messages} from "@/lib/i18n/messages/direction";
import {expressionLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {useStoryAssetNames} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {arrangedWithout, type StageState} from "@/lib/story/stage";
import {nearestPosition, onStagePositions, positionFraction, type StagePosition} from "@/lib/story/staging";
import {
  backgroundRow, cameraRow, frameCamera, placeCharacter, removeCharacter, resetCamera, setBackground, setExpression, showCharacter,
  type SameCharacter, type StageEdit,
} from "@/lib/story/stage-edit";
import {anchorOf, findCharacter, useElementSize} from "@/components/stage/StageView";
import {InfoTip} from "@/components/studio/info-tip";
import {IconButton, Segmented} from "@/components/studio/primitives";
import {Popover, PopoverAnchor, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {applyStageEdit, doc, revealLine, undo} from "./controller";
import {AssetThumb, Avatar} from "./media";
import {ExpressionGrid} from "./ParamFields";

// The Story stage as something to work on (在舞台上直接拖): with a line
// selected, drag a character to one of the engine's positions (the slots
// show while dragging; Alt places freely), drag it off the edge to make it
// leave, drop one from the cast onto the stage, click it for another face,
// frame the camera by dragging and scrolling (回到自動 takes the framing
// away), click the empty stage for another background. Each gesture is one
// edit of the Story (lib/story/stage-edit.ts), one undo step, with a toast
// that names the line it wrote; what the Story computes or a custom command
// does is refused with the way to that line. Every gesture has keys.

type Picker = {kind: "expression"; alias: string} | {kind: "background"} | {kind: "cast"};

interface StageTools {
  /** Framing the camera: drags pan, the wheel zooms. */
  frame: boolean;
  /** The shot while it is being framed, drawn before it is written. */
  camera: {x: number; y: number; zoom: number} | null;
  picker: Picker | null;
  /**
   * 播放預覽 on a [camera], [depth] or [perform] line: the stage plays on from
   * that line (the engine's picture), or the sketch moves to it, for `ms`.
   */
  replay: {index: number; line: number; ms: number; nonce: number} | null;
}

export const useStageTools = create<StageTools>(() => ({frame: false, camera: null, picker: null, replay: null}));

/** How far past an edge (a fraction of the stage) a dropped character leaves. */
const leaveMargin = 0.02;
/** A press that moves less than this many screen pixels is a click. */
const clickSlop = 4;

/** The engine's positions on the stage, left to right (the two offstage ones are for writing by hand). */
const slots = onStagePositions as readonly StagePosition[];

function useSameCharacter(): SameCharacter {
  const characters = useProject((store) => store.characters);
  return useMemo(() => (written: string, alias: string) => written === alias || (findCharacter(characters, written)?.alias ?? written) === (findCharacter(characters, alias)?.alias ?? alias), [characters]);
}

/** A gesture's edit: written with a toast that names the line (and undoes it), or refused with the way to the line it needs. */
function useReport() {
  const t = useT(messages);
  return (edit: StageEdit, done: (line: number) => string, options: {name?: string; group?: string} = {}) => {
    if (edit.ok) {
      const line = applyStageEdit(edit, options.group);
      if (line !== null) toast(done(line), {id: options.group, action: {label: t("action.undo"), onClick: () => undo()}});
      return;
    }
    const message = edit.reason === "macro" ? t("refuse.macro", {line: edit.line ?? 0})
      : edit.reason === "computed" ? t("refuse.computed", {line: edit.line ?? 0})
      : edit.reason === "lineOffset" ? t("refuse.lineOffset", {line: edit.line ?? 0})
      : edit.reason === "noRow" ? t("refuse.noRow", {name: options.name ?? ""})
      : edit.reason === "here" ? t("refuse.here") : t("refuse.structure");
    const line = edit.line;
    toast(message, {id: "stage-refused", duration: 8000, ...(line !== undefined ? {action: {label: t("action.jump"), onClick: () => revealLine(line)}} : {})});
  };
}

interface Drag {
  alias: string;
  /** Where the pointer is, as a fraction of the stage (x), and stage pixels below where it started (y). */
  fraction: number;
  dy: number;
  free: boolean;
  startX: number;
  startY: number;
  moved: boolean;
}

/** The stage's box inside the preview (the picture keeps the game's aspect). */
function useStageBox() {
  const manifest = useProject((store) => store.manifest);
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;
  const box = {width: width * scale, height: height * scale, left: (size.width - width * scale) / 2, top: (size.height - height * scale) / 2};
  return {ref, scale, box, width, height};
}

export function StageDragLayer({state, index}: {state: StageState; index: number}) {
  const t = useT(messages);
  const ts = useT(story);
  const characters = useProject((store) => store.characters);
  const {ref, scale, box, width, height} = useStageBox();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropping, setDropping] = useState<{alias: string; fraction: number} | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const picker = useStageTools((tools) => tools.picker);
  const frame = useStageTools((tools) => tools.frame);
  const same = useSameCharacter();
  const report = useReport();
  const nameOf = (alias: string) => findCharacter(characters, alias)?.displayName ?? alias;

  const fractionAt = (event: {clientX: number}) => {
    const rect = stage.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
  };
  const model = () => doc?.model;

  const place = (alias: string, position: StagePosition, offset: {x: number; y: number} | null) => {
    const current = model();
    if (!current) return;
    report(placeCharacter(current, index, alias, position, offset, same), (line) => t("done.placed", {name: nameOf(alias), position: valueLabel(ts, position), line}), {name: nameOf(alias)});
  };
  const leave = (alias: string) => {
    const current = model();
    if (current) report(removeCharacter(current, index, alias), (line) => t("done.left", {name: nameOf(alias), line}));
  };

  const finish = (current: Drag) => {
    if (!current.moved) {
      // A click: another face for this character.
      useStageTools.setState({picker: {kind: "expression", alias: current.alias}});
      return;
    }
    if (current.fraction < -leaveMargin || current.fraction > 1 + leaveMargin) {
      leave(current.alias);
      return;
    }
    const position = nearestPosition(Math.max(0, Math.min(1, current.fraction)));
    const fraction = positionFraction(position) ?? 0.5;
    place(current.alias, position, current.free ? {x: Math.round((current.fraction - fraction) * width), y: Math.round(current.dy)} : null);
  };

  const onPointerDown = (alias: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || frame) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDrag({alias, fraction: fractionAt(event), dy: 0, free: event.altKey, startX: event.clientX, startY: event.clientY, moved: false});
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    const moved = drag.moved || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > clickSlop;
    setDrag({...drag, moved, fraction: fractionAt(event), dy: scale > 0 ? (event.clientY - drag.startY) / scale : 0, free: event.altKey});
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    const finished = {...drag, fraction: drag.moved ? fractionAt(event) : drag.fraction, free: event.altKey};
    setDrag(null);
    finish(finished);
  };

  /** Keys on a character: ←→ the next position, Delete leaves, Enter its face. */
  const onKeyDown = (alias: string, at: number, position: StagePosition | undefined) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (isImeKey(event)) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const here = slots.indexOf(position && slots.includes(position) ? position : nearestPosition(at));
      const next = slots[Math.max(0, Math.min(slots.length - 1, here + (event.key === "ArrowLeft" ? -1 : 1)))]!;
      if (next !== slots[here]) place(alias, next, null);
      requestAnimationFrame(() => handles.current.get(alias)?.focus());
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      leave(alias);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      useStageTools.setState({picker: {kind: "expression", alias}});
    }
  };

  // A character from the cast list (StageTools) dropped on the stage.
  const castOf = (event: ReactDragEvent) => (event.dataTransfer.types.includes(castType) ? event.dataTransfer.getData(castType) || dropping?.alias || "" : null);
  const onDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(castType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropping({alias: castDragging ?? "", fraction: fractionAt(event)});
  };
  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const alias = castOf(event);
    setDropping(null);
    if (!alias) return;
    event.preventDefault();
    const current = model();
    if (!current) return;
    const position = nearestPosition(Math.max(0, Math.min(1, fractionAt(event))));
    const onStage = state.characters.some((character) => same(character.alias, alias));
    report(showCharacter(current, index, alias, position, onStage, same),
      (line) => onStage ? t("done.placed", {name: nameOf(alias), position: valueLabel(ts, position), line}) : t("done.shown", {name: nameOf(alias), line}),
      {name: nameOf(alias)});
  };

  const ghosts = drag?.moved && state.arrange ? arrangedWithout(state, drag.alias) : null;
  const pointer = drag?.moved ? drag : dropping;
  const leaving = drag?.moved && (drag.fraction < -leaveMargin || drag.fraction > 1 + leaveMargin);
  const snapped = pointer && !leaving ? nearestPosition(Math.max(0, Math.min(1, pointer.fraction))) : null;
  const picking = picker?.kind === "expression" ? picker.alias : null;
  const pickingCharacter = picking ? state.characters.find((character) => character.alias === picking) : undefined;

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      {scale > 0 && (
        <div ref={stage} className="absolute" style={box} onDragOver={onDragOver} onDragLeave={() => setDropping(null)} onDrop={onDrop}>
          {/* The empty stage: a click picks another background. */}
          {!frame && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={t("tool.background")}
              onClick={() => useStageTools.setState({picker: {kind: "background"}})}
              className="pointer-events-auto absolute inset-0 cursor-pointer outline-none"
            />
          )}
          {frame && <CameraFrame state={state} index={index} scale={scale} width={width} height={height} />}
          {/* The engine's positions along the floor, while a character is dragged or dropped. */}
          {pointer && !leaving && slots.map((position) => (
            <span key={position} className="pointer-events-none absolute bottom-0 flex -translate-x-1/2 flex-col items-center" style={{left: `${positionFraction(position)! * 100}%`}}>
              <span className={cn("w-[3px] rounded-t-full", snapped === position ? "h-6 bg-blue" : "h-3 bg-white/55")} />
            </span>
          ))}
          {drag?.moved && (
            <>
              <span className={cn("pointer-events-none absolute inset-y-0 left-0 w-[7%] bg-gradient-to-r from-danger/45 to-transparent transition-opacity", leaving && drag.fraction < 0 ? "opacity-100" : "opacity-30")} />
              <span className={cn("pointer-events-none absolute inset-y-0 right-0 w-[7%] bg-gradient-to-l from-danger/45 to-transparent transition-opacity", leaving && drag.fraction > 1 ? "opacity-100" : "opacity-30")} />
            </>
          )}
          {ghosts && [...ghosts].map(([alias, at]) => (
            <span key={alias} className="pointer-events-none absolute bottom-[4%] -translate-x-1/2 rounded-full border border-dashed border-white/70 bg-black/30 p-0.5" style={{left: `${at * 100}%`}}>
              <Avatar name={alias} size={22} className="opacity-70" />
            </span>
          ))}
          {pointer && (
            <span
              className={cn("pointer-events-none absolute bottom-[4%] -translate-x-1/2 rounded-full ring-2", leaving ? "ring-danger" : "ring-blue")}
              style={{left: `${Math.max(-0.02, Math.min(1.02, drag?.free || leaving ? pointer.fraction : positionFraction(snapped!) ?? pointer.fraction)) * 100}%`}}
            >
              <Avatar name={pointer.alias} size={30} />
            </span>
          )}
          {pointer && (
            <span className={cn("pointer-events-none absolute top-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-md px-2 py-0.5 text-sm text-white", leaving ? "bg-danger/85" : "bg-black/75")}>
              {leaving ? <><LogOut className="size-3.5" strokeWidth={2} />{t("stage.leave")}</> : valueLabel(ts, snapped!)}
            </span>
          )}
          {!frame && state.characters.map((character) => {
            const info = findCharacter(characters, character.alias);
            const anchor = anchorOf(info);
            const handleWidth = 0.16;
            const left = character.offstage === "left" ? -handleWidth : character.offstage === "right" ? 1 : character.at - handleWidth * anchor + (character.x ?? 0) / width;
            return (
              <button
                key={character.alias}
                ref={(element) => {
                  if (element) handles.current.set(character.alias, element);
                  else handles.current.delete(character.alias);
                }}
                type="button"
                aria-label={info?.displayName ?? character.alias}
                aria-keyshortcuts="ArrowLeft ArrowRight Delete Enter"
                onPointerDown={onPointerDown(character.alias)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={onKeyDown(character.alias, character.at, character.position)}
                className={cn("group/actor pointer-events-auto absolute bottom-0 cursor-grab touch-none rounded-t-md outline-none",
                  "hover:outline-1 hover:outline-dashed hover:outline-white/60 focus-visible:outline-2 focus-visible:outline-blue",
                  drag?.alias === character.alias && drag.moved && "cursor-grabbing opacity-40")}
                style={{left: `${left * 100}%`, width: `${handleWidth * 100}%`, height: "72%"}}
              >
                <span className="absolute top-1 left-1/2 hidden -translate-x-1/2 rounded bg-black/75 px-1.5 text-sm whitespace-nowrap text-white group-hover/actor:block group-focus-visible/actor:block">
                  {info?.displayName ?? character.alias}
                </span>
              </button>
            );
          })}
          {pickingCharacter && (
            <ExpressionPopover
              alias={pickingCharacter.alias}
              current={pickingCharacter.expression}
              anchor={{left: `${Math.max(0, Math.min(1, pickingCharacter.at)) * 100}%`, top: "30%"}}
              onPick={(expression) => {
                const current = model();
                useStageTools.setState({picker: null});
                if (current) report(setExpression(current, index, pickingCharacter.alias, expression, same),
                  (line) => t("done.expression", {name: nameOf(pickingCharacter.alias), expression: expressionLabel(ts, expression), line}));
                requestAnimationFrame(() => handles.current.get(pickingCharacter.alias)?.focus());
              }}
            />
          )}
          {picker?.kind === "background" && <BackgroundPopover index={index} anchor={{left: "50%", top: "50%"}} />}
        </div>
      )}
    </div>
  );
}

const castType = "application/x-prismatix-character";
/** The character being dragged from the cast list (dataTransfer is unreadable until the drop). */
let castDragging: string | null = null;

/** Another face: the character's expressions as pictures, at the character. */
function ExpressionPopover({alias, current, anchor, onPick}: {alias: string; current?: string; anchor: {left: string; top: string}; onPick(expression: string): void}) {
  const t = useT(messages);
  const characters = useProject((store) => store.characters);
  const info = findCharacter(characters, alias);
  return (
    <Popover open onOpenChange={(open) => !open && useStageTools.setState({picker: null})}>
      <PopoverAnchor asChild><span className="pointer-events-none absolute size-px" style={anchor} /></PopoverAnchor>
      <PopoverContent side="left" align="start" className="glass-strong w-80 border-white/10 p-2.5">
        <p className="mb-2 text-sm font-semibold text-foreground">{t("pick.expression", {name: info?.displayName ?? alias})}</p>
        {info?.doc?.expressions.length ? (
          <ExpressionGrid character={alias} value={current} onChange={(value) => value && onPick(value)} />
        ) : <p className="text-sm text-muted-foreground">{t("pick.noExpressions")}</p>}
      </PopoverContent>
    </Popover>
  );
}

/** Another background: the project's backgrounds as pictures; it replaces the [bg] that shows it, or starts here. */
function BackgroundPicker({index, onDone}: {index: number; onDone(): void}) {
  const t = useT(messages);
  const assets = useStoryAssetNames("bg");
  const report = useReport();
  const blocks = doc?.model.blocks ?? [];
  const found = backgroundRow(blocks, index);
  const foundLine = found ? (doc?.starts[found.row] ?? 0) + 1 : 0;
  const [mode, setMode] = useState<"replace" | "here">(found && !found.macro ? "replace" : "here");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const typed = query.trim();
    const list = typed ? assets.map((asset) => ({asset, score: Math.max(fuzzyScore(typed, asset.name), fuzzyScore(typed, asset.rel) - 5)}))
      .filter((entry) => entry.score >= 0).sort((a, b) => b.score - a.score).map((entry) => entry.asset) : assets;
    return list.slice(0, 120);
  }, [assets, query]);
  const pick = (name: string) => {
    const current = doc?.model;
    onDone();
    if (current) report(setBackground(current, index, name, mode), (line) => t("done.background", {name, line}));
  };
  return (
    <div className="space-y-2">
      {found && (
        <Segmented
          value={mode}
          onChange={(value) => setMode(value === "here" ? "here" : "replace")}
          className="w-full"
          options={[{value: "replace", label: t("pick.replace", {line: foundLine})}, {value: "here", label: t("pick.here")}]}
        />
      )}
      <label className="flex h-7 items-center gap-1.5 rounded-md bg-white/[0.05] px-2">
        <Search className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("tool.background")}
          onKeyDown={(event) => {
            if (event.key === "Enter" && shown[0] && !isImeKey(event)) pick(shown[0].name);
          }}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </label>
      <div className="grid max-h-72 grid-cols-3 gap-1.5 overflow-y-auto p-px">
        {shown.map((asset) => (
          <button key={asset.path} type="button" title={asset.rel} onClick={() => pick(asset.name)}
            className="overflow-hidden rounded-md border border-edge-strong text-left hover:border-edge-hover focus-visible:border-blue focus-visible:outline-none">
            <AssetThumb category="bg" name={asset.name} className="aspect-video h-auto w-full rounded-none ring-0" />
            <span className="block truncate px-1.5 py-1 font-mono text-xs text-muted-foreground">{asset.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function BackgroundPopover({index, anchor}: {index: number; anchor: {left: string; top: string}}) {
  const t = useT(messages);
  return (
    <Popover open onOpenChange={(open) => !open && useStageTools.setState({picker: null})}>
      <PopoverAnchor asChild><span className="pointer-events-none absolute size-px" style={anchor} /></PopoverAnchor>
      <PopoverContent side="left" align="center" className="glass-strong w-[22rem] border-white/10 p-2.5">
        <p className="mb-2 text-sm font-semibold text-foreground">{t("tool.background")}</p>
        <BackgroundPicker index={index} onDone={() => useStageTools.setState({picker: null})} />
      </PopoverContent>
    </Popover>
  );
}

// The camera -------------------------------------------------------------------------------------

/** Framing: drag pans, the wheel zooms about the pointer, keys too; each pause writes the shot (one undo step per line). */
function CameraFrame({state, index, scale, width, height}: {state: StageState; index: number; scale: number; width: number; height: number}) {
  const t = useT(messages);
  const draft = useStageTools((tools) => tools.camera);
  const camera = draft ?? state.camera;
  const report = useReport();
  const surface = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(0);
  const pan = useRef<{x: number; y: number; camera: {x: number; y: number; zoom: number}} | null>(null);
  const line = (doc?.starts[index] ?? 0) + 1;

  useEffect(() => {
    surface.current?.focus();
    return () => window.clearTimeout(timer.current);
  }, []);

  const commit = (next: {x: number; y: number; zoom: number}) => {
    const current = doc?.model;
    useStageTools.setState({camera: null});
    if (current) report(frameCamera(current, index, next), (written) => t("done.camera", {line: written}), {group: `stage-camera:${line}`});
  };
  const later = (next: {x: number; y: number; zoom: number}) => {
    useStageTools.setState({camera: next});
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit(next), 450);
  };
  /** The zoom about a point of the stage (stage pixels), as the engine zooms about the centre and then offsets. */
  const zoomAt = (from: typeof camera, zoom: number, point: {x: number; y: number}) => {
    const clamped = Math.max(1, Math.min(3, zoom));
    const centre = {x: width / 2, y: height / 2};
    const source = {x: (point.x - centre.x - from.x) / from.zoom + centre.x, y: (point.y - centre.y - from.y) / from.zoom + centre.y};
    return {x: point.x - clamped * (source.x - centre.x) - centre.x, y: point.y - clamped * (source.y - centre.y) - centre.y, zoom: clamped};
  };
  const stagePoint = (event: {clientX: number; clientY: number}) => {
    const rect = surface.current!.getBoundingClientRect();
    return {x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale};
  };
  const exit = () => useStageTools.setState({frame: false});

  return (
    <div
      ref={surface}
      tabIndex={0}
      role="application"
      aria-label={t("tool.camera")}
      aria-description={t("tool.cameraHint")}
      className="pointer-events-auto absolute inset-0 cursor-move rounded-[2px] outline-2 outline-blue outline-offset-[-2px] focus-visible:outline-blue"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pan.current = {x: event.clientX, y: event.clientY, camera};
      }}
      onPointerMove={(event) => {
        const start = pan.current;
        if (!start) return;
        useStageTools.setState({camera: {...start.camera, x: start.camera.x + (event.clientX - start.x) / scale, y: start.camera.y + (event.clientY - start.y) / scale}});
      }}
      onPointerUp={(event) => {
        const start = pan.current;
        pan.current = null;
        if (!start) return;
        const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) > clickSlop;
        if (moved) later({...start.camera, x: start.camera.x + (event.clientX - start.x) / scale, y: start.camera.y + (event.clientY - start.y) / scale});
      }}
      onWheel={(event) => later(zoomAt(camera, camera.zoom * (event.deltaY < 0 ? 1.06 : 1 / 1.06), stagePoint(event)))}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 100 : 20;
        const moves: Record<string, [number, number]> = {ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step]};
        if (moves[event.key]) {
          event.preventDefault();
          later({...camera, x: camera.x + moves[event.key]![0], y: camera.y + moves[event.key]![1]});
        } else if (event.key === "+" || event.key === "=" || event.key === "-") {
          event.preventDefault();
          later(zoomAt(camera, camera.zoom + (event.key === "-" ? -0.05 : 0.05), {x: width / 2, y: height / 2}));
        } else if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          if (draft) commit(draft);
          exit();
        }
      }}
    >
      <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-black/75 px-2 py-0.5 font-mono text-sm text-white tabular-nums">
        ×{camera.zoom.toFixed(2)}
      </span>
    </div>
  );
}

/** The stage's tools above it: add a character, background, camera, 回到自動, and what the gestures are. */
export function StageTools({state, index}: {state: StageState; index: number}) {
  const t = useT(messages);
  const characters = useProject((store) => store.characters);
  const frame = useStageTools((tools) => tools.frame);
  const picker = useStageTools((tools) => tools.picker);
  const report = useReport();
  const same = useSameCharacter();
  const blocks = doc?.model.blocks ?? [];
  const framed = cameraRow(blocks, index) >= 0;
  const showHere = (alias: string) => {
    const current = doc?.model;
    useStageTools.setState({picker: null});
    if (!current) return;
    const onStage = state.characters.some((character) => same(character.alias, alias));
    if (onStage) return;
    report(showCharacter(current, index, alias, undefined, false, same), (line) => t("done.shown", {name: findCharacter(characters, alias)?.displayName ?? alias, line}));
  };
  // A new line resets what was being framed.
  useEffect(() => {
    useStageTools.setState({camera: null, picker: null});
  }, [index]);
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <Popover open={picker?.kind === "cast"} onOpenChange={(open) => useStageTools.setState({picker: open ? {kind: "cast"} : null})}>
        <PopoverTrigger asChild>
          <IconButton icon={UserRoundPlus} label={t("tool.cast")} active={picker?.kind === "cast"} />
        </PopoverTrigger>
        <PopoverContent align="end" className="glass-strong w-72 border-white/10 p-2">
          <p className="mb-1 text-sm font-semibold text-foreground">{t("tool.cast")}</p>
          <p className="mb-2 text-sm text-muted-foreground">{t("tool.castHint")}</p>
          {characters.length === 0 ? <p className="py-3 text-center text-sm text-muted-foreground">{t("tool.castEmpty")}</p> : (
            <div className="grid grid-cols-4 gap-1.5">
              {characters.map((character) => {
                const onStage = state.characters.some((item) => same(item.alias, character.alias));
                return (
                  <button
                    key={character.alias}
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      castDragging = character.alias;
                      event.dataTransfer.setData(castType, character.alias);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => (castDragging = null)}
                    onClick={() => showHere(character.alias)}
                    title={character.displayName}
                    className={cn("flex cursor-grab flex-col items-center gap-1 rounded-md border p-1.5 text-sm outline-none focus-visible:border-blue",
                      onStage ? "border-blue/40 bg-blue/10" : "border-edge-strong hover:border-edge-hover")}
                  >
                    <Avatar character={character} size={36} />
                    <span className="w-full truncate text-center text-foreground/90">{character.displayName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>
      <IconButton icon={ImageIcon} label={t("tool.background")} active={picker?.kind === "background"} onClick={() => useStageTools.setState({picker: picker?.kind === "background" ? null : {kind: "background"}})} />
      <IconButton icon={Camera} label={`${t("tool.camera")} · ${t("tool.cameraHint")}`} active={frame} onClick={() => useStageTools.setState({frame: !frame, picker: null})} />
      <IconButton
        icon={RotateCcw}
        label={t("tool.cameraAuto")}
        disabled={!framed}
        onClick={() => {
          const current = doc?.model;
          useStageTools.setState({camera: null});
          if (current) report(resetCamera(current, index), () => t("done.cameraAuto"));
        }}
      />
      <InfoTip label={t("tool.cast")}>{t("tool.help")}</InfoTip>
    </span>
  );
}
