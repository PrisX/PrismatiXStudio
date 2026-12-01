import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent} from "@dnd-kit/core";
import {SortableContext, arrayMove, useSortable, verticalListSortingStrategy} from "@dnd-kit/sortable";
import {CSS} from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowUp, Check, Eye, EyeOff, GripVertical, Layers, Loader2, Maximize, MessageCircle, Plus, Ruler, ScanEye,
  Shrink, Trash2, TriangleAlert, Wand2,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {fileUrl, fs} from "@/lib/host/bridge";
import {basename, join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterInfo} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, NumberInput, inputClass} from "@/components/studio/fields";
import {EmptyState, IconButton, Panel, PanelHeader, Pill, Section, Segmented} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {isIdentifier, isPortrait, lookupKeys, slugify, uniqueKey} from "@/lib/cast/character";
import {changeCharacter, characterFolder, type CharacterHandle} from "@/lib/cast/edit";
import {imageSize, imageSizes, portraitText} from "@/lib/cast/host";
import {usePageActivity} from "@/lib/use-page-activity";
import {
  definePortrait, fileStem, layerBounds, validatePortrait, type PortraitDocument, type PortraitFrame, type PortraitLayer,
  type PortraitRole,
} from "@/lib/cast/portrait";
import {ImagePicker, ImportButton} from "./pickers";
import {PortraitSvg, useFileVersions, useMeasure, type FrameState} from "./shared";
import {usePortraitFile, usePortraitSdk} from "./portrait-file";
import {useCastUi} from "./state";

// Layered portraits (.pxportrait): a canvas to place layers by dragging,
// the layer list with roles and preview visibility, and blink / mouth frames
// with a live preview of blinking and lip movement.

export function usePortraitList(info: CharacterInfo, doc: CharacterDocument) {
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  return React.useMemo(() => {
    const linked = doc.expressions
      .map((expression, index) => ({expression, index}))
      .filter(({expression}) => isPortrait(expression.assetPath))
      .map(({expression, index}) => ({index, name: expression.name, path: join(root, expression.assetPath!)}));
    const used = new Set(linked.map((item) => item.path));
    const folders = new Set([characterFolder(doc, doc.aliases[0] ?? info.alias), ...linked.map((item) => item.path.slice(root.length + 1).split("/").slice(0, -1).join("/"))]);
    const loose = files
      .filter((file) => file.kind === "file" && file.path.endsWith(".pxportrait") && !used.has(file.path))
      .filter((file) => [...folders].some((folder) => file.path.startsWith(`${join(root, folder)}/`)))
      .map((file) => file.path);
    return {linked, loose};
  }, [doc, files, root, info.alias]);
}

// Canvas ------------------------------------------------------------------------

export function LayersView({info, handle, portraits}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  portraits: Record<string, PortraitDocument | null>;
}) {
  const t = useT(cast);
  const ui = useCastUi();
  const {linked, loose} = usePortraitList(info, handle.doc);
  const [creating, setCreating] = React.useState(false);
  const current = ui.portrait ?? linked[0]?.path ?? null;
  React.useEffect(() => {
    if (!ui.portrait && linked[0]) ui.set({portrait: linked[0].path, layer: null, hiddenLayers: []});
  }, [ui, linked]);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-56 shrink-0 flex-col border-r border-white/[0.06]">
        <div className="hairline-b flex h-10 shrink-0 items-center gap-1 px-3">
          <span className="text-xs font-semibold text-foreground">{t("layers.portraits")}</span>
          <IconButton icon={Plus} label={t("layers.newPortrait")} className="ml-auto" onClick={() => setCreating(true)} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {linked.map((item) => (
            <PortraitRow key={item.path} path={item.path} label={item.name} active={item.path === current} doc={portraits[item.path] ?? null} />
          ))}
          {linked.length === 0 && <p className="px-2 py-3 text-2xs leading-relaxed text-faint-foreground">{t("layers.noneLinked")}</p>}
          {loose.length > 0 && (
            <>
              <p className="px-2 pt-3 pb-1 text-2xs text-faint-foreground">{t("layers.loose")}</p>
              {loose.map((path) => (
                <PortraitRow
                  key={path}
                  path={path}
                  label={fileStem(path)}
                  active={path === current}
                  doc={portraits[path] ?? null}
                  action={
                    <IconButton icon={Plus} label={t("layers.link")} onClick={(event) => {
                      event.stopPropagation();
                      const rel = path.slice((useProject.getState().root ?? "").length + 1);
                      handle.update((doc) => {
                        const name = uniqueKey(fileStem(path), lookupKeys(doc));
                        return {...doc, expressions: [...doc.expressions, {name, aliases: [], assetPath: rel}]};
                      });
                    }} />
                  }
                />
              ))}
            </>
          )}
        </div>
      </div>
      {current ? <PortraitCanvas key={current} path={current} /> : (
        <EmptyState icon={Layers} title={t("layers.emptyTitle")} description={t("layers.emptyBody")}>
          <Button size="sm" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} />{t("layers.newPortrait")}</Button>
        </EmptyState>
      )}
      <NewPortraitDialog open={creating} onOpenChange={setCreating} info={info} doc={handle.doc} />
    </div>
  );
}

