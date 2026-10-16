import * as React from "react";
import {AudioLines, Grid3x3, Maximize, Play, Plus, Trash2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {
  descendants, findTrack, hexToTint, identifierPattern, rate, renameLayer, tintToHex, updateLayer,
  type MotionDoc, type MotionFrame, type MotionLayer, type MotionProperty, type Tint,
} from "@/lib/motion/model";
import {useImageSize} from "@/lib/motion/client";
import {Field, ColorInput, NumberInput, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {IconButton, PanelBody, Pill, Section, Segmented} from "@/components/studio/primitives";
import {ImagePicker, useMotionT, useProjectAudio, useProjectImages} from "../shared";
import {setValue, valueAt} from "./ops";
import {useClip} from "./store";
import {ClipSettings} from "./ClipSettings";

// The inspector beside the canvas: the selected layer (image, size, anchor,
// transform, hierarchy, compositing, clock, atlas frames), an audio marker,
// or the clip itself.

function AnimatedDot({doc, layer, property}: {doc: MotionDoc; layer: string; property: MotionProperty}) {
  const t = useMotionT();
  const track = findTrack(doc, layer, property);
  if (!track || track.keys.length === 0) return null;
  return <span className="size-1.5 shrink-0 rounded-full bg-iris" title={t("inspector.animated")} />;
}

function TransformField({doc, layer, property, step = 1, min, max, unit}: {
  doc: MotionDoc;
  layer: MotionLayer;
  property: MotionProperty;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
}) {
  const t = useMotionT();
  const time = useClip((state) => state.time);
  const value = valueAt(doc, layer.id, property, time);
  return (
    <Field label={<span className="flex items-center gap-1.5">{t(`prop.${property}`)}<AnimatedDot doc={doc} layer={layer.id} property={property} /></span>}>
      <NumberInput
        value={typeof value === "number" ? Math.round(value * 1000) / 1000 : undefined}
        step={step}
        min={min}
        max={max}
        unit={unit}
        onCommit={(next) => {
          if (next === undefined) return;
          const store = useClip.getState();
          store.commit(setValue(store.doc!, layer.id, property, next, store.time), `inspector-${layer.id}-${property}`);
        }}
      />
    </Field>
  );
}

const anchorPresets: [number, number][] = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];

function AnchorGrid({layer, onCommit}: {layer: MotionLayer; onCommit(anchor: [number, number]): void}) {
  const ax = layer.anchorX ?? 0;
  const ay = layer.anchorY ?? 0;
  return (
    <div className="well grid size-[54px] shrink-0 grid-cols-3 gap-0.5 rounded-md p-1">
      {anchorPresets.map(([x, y]) => (
        <button
          key={`${x}-${y}`}
          type="button"
          aria-label={`${x}, ${y}`}
          onClick={() => onCommit([x, y])}
          className="flex items-center justify-center rounded-[3px] hover:bg-white/[0.08]"
        >
          <span className={cn("size-1.5 rounded-full", Math.abs(ax - x) < 1e-6 && Math.abs(ay - y) < 1e-6 ? "bg-iris" : "bg-white/25")} />
        </button>
      ))}
    </div>
  );
}

function FramesEditor({layer, natural, commit}: {layer: MotionLayer; natural: {width: number; height: number} | null; commit(patch: Partial<MotionLayer>, group?: string): void}) {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const time = useClip((state) => state.time);
  const root = useProject((state) => state.root) ?? "";
  const [columns, setColumns] = React.useState(4);
  const [rows, setRows] = React.useState(1);
  const frames = layer.frames ?? [];
  const current = valueAt(doc, layer.id, "frame", time);
  const setFrames = (next: MotionFrame[], group?: string) => commit({frames: next.length > 0 ? next : undefined}, group);
  const slice = () => {
    if (!natural) return;
    const width = Math.floor(natural.width / columns);
    const height = Math.floor(natural.height / rows);
    const next: MotionFrame[] = [];
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) next.push({x: column * width, y: row * height, width, height});
    setFrames(next);
  };
  return (
    <div className="space-y-2">
      {natural && layer.image && frames.length > 0 && (
        <div className="checker relative overflow-hidden rounded-md ring-1 ring-white/10">
          <svg viewBox={`0 0 ${natural.width} ${natural.height}`} className="block w-full">
            <image href={fileUrl(join(root, layer.image))} width={natural.width} height={natural.height} />
            {frames.map((frame, index) => (
              <rect key={index} x={frame.x} y={frame.y} width={frame.width} height={frame.height} fill={index === current ? "oklch(0.74 0.13 275 / 0.18)" : "none"}
                stroke={index === current ? "var(--iris)" : "oklch(1 0 0 / 0.5)"} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        </div>
      )}
      {frames.map((frame, index) => (
        <div key={index} className="flex items-center gap-1">
          <span className={cn("w-5 shrink-0 text-right font-mono text-2xs tabular-nums", index === current ? "text-iris" : "text-faint-foreground")}>{index}</span>
          {(["x", "y", "width", "height"] as const).map((name) => (
            <NumberInput
              key={name}
              value={frame[name]}
              min={name === "width" || name === "height" ? 1 : 0}
              step={1}
              unit={name === "width" ? "w" : name === "height" ? "h" : name}
              onCommit={(value) => value !== undefined && setFrames(frames.map((item, position) => (position === index ? {...item, [name]: Math.round(value)} : item)), `frames-${index}-${name}`)}
              className="h-6 min-w-0 flex-1"
            />
          ))}
          <button type="button" aria-label={t("frames.remove")} onClick={() => setFrames(frames.filter((_, position) => position !== index))}
            className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground hover:text-danger">
            <X className="size-3" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            const last = frames[frames.length - 1];
            setFrames([...frames, last ? {...last, x: last.x + last.width} : {x: 0, y: 0, width: Math.round(natural?.width ?? layer.width ?? 64), height: Math.round(natural?.height ?? layer.height ?? 64)}]);
          }}
          className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
        >
          <Plus className="size-3" /> {t("frames.add")}
        </button>
        <span className="ml-auto flex items-center gap-1 text-2xs text-faint-foreground">
          <Grid3x3 className="size-3" strokeWidth={1.75} />
          <input type="number" min={1} max={64} value={columns} onChange={(event) => setColumns(Math.max(1, Number(event.target.value) || 1))} className="well h-6 w-10 rounded px-1 text-center font-mono text-2xs" aria-label={t("frames.columns")} />
          ×
          <input type="number" min={1} max={64} value={rows} onChange={(event) => setRows(Math.max(1, Number(event.target.value) || 1))} className="well h-6 w-10 rounded px-1 text-center font-mono text-2xs" aria-label={t("frames.rows")} />
          <button type="button" disabled={!natural} onClick={slice} className="inline-flex h-6 items-center rounded-md px-2 text-2xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground disabled:opacity-40">
            {t("frames.slice")}
          </button>
        </span>
      </div>
    </div>
  );
}

function LayerInspector({layer}: {layer: MotionLayer}) {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const root = useProject((state) => state.root) ?? "";
  const images = useProjectImages();
  const natural = useImageSize(layer.image ? join(root, layer.image) : undefined);
  const group = layer.kind === "group";
  const [idError, setIdError] = React.useState<string | null>(null);
  const commit = (patch: Partial<MotionLayer>, groupKey?: string) => {
    const store = useClip.getState();
    store.commit(updateLayer(store.doc!, layer.id, patch), groupKey);
  };
  const blocked = descendants(doc, layer.id);
  const parentOptions = doc.layers
    .filter((item) => item.id !== layer.id && !blocked.has(item.id))
    .map((item) => ({value: item.id, label: item.id, detail: item.kind === "group" ? t("layer.kind.group") : undefined}));
  const maskOptions = doc.layers
    .filter((item) => item.id !== layer.id && item.kind !== "group" && !item.mask)
    .map((item) => ({value: item.id, label: item.id}));
  const time = useClip((state) => state.time);
  const tintValue = valueAt(doc, layer.id, "tint", time) as Tint;
  const width = layer.width ?? 0;
  const height = layer.height ?? 0;
  const local = (value: number | undefined) => (value === undefined ? undefined : value / rate(doc));

  return (
    <>
      <Section title={t("inspector.layer")}>
        <Field label={t("inspector.id")} hint={idError ?? undefined}>
          <TextInput
            value={layer.id}
            mono
            onCommit={(next) => {
              const value = next.trim();
              if (!identifierPattern.test(value)) return setIdError(t("issue.layerId"));
              if (value !== layer.id && doc.layers.some((item) => item.id === value)) return setIdError(t("issue.layerDuplicate"));
              setIdError(null);
              const store = useClip.getState();
              store.commit(renameLayer(store.doc!, layer.id, value));
              store.selectLayer(value);
              if (store.activeProperty?.layer === layer.id) store.set({activeProperty: {...store.activeProperty, layer: value}});
            }}
          />
        </Field>
        <Field label={t("inspector.kind")}>
          <Segmented
            value={group ? "group" : "image"}
            options={[{value: "image", label: t("layer.kind.image")}, {value: "group", label: t("layer.kind.group")}]}
            onChange={(kind) => {
              if (kind === "group") commit({kind: "group", image: undefined, frames: undefined, mask: undefined, blendMode: undefined});
              else commit({kind: undefined, image: images[0]?.value ?? "Assets/image.png", width: layer.width || 256, height: layer.height || 256});
            }}
          />
        </Field>
      </Section>

      {!group && (
        <Section title={t("inspector.image")}>
          <ImagePicker value={layer.image} options={images} onCommit={(value) => value && commit({image: value})} />
          <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
            <NumberInput value={layer.width} min={0} step={1} unit="w" onCommit={(value) => commit({width: value}, `size-w-${layer.id}`)} />
            <NumberInput value={layer.height} min={0} step={1} unit="h" onCommit={(value) => commit({height: value}, `size-h-${layer.id}`)} />
            <IconButton
              icon={Maximize}
              label={natural ? t("inspector.useImageSize", {width: natural.width, height: natural.height}) : t("inspector.imageSizeUnknown")}
              disabled={!natural}
              onClick={() => {
                if (!natural) return;
                const frame = layer.frames?.[0];
                commit({width: frame?.width ?? natural.width, height: frame?.height ?? natural.height});
              }}
            />
          </div>
          {natural && <p className="text-2xs text-faint-foreground">{t("inspector.imageNatural", {width: natural.width, height: natural.height})}</p>}
        </Section>
      )}

      <Section title={t("inspector.anchor")}>
        <div className="flex gap-2">
          <AnchorGrid layer={layer} onCommit={([anchorX, anchorY]) => commit({anchorX, anchorY})} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <NumberInput value={layer.anchorX ?? 0} step={0.01} min={-16} max={16} unit="ax" onCommit={(value) => commit({anchorX: value}, `anchor-x-${layer.id}`)} />
              <NumberInput value={layer.anchorY ?? 0} step={0.01} min={-16} max={16} unit="ay" onCommit={(value) => commit({anchorY: value}, `anchor-y-${layer.id}`)} />
            </div>
            {width > 0 && height > 0 && (
              <div className="grid grid-cols-2 gap-1.5" title={t("inspector.pixelPivot")}>
                <NumberInput value={Math.round((layer.anchorX ?? 0) * width * 100) / 100} step={1} unit="px" onCommit={(value) => value !== undefined && commit({anchorX: value / width}, `pivot-x-${layer.id}`)} />
                <NumberInput value={Math.round((layer.anchorY ?? 0) * height * 100) / 100} step={1} unit="py" onCommit={(value) => value !== undefined && commit({anchorY: value / height}, `pivot-y-${layer.id}`)} />
              </div>
            )}
          </div>
        </div>
        <p className="text-2xs leading-snug text-faint-foreground">{t("inspector.anchorHint")}</p>
      </Section>

      <Section title={t("inspector.transform")}>
        <TransformField doc={doc} layer={layer} property="x" unit="px" />
        <TransformField doc={doc} layer={layer} property="y" unit="px" />
        <TransformField doc={doc} layer={layer} property="scaleX" step={0.01} min={-1000} max={1000} />
        <TransformField doc={doc} layer={layer} property="scaleY" step={0.01} min={-1000} max={1000} />
        <TransformField doc={doc} layer={layer} property="rotation" unit="°" />
        <TransformField doc={doc} layer={layer} property="opacity" step={0.01} min={0} max={1} />
        <Field label={t("inspector.z")}>
          <NumberInput value={layer.z ?? 0} step={1} onCommit={(value) => commit({z: value === undefined ? undefined : Math.round(value)}, `z-${layer.id}`)} />
        </Field>
        <p className="text-2xs leading-snug text-faint-foreground">{t("inspector.transformHint")}</p>
      </Section>

      <Section title={t("inspector.hierarchy")}>
        <Field label={t("inspector.parent")}>
          <Picker value={layer.parent} options={parentOptions} emptyLabel={t("inspector.noParent")} placeholder={t("inspector.noParent")} onCommit={(value) => commit({parent: value})} />
        </Field>
        {layer.parent && (
          <>
            <Field label={t("inspector.inheritRotation")}>
              <SwitchInput value={layer.inheritRotation ?? true} onCommit={(value) => commit({inheritRotation: value ? undefined : false})} />
            </Field>
            <Field label={t("inspector.inheritScale")}>
              <SwitchInput value={layer.inheritScale ?? true} onCommit={(value) => commit({inheritScale: value ? undefined : false})} />
            </Field>
          </>
        )}
      </Section>

      <Section title={t("inspector.compositing")}>
        {!group && (
          <>
            <Field label={t("inspector.blend")}>
              <Segmented
                value={layer.blendMode ?? "normal"}
                options={[{value: "normal", label: t("blend.normal")}, {value: "additive", label: t("blend.additive")}, {value: "multiply", label: t("blend.multiply")}]}
                onChange={(value) => commit({blendMode: value === "normal" ? undefined : value})}
              />
            </Field>
            <Field label={t("inspector.mask")} hint={layer.mask ? t("inspector.maskHint") : undefined}>
              <Picker value={layer.mask} options={maskOptions} emptyLabel={t("inspector.noMask")} placeholder={t("inspector.noMask")} onCommit={(value) => commit({mask: value})} />
            </Field>
          </>
        )}
        <Field label={<span className="flex items-center gap-1.5">{t("prop.tint")}<AnimatedDot doc={doc} layer={layer.id} property="tint" /></span>}>
          <ColorInput value={tintToHex(tintValue)} onCommit={(hex) => {
            const tint = hexToTint(hex);
            if (!tint) return;
            const store = useClip.getState();
            store.commit(setValue(store.doc!, layer.id, "tint", tint, store.time), `tint-${layer.id}`);
          }} />
        </Field>
      </Section>

      <Section title={t("inspector.clock")} defaultOpen={layer.timeOffset !== undefined || layer.timeScale !== undefined}>
        <Field label={t("inspector.timeOffset")} hint={doc.tickRate ? t("inspector.inTicks") : undefined}>
          <NumberInput value={layer.timeOffset} placeholder="0" step={doc.tickRate ? 1 : 0.01} unit={doc.tickRate ? "t" : "s"} onCommit={(value) => commit({timeOffset: value || undefined}, `offset-${layer.id}`)} />
        </Field>
        <Field label={t("inspector.timeScale")}>
          <NumberInput value={layer.timeScale} placeholder="1" step={0.05} min={-1000} max={1000} unit="×" onCommit={(value) => commit({timeScale: value === 1 ? undefined : value}, `scale-${layer.id}`)} />
        </Field>
        <p className="text-2xs leading-snug text-faint-foreground">
          {t("inspector.clockHint", {offset: (local(layer.timeOffset) ?? 0).toFixed(2), scale: layer.timeScale ?? 1})}
        </p>
      </Section>

      {!group && (
        <Section title={t("inspector.frames")} defaultOpen={(layer.frames?.length ?? 0) > 0}
          actions={(layer.frames?.length ?? 0) > 0 ? <Pill>{layer.frames!.length}</Pill> : undefined}>
          <FramesEditor layer={layer} natural={natural} commit={commit} />
          <p className="text-2xs leading-snug text-faint-foreground">{t("frames.hint")}</p>
        </Section>
      )}
    </>
  );
}

function MarkerInspector({id}: {id: string}) {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const audio = useProjectAudio();
  const root = useProject((state) => state.root) ?? "";
  const marker = (doc.markers ?? []).find((item) => item.id === id);
  if (!marker) return null;
  const commit = (patch: Partial<typeof marker>, group?: string) => {
    const store = useClip.getState();
    const current = store.doc!;
    const markers = (current.markers ?? []).map((item) => (item.id === id ? {...item, ...patch} : item)).sort((a, b) => a.time - b.time);
    store.commit({...current, markers}, group);
    if (patch.id && patch.id !== id) store.selectMarker(patch.id);
  };
  return (
    <Section title={<span className="flex items-center gap-1.5"><AudioLines className="size-3 text-cat-audio" />{t("marker.title")}</span>}
      actions={<IconButton icon={Trash2} label={t("marker.delete")} tone="danger" onClick={() => {
        const store = useClip.getState();
        store.commit({...store.doc!, markers: (store.doc!.markers ?? []).filter((item) => item.id !== id)});
        store.selectMarker(null);
      }} />}>
      <Field label={t("inspector.id")}>
        <TextInput value={marker.id} mono onCommit={(value) => identifierPattern.test(value.trim()) && commit({id: value.trim()})} />
      </Field>
      <Field label={doc.tickRate ? t("key.timeTicks") : t("key.time")}>
        <NumberInput value={marker.time} min={0} max={doc.duration} step={doc.tickRate ? 1 : 0.01} onCommit={(value) => value !== undefined && commit({time: value}, `marker-time-${id}`)} />
      </Field>
      <Field label={t("marker.audio")}>
        <Picker value={marker.audio || undefined} options={audio.map((item) => ({value: item.value, label: item.value}))} placeholder={t("marker.chooseAudio")}
          onCommit={(value) => commit({audio: value ?? ""})} />
      </Field>
      <Field label={t("marker.bus")}>
        <Segmented value={marker.bus} options={[{value: "se", label: t("marker.bus.se")}, {value: "voice", label: t("marker.bus.voice")}]} onChange={(bus) => commit({bus})} />
      </Field>
      {marker.audio && (
        <button type="button" onClick={() => void new Audio(fileUrl(join(root, marker.audio))).play().catch(() => undefined)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
          <Play className="size-3.5" strokeWidth={1.75} /> {t("marker.preview")}
        </button>
      )}
      <p className="text-2xs leading-snug text-faint-foreground">{t("marker.hint")}</p>
    </Section>
  );
}

export function Inspector() {
  const t = useMotionT();
  const doc = useClip((state) => state.doc);
  const selectedLayer = useClip((state) => state.selectedLayer);
  const selectedMarker = useClip((state) => state.selectedMarker);
  const [tab, setTab] = React.useState<"layer" | "clip">("layer");
  if (!doc) return null;
  const layer = doc.layers.find((item) => item.id === selectedLayer);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex h-10 shrink-0 items-center px-2">
        <Segmented
          className="w-full"
          value={tab}
          options={[{value: "layer", label: selectedMarker ? t("marker.title") : t("inspector.layer")}, {value: "clip", label: t("inspector.clip")}]}
          onChange={(value) => setTab(value as "layer" | "clip")}
        />
      </div>
      <PanelBody>
        {tab === "clip" ? <ClipSettings /> : selectedMarker ? <MarkerInspector id={selectedMarker} /> : layer ? <LayerInspector key={layer.id} layer={layer} /> : (
          <p className="px-4 py-8 text-center text-xs leading-relaxed text-faint-foreground">{t("inspector.noLayer")}</p>
        )}
      </PanelBody>
    </div>
  );
}

