import * as React from "react";
import {Frame, Grid2x2, Image as ImageIcon, Scan, Square} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {useImageSize} from "@/lib/motion/client";
import {apply, invert, sampleMotion, type Affine, type LayerPose} from "@/lib/motion/sample";
import type {MotionDoc} from "@/lib/motion/model";
import {useElementSize} from "@/components/stage/StageView";
import {IconButton, ToolbarDivider} from "@/components/studio/primitives";
import {ImagePicker, useMotionT, useProjectImages} from "../shared";
import {setValue} from "./ops";
import {useClip} from "./store";

// The clip drawn at its logical canvas size, as the Runtime's MotionRenderer
// draws it: z order, parent transforms with anchors, opacity, inherited RGB
// tint (an SVG colour matrix), additive/multiply blending (CSS blend modes)
// and alpha masks (SVG masks in alpha mode). Layers can be dragged to move.

type Backdrop = "checker" | "black" | "image";

const matrix = (m: Affine) => `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx} ${m.ty})`;

function LayerImage({pose, root}: {pose: LayerPose; root: string}) {
  const layer = pose.layer;
  const path = layer.image ? join(root, layer.image) : undefined;
  const width = layer.width ?? 0;
  const height = layer.height ?? 0;
  const frame = layer.frames && pose.state.frame < layer.frames.length ? layer.frames[pose.state.frame] : undefined;
  const natural = useImageSize(frame ? path : undefined);
  if (!path || width <= 0 || height <= 0) return null;
  const href = fileUrl(path);
  if (frame) {
    if (!natural) return null;
    return (
      <svg x={0} y={0} width={width} height={height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`} preserveAspectRatio="none" overflow="hidden">
        <image href={href} x={0} y={0} width={natural.width} height={natural.height} preserveAspectRatio="none" />
      </svg>
    );
  }
  return <image href={href} x={0} y={0} width={width} height={height} preserveAspectRatio="none" />;
}

function tintFilter(pose: LayerPose): boolean {
  return Math.abs(pose.tint.r - 1) > 1e-4 || Math.abs(pose.tint.g - 1) > 1e-4 || Math.abs(pose.tint.b - 1) > 1e-4;
}

function renderable(pose: LayerPose | undefined): pose is LayerPose {
  return !!pose && pose.visible && pose.opacity > 0 && [pose.transform.a, pose.transform.b, pose.transform.c, pose.transform.d, pose.transform.tx, pose.transform.ty].every(Number.isFinite);
}

function Layers({doc, time, root, uid, onLayerDown, faint}: {
  doc: MotionDoc;
  time: number;
  root: string;
  uid: string;
  onLayerDown?: (event: React.PointerEvent, id: string) => void;
  faint?: boolean;
}) {
  const pose = React.useMemo(() => sampleMotion(doc, time), [doc, time]);
  const maskSources = new Set(doc.layers.map((layer) => layer.mask).filter((id): id is string => !!id));
  const defs: React.ReactNode[] = [];
  const drawn: React.ReactNode[] = [];
  for (const index of pose.drawOrder) {
    const layerPose = pose.layers[index];
    if (!renderable(layerPose)) continue;
    const layer = layerPose.layer;
    if (layer.kind === "group" || maskSources.has(layer.id)) continue;
    const key = `${uid}-${faint ? "f" : "m"}-${index}`;
    let mask: string | undefined;
    if (layer.mask) {
      const source = pose.byId.get(layer.mask);
      if (!renderable(source)) continue;
      mask = `${key}-mask`;
      defs.push(
        <mask key={mask} id={mask} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x={-1e6} y={-1e6} width={2e6} height={2e6} style={{maskType: "alpha"}}>
          <g transform={matrix(source.transform)} opacity={source.opacity}>
            <LayerImage pose={source} root={root} />
          </g>
        </mask>,
      );
    }
    const tinted = tintFilter(layerPose);
    if (tinted) {
      defs.push(
        <filter key={`${key}-tint`} id={`${key}-tint`} colorInterpolationFilters="sRGB" x="0" y="0" width="1" height="1">
          <feColorMatrix type="matrix" values={`${layerPose.tint.r} 0 0 0 0 0 ${layerPose.tint.g} 0 0 0 0 0 ${layerPose.tint.b} 0 0 0 0 0 1 0`} />
        </filter>,
      );
    }
    const blend = layer.blendMode === "additive" ? "plus-lighter" : layer.blendMode === "multiply" ? "multiply" : undefined;
    drawn.push(
      <g key={key} mask={mask ? `url(#${mask})` : undefined} style={blend ? {mixBlendMode: blend} : undefined}>
        <g
          transform={matrix(layerPose.transform)}
          opacity={layerPose.opacity}
          filter={tinted ? `url(#${key}-tint)` : undefined}
          onPointerDown={onLayerDown ? (event) => onLayerDown(event, layer.id) : undefined}
          className={onLayerDown ? "cursor-move" : undefined}
        >
          <LayerImage pose={layerPose} root={root} />
        </g>
      </g>,
    );
  }
  return (
    <g style={{isolation: "isolate"}} opacity={faint ? 0.22 : 1}>
      <defs>{defs}</defs>
      {drawn}
    </g>
  );
}

function SelectionOverlay({doc, time, layerId, scale}: {doc: MotionDoc; time: number; layerId: string; scale: number}) {
  const pose = React.useMemo(() => sampleMotion(doc, time).byId.get(layerId), [doc, time, layerId]);
  if (!pose) return null;
  const layer = pose.layer;
  const width = layer.width ?? 0;
  const height = layer.height ?? 0;
  const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => apply(pose.transform, x!, y!));
  const [ax, ay] = apply(pose.transform, (layer.anchorX ?? 0) * width, (layer.anchorY ?? 0) * height);
  const r = 7 / scale;
  return (
    <g pointerEvents="none">
      {width > 0 && height > 0 && (
        <polygon
          points={corners.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke="var(--iris)"
          strokeWidth={1.25}
          vectorEffect="non-scaling-stroke"
          strokeDasharray={pose.visible ? undefined : "4 3"}
        />
      )}
      {corners.map(([x, y], index) => width > 0 && <rect key={index} x={x - r / 2} y={y - r / 2} width={r} height={r} fill="var(--background)" stroke="var(--iris)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
      <circle cx={ax} cy={ay} r={r * 0.8} fill="none" stroke="var(--iris)" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
      <line x1={ax - r * 1.6} x2={ax + r * 1.6} y1={ay} y2={ay} stroke="var(--iris)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={ax} x2={ax} y1={ay - r * 1.6} y2={ay + r * 1.6} stroke="var(--iris)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export function MotionCanvas() {
  const t = useMotionT();
  const doc = useClip((state) => state.doc);
  const time = useClip((state) => state.time);
  const selected = useClip((state) => state.selectedLayer);
  const root = useProject((state) => state.root) ?? "";
  const images = useProjectImages();
  const [backdrop, setBackdrop] = React.useState<Backdrop>("checker");
  const [backdropImage, setBackdropImage] = React.useState<string | undefined>();
  const [overflow, setOverflow] = React.useState(true);
  const [ref, size] = useElementSize<HTMLDivElement>();
  const svgRef = React.useRef<SVGSVGElement>(null);
  const uid = React.useId().replace(/:/gu, "");
  if (!doc) return null;

  const {width, height} = doc.canvas;
  const margin = overflow ? Math.max(width, height) * 0.12 : 0;
  const viewWidth = width + margin * 2;
  const viewHeight = height + margin * 2;
  const scale = size.width > 0 ? Math.min((size.width - 24) / viewWidth, (size.height - 24) / viewHeight) : 0;

  const toCanvas = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return [0, 0];
    const point = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [point.x, point.y];
  };

  const onLayerDown = (event: React.PointerEvent, id: string) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const store = useClip.getState();
    store.selectLayer(id);
    store.setPlaying(false);
    const snapshot = store.doc;
    if (!snapshot) return;
    const pose = sampleMotion(snapshot, store.time).byId.get(id);
    if (!pose) return;
    const inverse = invert({...pose.parentTransform, tx: 0, ty: 0});
    if (!inverse) return;
    const [startX, startY] = toCanvas(event.clientX, event.clientY);
    const group = `canvas-drag-${Date.now()}`;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const [x, y] = toCanvas(moveEvent.clientX, moveEvent.clientY);
      let dx = x - startX;
      let dy = y - startY;
      if (!moved && Math.hypot(dx, dy) * scale < 3) return;
      moved = true;
      if (moveEvent.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const [lx, ly] = apply(inverse, dx, dy);
      const round = (value: number) => Math.round(value * 10) / 10;
      let next = snapshot;
      if (lx !== 0) next = setValue(next, id, "x", round(pose.state.x + lx), store.time);
      if (ly !== 0) next = setValue(next, id, "y", round(pose.state.y + ly), store.time);
      useClip.getState().commit(next, group);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const backdropPath = backdrop === "image" && backdropImage ? join(root, backdropImage) : undefined;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="absolute top-2 left-2 z-10 flex items-center gap-0.5 rounded-md bg-black/50 p-0.5 backdrop-blur-md">
        <IconButton icon={Grid2x2} label={t("canvas.backdrop.checker")} active={backdrop === "checker"} onClick={() => setBackdrop("checker")} />
        <IconButton icon={Square} label={t("canvas.backdrop.black")} active={backdrop === "black"} onClick={() => setBackdrop("black")} />
        <IconButton icon={ImageIcon} label={t("canvas.backdrop.image")} active={backdrop === "image"} onClick={() => setBackdrop("image")} />
        {backdrop === "image" && (
          <div className="w-44">
            <ImagePicker value={backdropImage} options={images} onCommit={setBackdropImage} className="h-7" placeholder={t("canvas.backdrop.choose")} />
          </div>
        )}
        <ToolbarDivider />
        <IconButton icon={overflow ? Scan : Frame} label={overflow ? t("canvas.overflow.hide") : t("canvas.overflow.show")} active={overflow} onClick={() => setOverflow((value) => !value)} />
      </div>
      <div className="absolute top-3 right-3 z-10 font-mono text-2xs tabular-nums text-faint-foreground">
        {width} × {height} · {Math.round(scale * 100)}%
      </div>
      <div ref={ref} className="well relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md">
        {scale > 0 && (
          <svg
            ref={svgRef}
            viewBox={`${-margin} ${-margin} ${viewWidth} ${viewHeight}`}
            width={viewWidth * scale}
            height={viewHeight * scale}
            className="select-none"
            style={{isolation: "isolate"}}
          >
            <defs>
              <clipPath id={`${uid}-canvas`}>
                <rect x={0} y={0} width={width} height={height} />
              </clipPath>
              <pattern id={`${uid}-checker`} width={32 / scale} height={32 / scale} patternUnits="userSpaceOnUse">
                <rect width={32 / scale} height={32 / scale} fill="oklch(0.2 0.004 285)" />
                <rect width={16 / scale} height={16 / scale} fill="oklch(0.24 0.004 285)" />
                <rect x={16 / scale} y={16 / scale} width={16 / scale} height={16 / scale} fill="oklch(0.24 0.004 285)" />
              </pattern>
            </defs>
            {overflow && <Layers doc={doc} time={time} root={root} uid={uid} faint />}
            <g clipPath={`url(#${uid}-canvas)`} style={{isolation: "isolate"}}>
              <rect x={0} y={0} width={width} height={height} fill={backdrop === "checker" ? `url(#${uid}-checker)` : "black"} />
              {backdropPath && <image href={fileUrl(backdropPath)} x={0} y={0} width={width} height={height} preserveAspectRatio="xMidYMid slice" />}
              <Layers doc={doc} time={time} root={root} uid={uid} onLayerDown={onLayerDown} />
            </g>
            <rect x={0} y={0} width={width} height={height} fill="none" stroke="oklch(1 0 0 / 0.18)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            {selected && <SelectionOverlay doc={doc} time={time} layerId={selected} scale={scale} />}
          </svg>
        )}
        {doc.layers.length === 0 && (
          <p className={cn("absolute bottom-4 left-1/2 -translate-x-1/2 rounded-md bg-black/60 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur-md")}>
            {t("canvas.emptyHint")}
          </p>
        )}
      </div>
    </div>
  );
}