function PortraitRow({path, label, active, doc, action}: {path: string; label: string; active: boolean; doc: PortraitDocument | null; action?: React.ReactNode}) {
  const versions = useFileVersions();
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => useCastUi.getState().set({portrait: path, layer: null, hiddenLayers: []})}
      onKeyDown={(event) => event.key === "Enter" && useCastUi.getState().set({portrait: path, layer: null, hiddenLayers: []})}
      className={cn("group flex items-center gap-2 rounded-md px-1.5 py-1 text-left", active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
    >
      <span className="checker h-10 w-8 shrink-0 overflow-hidden rounded-[4px]">
        {doc && <PortraitSvg doc={doc} className="size-full" version={versions} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs">{label}</span>
        <span className="block truncate font-mono text-2xs text-faint-foreground">{basename(path)}</span>
      </span>
      {action}
    </div>
  );
}

function usePreviewFrames(doc: PortraitDocument | null, autoBlink: boolean, talking: boolean) {
  const [frames, setFrames] = React.useState<Record<number, FrameState>>({});
  const docRef = React.useRef(doc);
  docRef.current = doc;
  const blinkTimers = React.useRef<ReturnType<typeof setTimeout>[]>([]);

  const blink = React.useCallback(() => {
    const layers = docRef.current?.layers ?? [];
    for (const timer of blinkTimers.current) clearTimeout(timer);
    blinkTimers.current = [];
    layers.forEach((layer, index) => {
      const count = layer.blink?.length ?? 0;
      if (count === 0) return;
      const sequence = [...Array.from({length: count}, (_, at) => at), ...Array.from({length: count - 1}, (_, at) => count - 2 - at), undefined];
      sequence.forEach((frame, step) => {
        blinkTimers.current.push(setTimeout(() => setFrames((current) => ({...current, [index]: {...current[index], blink: frame}})), step * 50));
      });
    });
  }, []);

  // Blinking and lip-sync are for someone watching: they wait while the window is hidden.
  const visible = usePageActivity((state) => state.visible);
  React.useEffect(() => {
    if (!autoBlink || !visible) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        blink();
        schedule();
      }, 2500 + Math.random() * 3500);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [autoBlink, blink, visible]);

  React.useEffect(() => {
    if (!talking) {
      setFrames((current) => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, {...value, mouth: undefined}])));
      return;
    }
    if (!visible) return;
    let level = 0;
    const interval = setInterval(() => {
      const target = Math.random() < 0.28 ? 0 : Math.random();
      level = level * 0.45 + target * 0.55;
      const layers = docRef.current?.layers ?? [];
      setFrames((current) => {
        const next = {...current};
        layers.forEach((layer, index) => {
          const count = layer.mouth?.length ?? 0;
          if (count === 0) return;
          const frame = Math.round(level * count) - 1;
          next[index] = {...next[index], mouth: frame >= 0 ? Math.min(count - 1, frame) : undefined};
        });
        return next;
      });
    }, 90);
    return () => clearInterval(interval);
  }, [talking, visible]);

  React.useEffect(() => () => {
    for (const timer of blinkTimers.current) clearTimeout(timer);
  }, []);
  return {frames, blink};
}

