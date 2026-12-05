import {useEffect, useRef, useState} from "react";
import {Maximize2, Ratio, Users} from "lucide-react";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression, CharacterInfo} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {Slider} from "@/components/ui/slider";
import {Field, NumberInput} from "@/components/studio/fields";
import {Section} from "@/components/studio/primitives";
import type {CharacterHandle} from "@/lib/cast/edit";
import type {PortraitDocument} from "@/lib/cast/portrait";
import {castHeights, median, setStageAnchor, setStageSize, stageAnchor, stageScale, stageY} from "@/lib/cast/stage-size";
import {fileUrl} from "@/lib/host/bridge";
import {join} from "@/lib/project/store";
import {InfoTip} from "@/components/studio/info-tip";
import {useSpriteSize} from "./CastStage";

// The character's size on stage, set once: every [show] that names no
// scale= / y= uses it. The mini Stage above draws it live; a drag is one
// undo step.

export function StageSizeSection({info, handle, expression, portraits}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  /** The expression the mini Stage shows; presets measure its sprite. */
  expression: CharacterExpression | undefined;
  portraits: Record<string, PortraitDocument | null>;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const characters = useProject((state) => state.characters);
  const resolution = useProject((state) => state.manifest?.resolution);
  const screenHeight = resolution?.height ?? 1080;
  const {doc, update} = handle;
  const sprite = useSpriteSize(expression, portraits);
  const scale = stageScale(doc);
  const y = stageY(doc);
  const percent = Math.round(scale * 1000) / 10;

  const [castHeight, setCastHeight] = useState<number | undefined>();
  useEffect(() => {
    let live = true;
    void castHeights(root, characters, info.path).then((heights) => live && setCastHeight(median(heights)));
    return () => {
      live = false;
    };
  }, [root, characters, info.path]);

  const set = (change: {scale?: number; y?: number}, coalesce: string) => update((current) => setStageSize(current, change), {coalesce});
  const presets = [
    {key: "fit", icon: Maximize2, label: t("size.fit"), title: t("size.fitHint"), scale: sprite ? screenHeight / sprite.height : undefined, y: 0},
    {key: "native", icon: Ratio, label: t("size.native"), title: t("size.nativeHint"), scale: 1},
    {key: "match", icon: Users, label: t("size.match"), title: castHeight === undefined ? t("size.matchNone") : t("size.matchHint"),
      scale: sprite && castHeight !== undefined ? castHeight / sprite.height : undefined},
  ];
  const active = (preset: (typeof presets)[number]) => preset.scale !== undefined && Math.abs(Number(preset.scale.toFixed(3)) - scale) < 0.0005 &&
    (preset.y === undefined || preset.y === y);

  return (
    <Section title={t("size.title")}>
      <Field label={t("size.scale")} hint={t("size.hint")} onReset={doc.stage?.scale !== undefined ? () => set({scale: 1}, "stage.reset") : undefined}>
        <div className="flex items-center gap-2">
          <Slider
            value={[percent]}
            min={5}
            max={Math.max(200, Math.ceil(percent))}
            step={1}
            onValueChange={([value]) => value !== undefined && set({scale: value / 100}, "stage.scale")}
            className="min-w-0 flex-1"
            aria-label={t("size.scale")}
          />
          <NumberInput className="w-[4.75rem] shrink-0" value={percent} min={1} max={1000} step={1} unit="%"
            onCommit={(value) => set({scale: (value ?? 100) / 100}, "stage.scale")} />
        </div>
      </Field>
      <div className="flex flex-wrap gap-1">
        {presets.map((preset) => (
          <Button
            key={preset.key}
            size="xs"
            variant={active(preset) ? "secondary" : "ghost"}
            disabled={preset.scale === undefined}
            title={preset.title}
            onClick={() => preset.scale !== undefined && set({scale: preset.scale, ...(preset.y === undefined ? {} : {y: preset.y})}, `stage.${preset.key}`)}
          >
            <preset.icon strokeWidth={1.75} />{preset.label}
          </Button>
        ))}
      </div>
      <Field label={t("size.y")} hint={t("size.yHint")} onReset={doc.stage?.y !== undefined ? () => set({y: 0}, "stage.reset") : undefined}>
        <NumberInput value={y} step={1} min={-16384} max={16384} unit="px" onCommit={(value) => set({y: value ?? 0}, "stage.y")} />
      </Field>
      <Field label={t("size.anchor")} hint={<span className="flex items-center gap-1">{t("size.anchorShort")}<InfoTip>{t("size.anchorHint")}</InfoTip></span>}
        onReset={doc.stage?.anchor !== undefined ? () => update((current) => setStageAnchor(current, 0.5), {coalesce: "stage.anchor"}) : undefined} stacked>
        <AnchorPicker
          anchor={stageAnchor(doc)}
          src={expression?.assetPath && !expression.assetPath.endsWith(".pxportrait") ? join(root, expression.assetPath) : undefined}
          label={t("size.anchor")}
          onChange={(anchor) => update((current) => setStageAnchor(current, anchor), {coalesce: "stage.anchor"})}
        />
      </Field>
      <p className="text-sm leading-snug text-muted-foreground">
        {sprite
          ? t("size.summary", {
            width: sprite.width, height: sprite.height,
            shownWidth: Math.round(sprite.width * scale), shownHeight: Math.round(sprite.height * scale),
            percent: Math.round((sprite.height * scale / screenHeight) * 100),
          })
          : t("size.noSprite")}
      </p>
    </Section>
  );
}

/**
 * The stage anchor as a point on the portrait: the picture with a vertical
 * line where it stands on a position; drag it (or use the arrow keys).
 */
function AnchorPicker({anchor, src, label, onChange}: {anchor: number; src?: string; label: string; onChange(anchor: number): void}) {
  const frame = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? anchor;
  const at = (clientX: number) => {
    const rect = frame.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : anchor;
  };
  return (
    <div
      ref={frame}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      onKeyDown={(event) => {
        const delta = event.key === "ArrowLeft" ? -0.01 : event.key === "ArrowRight" ? 0.01 : 0;
        if (delta === 0) return;
        event.preventDefault();
        onChange(anchor + delta * (event.shiftKey ? 5 : 1));
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(at(event.clientX));
      }}
      onPointerMove={(event) => dragging !== null && setDragging(at(event.clientX))}
      onPointerUp={(event) => {
        if (dragging === null) return;
        event.currentTarget.releasePointerCapture(event.pointerId);
        onChange(at(event.clientX));
        setDragging(null);
      }}
      className="checker relative mx-auto h-40 w-fit max-w-full cursor-ew-resize touch-none overflow-hidden rounded-md ring-1 ring-white/10 outline-none focus-visible:ring-2 focus-visible:ring-blue"
    >
      {src ? <img src={fileUrl(src)} alt="" draggable={false} className="block h-full w-auto max-w-none select-none" />
        : <div className="h-full w-24 bg-white/[0.06]" />}
      <span className="pointer-events-none absolute inset-y-0 w-px bg-blue" style={{left: `${shown * 100}%`}} />
      <span className="pointer-events-none absolute bottom-1 size-3 -translate-x-1/2 rounded-full border-2 border-white bg-blue shadow" style={{left: `${shown * 100}%`}} />
    </div>
  );
}
