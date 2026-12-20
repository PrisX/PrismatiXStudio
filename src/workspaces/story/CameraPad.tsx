import {useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent} from "react";
import {Crosshair} from "lucide-react";
import {isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {storyEditing} from "@/lib/i18n/messages/story-editing";
import {useProject} from "@/lib/project/store";
import {readParam} from "@/lib/story/edit";
import type {CommandBlock} from "@/lib/story/model";
import {simulateStage} from "@/lib/story/stage";
import {cameraFrame, shotCentredOn} from "@/lib/story/camera-frame";
import {StageView} from "@/components/stage/StageView";
import {InfoTip} from "@/components/studio/info-tip";
import {doc, setParams} from "./controller";
import {useStageTools} from "./stage-drag";

// 拖曳取景: the [camera] line's X and Y set by dragging a frame over the
// stage as it stands at this line (no camera applied), beside the number
// fields. The frame is what the camera shows (lib/story/camera-frame.ts
// cameraFrame); the stage preview above follows it while it moves, and
// letting go writes X and Y as one undo step. Arrow keys nudge it.

const identity = {x: 0, y: 0, zoom: 1};

export function CameraPad({block, index}: {block: CommandBlock; index: number}) {
  const te = useT(storyEditing);
  const manifest = useProject((store) => store.manifest);
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const blocks = doc?.model.blocks;
  // The stage at this line, as the camera's shot is written over it.
  const state = useMemo(() => (blocks ? simulateStage(blocks, index, {width, height}) : null), [blocks, index, width, height]);
  const plain = useMemo(() => (state ? {...state, camera: identity} : null), [state]);
  const pad = useRef<HTMLDivElement>(null);
  const drag = useRef<{dx: number; dy: number} | null>(null);
  const [live, setLive] = useState<{x: number; y: number} | null>(null);

  // A value the Story computes (`x=offset * 2`) is not a place on the stage: the fields edit it.
  const written = (name: string) => readParam(block, name);
  const computed = ["x", "y", "zoom"].some((name) => {
    const value = written(name);
    return value !== undefined && !Number.isFinite(Number(value));
  });
  if (!state || !plain || computed) return null;
  const zoom = state.camera.zoom > 0 ? state.camera.zoom : 1;
  const shot = {x: live?.x ?? state.camera.x, y: live?.y ?? state.camera.y, zoom};
  const frame = cameraFrame(shot, width, height);

  /** The pointer as a point of the stage (stage pixels). */
  const stagePoint = (event: {clientX: number; clientY: number}) => {
    const rect = pad.current!.getBoundingClientRect();
    return {x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * height};
  };
  const show = (next: {x: number; y: number}) => {
    setLive(next);
    // The stage preview above draws the shot while it is being framed.
    useStageTools.setState({camera: {...next, zoom}});
  };
  const write = (next: {x: number; y: number}) => {
    setLive(null);
    useStageTools.setState({camera: null});
    if (next.x === state.camera.x && next.y === state.camera.y && written("x") !== undefined && written("y") !== undefined) return;
    setParams(index, {x: String(next.x), y: String(next.y)}, `camera-pad:${index}`);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({preventScroll: true});
    const point = stagePoint(event);
    const centre = {x: frame.left + frame.width / 2, y: frame.top + frame.height / 2};
    const inside = point.x >= frame.left && point.x <= frame.left + frame.width && point.y >= frame.top && point.y <= frame.top + frame.height;
    // Grabbed inside the frame: it moves with the pointer; pressed outside it: the frame jumps there first.
    drag.current = inside ? {dx: point.x - centre.x, dy: point.y - centre.y} : {dx: 0, dy: 0};
    if (!inside) show(shotCentredOn(point, zoom, width, height));
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const grab = drag.current;
    if (!grab) return;
    const point = stagePoint(event);
    show(shotCentredOn({x: point.x - grab.dx, y: point.y - grab.dy}, zoom, width, height));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const grab = drag.current;
    drag.current = null;
    if (!grab) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    const point = stagePoint(event);
    write(shotCentredOn({x: point.x - grab.dx, y: point.y - grab.dy}, zoom, width, height));
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isImeKey(event)) return;
    const step = (event.shiftKey ? 100 : 10) * zoom;
    // The frame moves the way the arrow points; the camera's X and Y the other way.
    const moves: Record<string, [number, number]> = {ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step]};
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    write({x: Math.round(shot.x + move[0]), y: Math.round(shot.y + move[1])});
  };

  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Crosshair className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-sm text-foreground">{te("camera.pad")}</span>
        <InfoTip label={te("camera.pad")}>{te("camera.padTip")}</InfoTip>
        <span className="ml-auto font-mono text-xs text-faint-foreground tabular-nums">{shot.x}, {shot.y}</span>
        <button
          type="button"
          onClick={() => write({x: 0, y: 0})}
          disabled={shot.x === 0 && shot.y === 0}
          className="h-6 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
        >
          {te("camera.reset")}
        </button>
      </div>
      <div
        ref={pad}
        role="slider"
        tabIndex={0}
        aria-label={te("camera.padLabel", {x: shot.x, y: shot.y})}
        aria-valuetext={`${shot.x}, ${shot.y}`}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setLive(null);
          useStageTools.setState({camera: null});
        }}
        onKeyDown={onKeyDown}
        className="well relative w-full cursor-move touch-none overflow-hidden rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-blue/60"
        style={{aspectRatio: `${width} / ${height}`}}
      >
        <StageView state={plain} showWindow={false} className="pointer-events-none size-full opacity-60" />
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-[2px] border-2 border-blue shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
          style={{left: percent(frame.left, width), top: percent(frame.top, height), width: percent(frame.width, width), height: percent(frame.height, height)}}
        />
        <span aria-hidden className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue"
          style={{left: percent(frame.left + frame.width / 2, width), top: percent(frame.top + frame.height / 2, height)}} />
      </div>
    </div>
  );
}