function PortraitCanvas({path}: {path: string}) {
  const t = useT(cast);
  const ui = useCastUi();
  const {doc, error, loading, update} = usePortraitFile(path);
  const versions = useFileVersions();
  const sdk = usePortraitSdk((state) => state.byPath[path]);
  const [zoom, setZoom] = React.useState<"fit" | "1">("fit");
  const [autoBlink, setAutoBlink] = React.useState(false);
  const [talking, setTalking] = React.useState(false);
  const [drag, setDrag] = React.useState<{index: number; x: number; y: number} | null>(null);
  const dragRef = React.useRef(drag);
  dragRef.current = drag;
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [areaRef, area] = useMeasure<HTMLDivElement>();
  const {frames, blink} = usePreviewFrames(doc, autoBlink, talking);

  if (!doc) {
    return (
      <div ref={areaRef} className="flex min-w-0 flex-1 items-center justify-center">
        {loading ? <Loader2 className="size-4 animate-spin text-faint-foreground" strokeWidth={1.75} /> : <EmptyState icon={TriangleAlert} title={t("layers.unreadable")} description={error ?? undefined} />}
      </div>
    );
  }

  const shown: PortraitDocument = drag ? {...doc, layers: doc.layers.map((layer, index) => (index === drag.index ? {...layer, x: drag.x, y: drag.y} : layer))} : doc;
  const width = doc.width > 0 ? doc.width : 1;
  const height = doc.height > 0 ? doc.height : 1;
  const scale = zoom === "fit" ? Math.max(0.01, Math.min((area.width - 32) / width, (area.height - 32) / height)) : 1;
  const selected = ui.layer !== null && doc.layers[ui.layer] ? ui.layer : null;
  const hasBlink = doc.layers.some((layer) => (layer.blink?.length ?? 0) > 0);
  const hasMouth = doc.layers.some((layer) => (layer.mouth?.length ?? 0) > 0);

  const toCanvas = (clientX: number, clientY: number) => {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return {x: point.x, y: point.y};
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const start = toCanvas(event.clientX, event.clientY);
    if (!start) return;
    const inside = (index: number) => {
      const layer = doc.layers[index]!;
      if (ui.hiddenLayers.includes(index)) return false;
      const x = layer.x ?? 0;
      const y = layer.y ?? 0;
      return start.x >= x && start.x <= x + layer.width && start.y >= y && start.y <= y + layer.height;
    };
    let index = selected !== null && inside(selected) ? selected : -1;
    if (index < 0) for (let at = doc.layers.length - 1; at >= 0; at -= 1) if (inside(at)) {
      index = at;
      break;
    }
    if (index < 0) {
      ui.set({layer: null});
      return;
    }
    ui.set({layer: index});
    const layer = doc.layers[index]!;
    const originX = layer.x ?? 0;
    const originY = layer.y ?? 0;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      const point = toCanvas(moveEvent.clientX, moveEvent.clientY);
      if (!point) return;
      let dx = point.x - start.x;
      let dy = point.y - start.y;
      if (moveEvent.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      setDrag({index, x: Math.round(originX + dx), y: Math.round(originY + dy)});
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      const last = dragRef.current;
      setDrag(null);
      if (last && (last.x !== originX || last.y !== originY))
        update((current) => ({...current, layers: current.layers.map((item, at) => (at === last.index ? {...item, x: last.x, y: last.y} : item))}));
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (selected === null) return;
    const step = event.shiftKey ? 10 : 1;
    const delta = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
    if (!delta) return;
    event.preventDefault();
    update((current) => ({...current, layers: current.layers.map((item, at) => (at === selected ? {...item, x: (item.x ?? 0) + delta[0]!, y: (item.y ?? 0) + delta[1]!} : item))}), {coalesce: `nudge:${path}:${selected}`});
  };

  const selectedLayer = selected !== null ? shown.layers[selected] : undefined;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="hairline-b flex h-10 shrink-0 items-center gap-1.5 px-3">
        <span className="truncate font-mono text-2xs text-muted-foreground" title={path}>{basename(path)}</span>
        <span className="font-mono text-2xs text-faint-foreground tabular-nums">{width}×{height}</span>
        <div className="ml-auto flex items-center gap-1">
          {hasBlink && <IconButton icon={ScanEye} label={t("layers.blinkOnce")} onClick={blink} />}
          {hasBlink && <IconButton icon={Eye} label={t("layers.autoBlink")} active={autoBlink} onClick={() => setAutoBlink((value) => !value)} />}
          {hasMouth && <IconButton icon={MessageCircle} label={t("layers.talk")} active={talking} onClick={() => setTalking((value) => !value)} />}
          <Segmented<"fit" | "1"> size="xs" value={zoom} onChange={setZoom} options={[{value: "fit", label: t("layers.fit"), icon: Shrink}, {value: "1", label: "100%", icon: Maximize}]} />
          <SdkPill state={sdk} />
        </div>
      </div>
      <div
        ref={areaRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="relative min-h-0 flex-1 overflow-auto outline-none"
      >
        <div className="flex min-h-full min-w-full items-center justify-center p-4" style={{width: zoom === "1" ? width + 32 : undefined, height: zoom === "1" ? height + 32 : undefined}}>
          <div className="checker relative shrink-0 shadow-[0_0_0_1px_oklch(1_0_0/0.08)]" style={{width: width * scale, height: height * scale}}>
            <PortraitSvg
              doc={shown}
              svgRef={svgRef}
              hidden={ui.hiddenLayers}
              frames={frames}
              align="center"
              className="absolute inset-0 size-full touch-none"
              onPointerDown={onPointerDown}
              version={versions}
            >
              {selectedLayer && (
                <rect
                  x={selectedLayer.x ?? 0}
                  y={selectedLayer.y ?? 0}
                  width={Math.max(0, selectedLayer.width)}
                  height={Math.max(0, selectedLayer.height)}
                  fill="none"
                  stroke="var(--blue)"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}
            </PortraitSvg>
          </div>
        </div>
        {drag && (
          <div className="pointer-events-none absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-2xs text-foreground tabular-nums">
            {drag.x}, {drag.y}
          </div>
        )}
      </div>
    </div>
  );
}

function SdkPill({state}: {state: {checking: boolean; sdk: boolean; diagnostics: unknown[]} | undefined}) {
  const t = useT(cast);
  if (!state) return null;
  if (state.checking) return <Pill><Loader2 className="size-2.5 animate-spin" strokeWidth={1.75} />{t("layers.sdkChecking")}</Pill>;
  if (!state.sdk) return <span title={t("layers.localHint")}><Pill>{t("layers.local")}</Pill></span>;
  if (state.diagnostics.length > 0) return <Pill tone="danger">{t("layers.sdkProblems", {count: state.diagnostics.length})}</Pill>;
  return <Pill tone="success"><Check className="size-2.5" strokeWidth={1.75} />{t("layers.sdkValid")}</Pill>;
}

// Inspector ---------------------------------------------------------------------

export function PortraitInspector({info, doc: characterDoc}: {info: CharacterInfo; doc: CharacterDocument}) {
  const t = useT(cast);
  const ui = useCastUi();
  const path = ui.portrait;
  const {doc, update} = usePortraitFile(path);
  const sdk = usePortraitSdk((state) => (path ? state.byPath[path] : undefined));
  const sensors = useSensors(useSensor(PointerSensor, {activationConstraint: {distance: 4}}));
  const folder = `${characterFolder(characterDoc, characterDoc.aliases[0] ?? info.alias)}/layers`;
  const issues = React.useMemo(() => (doc ? validatePortrait(doc) : []), [doc]);
  const root = useProject((state) => state.root) ?? "";

  if (!path || !doc) {
    return (
      <Panel className="w-[260px] xl:w-80 shrink-0">
        <PanelHeader title={t("layers.inspector")} icon={Layers} />
        <EmptyState title={t("layers.pickPortrait")} />
      </Panel>
    );
  }
  const selected = ui.layer !== null && doc.layers[ui.layer] ? ui.layer : null;
  const layer = selected !== null ? doc.layers[selected]! : undefined;
  const hasRoles = doc.layers.some((item) => item.role !== undefined);

  const setLayer = (index: number, changes: Partial<PortraitLayer>, coalesce?: string) => update((current) => ({
    ...current,
    layers: current.layers.map((item, at) => {
      if (at !== index) return item;
      const next: PortraitLayer = {...item};
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) delete (next as unknown as Record<string, unknown>)[key];
        else (next as unknown as Record<string, unknown>)[key] = value;
      }
      return next;
    }),
  }), coalesce ? {coalesce} : undefined);

  const addLayers = async (rels: string[]) => {
    const sizes = await imageSizes(rels.map((rel) => join(root, rel)));
    update((current) => {
      const roles = current.layers.some((item) => item.role !== undefined) || current.layers.length === 0;
      const added = rels.map((rel, at): PortraitLayer => {
        const size = sizes[join(root, rel)];
        const role: PortraitRole | undefined = roles ? (current.layers.length + at === 0 ? "base" : "expression") : undefined;
        return {path: rel, x: 0, y: 0, width: size?.width ?? current.width, height: size?.height ?? current.height, opacity: 255, ...(role ? {role} : {})};
      });
      return {...current, layers: [...current.layers, ...added]};
    });
    ui.set({layer: doc.layers.length + rels.length - 1});
  };

  const onDragEnd = (event: DragEndEvent) => {
    const from = Number(String(event.active.id).slice(1));
    const to = event.over ? Number(String(event.over.id).slice(1)) : from;
    if (from === to) return;
    update((current) => ({...current, layers: arrayMove(current.layers, from, to)}));
    ui.set({layer: to, hiddenLayers: []});
  };

  const displayOrder = doc.layers.map((_, index) => index).reverse();
  return (
    <Panel className="w-[260px] xl:w-80 shrink-0">
      <PanelHeader title={basename(path)} icon={Layers}>
        <OpenExternalButton path={path} />
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title={t("layers.canvas")}>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={doc.width} min={1} max={16384} unit="W" onCommit={(value) => value && update((current) => ({...current, width: value}), {coalesce: "canvas-w"})} />
            <NumberInput value={doc.height} min={1} max={16384} unit="H" onCommit={(value) => value && update((current) => ({...current, height: value}), {coalesce: "canvas-h"})} />
          </div>
          <Button size="xs" variant="ghost" onClick={() => update((current) => ({...current, ...layerBounds(current.layers)}))}>
            <Ruler strokeWidth={1.75} />{t("layers.fitCanvas")}
          </Button>
        </Section>
        <Section
          title={t("layers.layers", {count: doc.layers.length})}
          actions={<ImportButton folder={folder} onImported={(rels) => void addLayers(rels)} label={t("layers.importLayers")} />}
        >
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={displayOrder.map((index) => `l${index}`)} strategy={verticalListSortingStrategy}>
              <div className="-mx-1 space-y-0.5">
                {displayOrder.map((index) => (
                  <LayerRow
                    key={`${index}:${doc.layers[index]!.path}`}
                    index={index}
                    layer={doc.layers[index]!}
                    selected={selected === index}
                    hidden={ui.hiddenLayers.includes(index)}
                    issue={issues.some((issue) => issue.layer === index)}
                    onSelect={() => ui.set({layer: index})}
                    onToggle={() => ui.set({hiddenLayers: ui.hiddenLayers.includes(index) ? ui.hiddenLayers.filter((item) => item !== index) : [...ui.hiddenLayers, index]})}
                    onRole={(role) => setLayer(index, {role})}
                    onDelete={() => {
                      update((current) => ({...current, layers: current.layers.filter((_, at) => at !== index)}));
                      ui.set({layer: null, hiddenLayers: []});
                    }}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          <ImagePicker value={undefined} placeholder={t("layers.addLayer")} emptyLabel={undefined} onCommit={(value) => value && void addLayers([value])} />
        </Section>
        {layer && selected !== null && (
          <Section title={t("layers.layer", {name: fileStem(layer.path)})}>
            <Field label={t("layers.image")}>
              <ImagePicker value={layer.path} onCommit={(value) => value && setLayer(selected, {path: value})} />
            </Field>
            <Field label={t("layers.position")}>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberInput value={layer.x ?? 0} unit="x" onCommit={(value) => setLayer(selected, {x: value ?? 0}, `x:${selected}`)} />
                <NumberInput value={layer.y ?? 0} unit="y" onCommit={(value) => setLayer(selected, {y: value ?? 0}, `y:${selected}`)} />
              </div>
            </Field>
            <Field label={t("layers.size")}>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberInput value={layer.width} min={1} max={16384} unit="w" onCommit={(value) => value && setLayer(selected, {width: value}, `w:${selected}`)} />
                <NumberInput value={layer.height} min={1} max={16384} unit="h" onCommit={(value) => value && setLayer(selected, {height: value}, `h:${selected}`)} />
              </div>
            </Field>
            <div className="flex justify-end">
              <Button size="xs" variant="ghost" onClick={() => void imageSize(join(root, layer.path)).then((size) => size && setLayer(selected, size))}>
                <Ruler strokeWidth={1.75} />{t("layers.imageSize")}
              </Button>
            </div>
            <Field label={t("layers.opacity")}>
              <NumberInput value={layer.opacity ?? 255} min={0} max={255} step={1} onCommit={(value) => setLayer(selected, {opacity: Math.round(value ?? 255)}, `o:${selected}`)} />
            </Field>
            <Field label={t("layers.role")} hint={t("layers.roleHint")}>
              <Segmented<"base" | "expression" | "none">
                size="xs"
                value={layer.role ?? "none"}
                onChange={(value) => setLayer(selected, {role: value === "none" ? undefined : value})}
                options={[{value: "base", label: t("layers.role.base")}, {value: "expression", label: t("layers.role.expression")}, ...(hasRoles ? [] : [{value: "none" as const, label: "—"}])]}
              />
            </Field>
            {layer.role === "expression" ? (
              <>
                <FrameList kind="blink" layer={layer} folder={folder} onCommit={(frames) => setLayer(selected, {blink: frames})} />
                <FrameList kind="mouth" layer={layer} folder={folder} onCommit={(frames) => setLayer(selected, {mouth: frames})} />
              </>
            ) : (
              <p className="text-2xs text-faint-foreground">{t("layers.framesNeedExpression")}</p>
            )}
          </Section>
        )}
        {(issues.length > 0 || (sdk?.diagnostics.length ?? 0) > 0) && (
          <Section title={t("inspector.problems")} actions={<Pill tone="danger">{issues.length + (sdk?.diagnostics.length ?? 0)}</Pill>}>
            <ul className="space-y-1">
              {issues.map((issue, at) => (
                <li key={at}>
                  <button type="button" onClick={() => issue.layer !== undefined && ui.set({layer: issue.layer})} className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-2xs text-muted-foreground hover:bg-white/[0.05] hover:text-foreground">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0 text-danger" strokeWidth={1.75} />{t(issue.key, issue.values)}
                  </button>
                </li>
              ))}
              {sdk?.diagnostics.map((diagnostic, at) => (
                <li key={`sdk-${at}`} className="flex items-start gap-1.5 px-1 py-0.5 text-2xs text-muted-foreground">
                  <TriangleAlert className="mt-0.5 size-3 shrink-0 text-danger" strokeWidth={1.75} />
                  <span><span className="font-mono text-faint-foreground">{diagnostic.code}</span> {diagnostic.message}{diagnostic.details ? ` (${diagnostic.details})` : ""}</span>
                </li>
              ))}
            </ul>
            {issues.some((issue) => issue.key === "portrait.partialRoles") && (
              <Button size="xs" variant="secondary" onClick={() => update((current) => ({...current, layers: current.layers.map((item) => (item.role ? item : {...item, role: "base"}))}))}>
                <Wand2 strokeWidth={1.75} />{t("layers.fixRoles")}
              </Button>
            )}
          </Section>
        )}
      </div>
    </Panel>
  );
}

function LayerRow({index, layer, selected, hidden, issue, onSelect, onToggle, onRole, onDelete}: {
  index: number;
  layer: PortraitLayer;
  selected: boolean;
  hidden: boolean;
  issue: boolean;
  onSelect(): void;
  onToggle(): void;
  onRole(role: PortraitRole): void;
  onDelete(): void;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const versions = useFileVersions();
  const sortable = useSortable({id: `l${index}`});
  const absolute = join(root, layer.path);
  const frames = (layer.blink?.length ?? 0) + (layer.mouth?.length ?? 0);
  return (
    <div
      ref={sortable.setNodeRef}
      style={{transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition}}
      onClick={onSelect}
      className={cn("group flex h-9 items-center gap-1.5 rounded-md pr-1 pl-0.5", selected ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]", sortable.isDragging && "z-10 bg-white/[0.08]")}
    >
      <span {...sortable.attributes} {...sortable.listeners} className="flex h-full w-4 cursor-grab items-center justify-center text-faint-foreground" aria-label={t("layers.drag")}>
        <GripVertical className="size-3" strokeWidth={1.75} />
      </span>
      <button type="button" onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }} className={cn("text-faint-foreground hover:text-foreground", hidden && "text-faint-foreground/60")} aria-label={t("layers.toggle")}>
        {hidden ? <EyeOff className="size-3.5" strokeWidth={1.75} /> : <Eye className="size-3.5" strokeWidth={1.75} />}
      </button>
      <span className="checker size-7 shrink-0 overflow-hidden rounded-[4px]">
        <img src={fileUrl(absolute, versions.get(absolute))} alt="" loading="lazy" className={cn("size-full object-contain", hidden && "opacity-40")} />
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-xs", issue ? "text-danger" : selected ? "text-foreground" : "text-muted-foreground")} title={layer.path}>
        {fileStem(layer.path)}
      </span>
      {frames > 0 && <span className="font-mono text-2xs text-faint-foreground" title={t("layers.frameCount")}>+{frames}</span>}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRole(layer.role === "base" ? "expression" : "base");
        }}
        className={cn(
          "h-5 rounded px-1.5 text-2xs font-medium",
          layer.role === "base" ? "bg-cat-stage/15 text-cat-stage" : layer.role === "expression" ? "bg-cat-effect/15 text-cat-effect" : "bg-white/[0.06] text-faint-foreground",
        )}
        title={t("layers.roleHint")}
      >
        {layer.role === "base" ? t("layers.role.baseShort") : layer.role === "expression" ? t("layers.role.expressionShort") : "—"}
      </button>
      <button type="button" onClick={(event) => {
        event.stopPropagation();
        onDelete();
      }} className="text-faint-foreground opacity-0 group-hover:opacity-100 hover:text-danger" aria-label={t("action.delete")}>
        <Trash2 className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

function FrameList({kind, layer, folder, onCommit}: {kind: "blink" | "mouth"; layer: PortraitLayer; folder: string; onCommit(frames: PortraitFrame[] | undefined): void}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const frames = layer[kind] ?? [];
  const set = (next: PortraitFrame[]) => onCommit(next.length > 0 ? next : undefined);
  const add = async (rels: string[]) => {
    const sizes = await imageSizes(rels.map((rel) => join(root, rel)));
    set([...frames, ...rels.map((rel) => ({path: rel, width: sizes[join(root, rel)]?.width ?? layer.width, height: sizes[join(root, rel)]?.height ?? layer.height}))].slice(0, 16));
  };
  const change = (index: number, changes: Partial<PortraitFrame>) => set(frames.map((frame, at) => {
    if (at !== index) return frame;
    const next = {...frame, ...changes};
    if (changes.x === undefined && "x" in changes) delete next.x;
    if (changes.y === undefined && "y" in changes) delete next.y;
    return next;
  }));
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground">{kind === "blink" ? t("layers.blink") : t("layers.mouth")}</span>
        <span className="text-2xs text-faint-foreground">{kind === "blink" ? t("layers.blinkHint") : t("layers.mouthHint")}</span>
        <span className="ml-auto"><ImportButton folder={folder} onImported={(rels) => void add(rels)} label={t("layers.importFrames")} /></span>
      </div>
      {frames.map((frame, index) => (
        <div key={index} className="well space-y-1 rounded-md p-1.5">
          <div className="flex items-center gap-1">
            <span className="checker size-6 shrink-0 overflow-hidden rounded-[3px]"><img src={fileUrl(join(root, frame.path))} alt="" className="size-full object-contain" /></span>
            <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground" title={frame.path}>{index + 1}. {fileStem(frame.path)}</span>
            <IconButton icon={ArrowUp} label={t("layers.frameUp")} disabled={index === 0} onClick={() => set(arrayMove(frames, index, index - 1))} />
            <IconButton icon={ArrowDown} label={t("layers.frameDown")} disabled={index === frames.length - 1} onClick={() => set(arrayMove(frames, index, index + 1))} />
            <IconButton icon={Trash2} tone="danger" label={t("action.delete")} onClick={() => set(frames.filter((_, at) => at !== index))} />
          </div>
          <div className="grid grid-cols-4 gap-1">
            <NumberInput value={frame.x} placeholder={String(layer.x ?? 0)} unit="x" onCommit={(value) => change(index, {x: value})} />
            <NumberInput value={frame.y} placeholder={String(layer.y ?? 0)} unit="y" onCommit={(value) => change(index, {y: value})} />
            <NumberInput value={frame.width} min={1} unit="w" onCommit={(value) => value && change(index, {width: value})} />
            <NumberInput value={frame.height} min={1} unit="h" onCommit={(value) => value && change(index, {height: value})} />
          </div>
        </div>
      ))}
      {frames.length < 16 && <ImagePicker value={undefined} placeholder={t("layers.addFrame")} onCommit={(value) => value && void add([value])} />}
    </div>
  );
}

// New portrait ------------------------------------------------------------------

function NewPortraitDialog({open, onOpenChange, info, doc}: {open: boolean; onOpenChange(open: boolean): void; info: CharacterInfo; doc: CharacterDocument}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const [name, setName] = React.useState("");
  const [alias, setAlias] = React.useState("");
  const [base, setBase] = React.useState<string | undefined>();
  const [face, setFace] = React.useState<string | undefined>();
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) {
      setName("");
      setAlias("");
      setBase(undefined);
      setFace(undefined);
    }
  }, [open]);
  const taken = lookupKeys(doc);
  const aliasError = alias && (!isIdentifier(alias) || taken.has(alias)) ? t("bulk.status.badAlias") : null;
  const nameError = name && taken.has(name.trim()) ? t("issue.keyDuplicate", {key: name.trim()}) : null;

  const create = async () => {
    if (!base || !name.trim() || aliasError || nameError) return;
    setBusy(true);
    try {
      const sizes = await imageSizes([join(root, base), ...(face ? [join(root, face)] : [])]);
      const baseSize = sizes[join(root, base)];
      if (!baseSize) throw new Error(t("layers.noSize", {path: base}));
      const faceSize = face ? sizes[join(root, face)] : null;
      const layers: PortraitLayer[] = [{path: base, width: baseSize.width, height: baseSize.height, role: "base"}];
      if (face && faceSize) layers.push({path: face, width: faceSize.width, height: faceSize.height, role: "expression"});
      const portrait = definePortrait({width: baseSize.width, height: baseSize.height, layers});
      const {text} = await portraitText(portrait);
      const folder = characterFolder(doc, doc.aliases[0] ?? info.alias);
      const fileStemValue = slugify(alias || name) ?? "portrait";
      let rel = `${folder}/${fileStemValue}.pxportrait`;
      for (let counter = 2; (await fs.stat(join(root, rel))).exists; counter += 1) rel = `${folder}/${fileStemValue}-${counter}.pxportrait`;
      await fs.write(join(root, rel), text);
      await changeCharacter(info.path, (current) => ({
        ...current,
        expressions: [...current.expressions, {name: name.trim(), aliases: alias ? [alias] : [], assetPath: rel}],
      }), {immediate: true});
      await useProject.getState().refreshFiles();
      useCastUi.getState().set({portrait: join(root, rel), layer: face ? 1 : 0, hiddenLayers: []});
      onOpenChange(false);
      toast(t("toast.portraitCreated", {name: name.trim()}));
    } catch (error) {
      showError(t("error.create", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="text-sm">{t("layers.newPortrait")}</DialogTitle>
          <DialogDescription className="text-xs">{t("layers.newHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5">
          <Field label={t("field.name")} hint={nameError ?? undefined}>
            <input autoFocus value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
          </Field>
          <Field label={t("field.alias")} hint={aliasError ?? undefined}>
            <input value={alias} placeholder="—" spellCheck={false} onChange={(event) => setAlias(event.target.value.trim())} className={cn(inputClass, "font-mono")} />
          </Field>
          <Field label={t("layers.baseImage")}><ImagePicker value={base} onCommit={setBase} /></Field>
          <Field label={t("layers.faceImage")}><ImagePicker value={face} onCommit={setFace} emptyLabel={t("face.none")} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !base || !name.trim() || !!aliasError || !!nameError}>
            {busy && <Loader2 className="animate-spin" strokeWidth={1.75} />}{t("action.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
