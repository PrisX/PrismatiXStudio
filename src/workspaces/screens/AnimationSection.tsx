import {useEffect, useMemo, useState, type ReactNode} from "react";
import {ClipboardPaste, Clapperboard, Copy, Eraser, MousePointer2, Play, TriangleAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useScreenEditor} from "@/lib/screens/editor";
import {pair, record, str, type JsonValue, type Props, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import type {ScreenClips} from "@/lib/screens/screen-motion";
import {buildShowTimeline, isItemsView, transitionSpec, wipes, type Ease, type Wipe} from "@/lib/screens/motion";
import type {ResolvedScene} from "@/lib/screens/resolve";
import {Field, NumberInput, Picker, SwitchInput} from "@/components/studio/fields";
import {IconButton, Section} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {Hint} from "./fields";
import {animationClipboard, applyPreset, clearAnimation, hasAnimation, pasteAnimation, presetFits, presetOf, presets, type Preset} from "./animation-presets";
import {EasePicker, PresetThumbnail, SoundField, soundProp, soundValue} from "./animation-widgets";
import {longEntrance} from "./AnimationTimeline";
import {useMotionPreview} from "./motion-preview";
import {clipsMoving} from "./ScreenAnimationSection";
import {useScreenAnimationFocus} from "./screen-animation";

// The Inspector's Animation section: how a control appears, hides and
// answers the pointer, how its children (or a list's items) follow one
// another, and the sounds it makes. Everything is the SDK's typed props
// (showTransition, hideTransition, stagger, hoverScale, itemShowTransition,
// itemHoverScale, showSound, hideSound), which the Player plays as authored;
// the previews draw it with the Player's own curves (lib/screens/motion.ts).

export interface AnimationEdit {
  ids: string[];
  /** The prop shared by the selection; undefined when unset or mixed. */
  get(key: string): JsonValue | undefined;
  set(key: string, value: JsonValue | undefined, coalesce?: boolean): void;
  patch(change: (props: Props) => Props, key?: string): void;
}

type TransitionKey = "showTransition" | "hideTransition" | "itemShowTransition";

const effects = ["fade", "slide-left", "slide-right", "slide-up", "slide-down", "wipe-left", "wipe-right", "wipe-up", "wipe-down", "scale"] as const;
type Effect = (typeof effects)[number];

/** What picking an effect writes; the fields below fine-tune it. */
function effectPatch(effect: Effect, phase: "show" | "hide"): Record<string, JsonValue | undefined> {
  const slide = phase === "show" ? 60 : 40;
  switch (effect) {
    case "slide-left": return {offset: [-slide, 0], wipe: undefined, scale: undefined};
    case "slide-right": return {offset: [slide, 0], wipe: undefined, scale: undefined};
    case "slide-up": return {offset: [0, -slide], wipe: undefined, scale: undefined};
    case "slide-down": return {offset: [0, slide], wipe: undefined, scale: undefined};
    case "wipe-left": return {offset: [0, 0], wipe: "left", scale: undefined};
    case "wipe-right": return {offset: [0, 0], wipe: "right", scale: undefined};
    case "wipe-up": return {offset: [0, 0], wipe: "up", scale: undefined};
    case "wipe-down": return {offset: [0, 0], wipe: "down", scale: undefined};
    case "scale": return {offset: [0, 0], wipe: undefined, scale: phase === "show" ? 0.85 : 0.9};
    default: return {offset: [0, 0], wipe: undefined, scale: undefined};
  }
}

/** The effect a transition reads as, when it matches one. */
function effectOf(value: Record<string, JsonValue>): Effect | undefined {
  const wipe = str(value.wipe);
  if (wipe && wipe !== "none") return `wipe-${wipe}` as Effect;
  if (typeof value.scale === "number" && value.scale !== 1) return "scale";
  const [x, y] = pair(value.offset) ?? [0, 0];
  if (x === 0 && y === 0) return "fade";
  if (y === 0) return x < 0 ? "slide-left" : "slide-right";
  if (x === 0) return y < 0 ? "slide-up" : "slide-down";
  return undefined;
}


const play = (mode: "show" | "hide" | "hover", ids: string[]) => useMotionPreview.getState().play(mode, ids);

function TransitionEditor({edit, prop, label, phase, onPreview, extra}: {
  edit: AnimationEdit;
  prop: TransitionKey;
  label: ReactNode;
  phase: "show" | "hide";
  onPreview(): void;
  extra?: ReactNode;
}) {
  const t = useT(screens);
  const value = record(edit.get(prop));
  const set = (patch: Record<string, JsonValue | undefined>) => edit.patch((props) => {
    const next = {...(record(props[prop]) ?? {seconds: 0.3}), ...patch} as Record<string, JsonValue | undefined>;
    for (const entry of Object.keys(next)) if (next[entry] === undefined) delete next[entry];
    return {...props, [prop]: next as JsonValue};
  }, prop);
  // Without an offset the Player slides a show up 8px and does not slide a hide.
  const offset = value ? pair(value.offset) ?? [0, phase === "show" ? 8 : 0] : [0, 0];
  const effect = value ? effectOf(value) : undefined;
  const ease = (typeof value?.ease === "string" ? value.ease : "quad") as Ease;
  return (
    <div className="space-y-1.5 rounded-md bg-white/[0.025] p-2">
      <div className="flex items-center gap-2">
        <SwitchInput value={!!value} onCommit={(on) => edit.set(prop, on
          ? {seconds: phase === "show" ? 0.4 : 0.25, offset: [0, 0], ...(prop === "itemShowTransition" ? {wipe: "left", ease: "cubic"} : {})}
          : undefined)} />
        <span className="flex-1 text-xs text-muted-foreground">{label}</span>
        {value && <IconButton icon={Play} label={t("transition.preview")} onClick={onPreview} />}
      </div>
      {value && (
        <>
          <Field label={t("animation.effect")}>
            <Picker value={effect} placeholder={t("animation.effect.custom")}
              options={effects.map((item) => ({value: item, label: t(`animation.effect.${item}` as "animation.effect.fade")}))}
              onCommit={(next) => next && set(effectPatch(next as Effect, phase))} />
          </Field>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={typeof value.seconds === "number" ? value.seconds : undefined} unit={t("animation.seconds")} min={0} max={2} step={0.05}
              onCommit={(next) => set({seconds: next ?? 0.3})} />
            {phase === "show" && (
              <NumberInput value={typeof value.delay === "number" ? value.delay : undefined} placeholder="0" unit={t("animation.delay")} min={0} max={10} step={0.05}
                onCommit={(next) => set({delay: next || undefined})} />
            )}
          </div>
          <EasePicker value={ease} onChange={(next) => set({ease: next === "quad" ? undefined : next})} />
          <Field label={t("animation.offset")}>
            <div className="grid grid-cols-2 gap-1.5">
              <NumberInput value={offset[0]} unit="x" onCommit={(next) => set({offset: [next ?? 0, offset[1]]})} />
              <NumberInput value={offset[1]} unit="y" onCommit={(next) => set({offset: [offset[0], next ?? 0]})} />
            </div>
          </Field>
          <Field label={t("animation.wipe")}>
            <Picker value={str(value.wipe) ?? "none"}
              options={(wipes as Wipe[]).map((wipe) => ({value: wipe, label: t(`animation.wipe.${wipe}` as "animation.wipe.none")}))}
              onCommit={(next) => set({wipe: !next || next === "none" ? undefined : next})} />
          </Field>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={typeof value.scale === "number" ? value.scale : undefined} placeholder="1" unit={t("animation.scale")} min={0} max={10} step={0.05}
              onCommit={(next) => set({scale: next === undefined || next === 1 ? undefined : next})} />
            <label className="flex items-center gap-2 text-2xs text-muted-foreground">
              <SwitchInput value={value.fade !== false} onCommit={(fade) => set({fade: fade ? undefined : false})} />
              {t("animation.fade")}
            </label>
          </div>
          {extra}
        </>
      )}
    </div>
  );
}

function PresetGallery({nodes, editable}: {nodes: StudioNode[]; editable: boolean}) {
  const t = useT(screens);
  const [hovered, setHovered] = useState<string | null>(null);
  const current = nodes.length === 1 ? presetOf(nodes[0]!) : undefined;
  const apply = (preset: Preset) => {
    const editor = useScreenEditor.getState();
    editor.update((doc) => applyPreset(doc, nodes, preset));
    window.setTimeout(() => play("show", nodes.map((node) => node.id)), 30);
  };
  return (
    <div className="grid grid-cols-3 gap-1">
      {presets.map((preset) => {
        const fits = nodes.some((node) => presetFits(preset, node));
        return (
          <Tooltip key={preset.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={!editable || !fits}
                onClick={() => apply(preset)}
                onPointerEnter={() => setHovered(preset.id)}
                onPointerLeave={() => setHovered(null)}
                className={cn(
                  "flex flex-col gap-1 rounded-md border p-1 text-left transition-colors disabled:opacity-35",
                  current === preset.id ? "border-blue/60 bg-blue/10" : "border-edge hover:border-edge-strong",
                )}
              >
                <PresetThumbnail preset={preset} playing={hovered === preset.id || current === preset.id} />
                <span className={cn("truncate px-0.5 text-2xs", current === preset.id ? "text-foreground" : "text-muted-foreground")}>{t(`motion.preset.${preset.id}`)}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-56">{t(`motion.preset.${preset.id}.hint`)}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function Warning({children}: {children: ReactNode}) {
  return (
    <p className="flex gap-1.5 text-2xs leading-relaxed text-warning">
      <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
      <span>{children}</span>
    </p>
  );
}

function SubHeading({children}: {children: ReactNode}) {
  return <p className="pt-1 text-2xs font-medium tracking-wide text-faint-foreground uppercase">{children}</p>;
}

/** The screen's own enter/exit moves this control too (it or a parent is the target): say so. */
function screenClipsMoving(nodes: StudioNode[], scene: ResolvedScene, screen: {doc: StudioDocument; clips: ScreenClips} | undefined) {
  if (!screen || nodes.length !== 1) return [];
  const ancestry: StudioNode[] = [];
  for (let box = scene.byId.get(nodes[0]!.id) ?? null; box; box = box.parent) ancestry.push(box.node);
  return clipsMoving(screen.doc, screen.clips, ancestry);
}

function ScreenClipNotes({moving}: {moving: ReturnType<typeof clipsMoving>}) {
  const t = useT(screens);
  if (moving.length === 0) return null;
  const open = () => {
    useScreenEditor.getState().select([]);
    useScreenAnimationFocus.getState().focus();
  };
  return (
    <div className="space-y-1 rounded-md bg-blue/[0.06] p-2 ring-1 ring-blue/15 ring-inset">
      {moving.map(({phase, clip, effect}) => (
        <p key={phase} className="flex gap-1.5 text-2xs leading-relaxed text-muted-foreground">
          <Clapperboard className="mt-px size-3 shrink-0 text-blue" strokeWidth={1.75} />
          <span>{t(phase === "enter" ? "screenMotion.note.enter" : "screenMotion.note.exit", {
            verb: effect ? t(`screenMotion.verb.${phase}.${effect.kind}` as "screenMotion.verb.enter.fade") : t("screenMotion.verb.custom"),
            seconds: Number(clip.clip.duration.toFixed(2)),
          })}</span>
        </p>
      ))}
      <button type="button" onClick={open} className="ml-[18px] text-2xs text-blue hover:underline">{t("screenMotion.note.link")}</button>
    </div>
  );
}

export function AnimationSection({edit, scene, nodes, editable = true, screen}: {
  edit: AnimationEdit;
  scene: ResolvedScene;
  nodes: StudioNode[];
  editable?: boolean;
  /** The screen's own clips, to tell when they move this control too. */
  screen?: {doc: StudioDocument; clips: ScreenClips};
}) {
  const t = useT(screens);
  const linear = edit.get("linearTransition") === true;
  const lists = nodes.every(isItemsView);
  const parents = nodes.every((node) => node.children.length > 0 || isItemsView(node));
  const roots = nodes.every((node) => scene.byId.get(node.id)?.placement === "root");
  const stagger = typeof edit.get("stagger") === "number" ? edit.get("stagger") as number : undefined;
  const hoverScale = typeof edit.get("hoverScale") === "number" ? edit.get("hoverScale") as number : undefined;
  const itemHoverScale = typeof edit.get("itemHoverScale") === "number" ? edit.get("itemHoverScale") as number : undefined;
  const moving = screenClipsMoving(nodes, scene, screen);
  const own = nodes.some(hasAnimation);
  const any = own || moving.length > 0;
  const [clipboard, setClipboard] = useState(animationClipboard.get());
  useEffect(() => animationClipboard.subscribe(() => setClipboard(animationClipboard.get())), []);
  const timeline = useMemo(() => buildShowTimeline(scene), [scene]);

  const showSound = soundValue(edit.get("showSound"));
  const hideSound = soundValue(edit.get("hideSound"));
  const setSound = (key: "showSound" | "hideSound", value: ReturnType<typeof soundValue>) => edit.set(key, soundProp(value));

  // What would surprise the author in the game.
  const warnings: string[] = [];
  if (nodes.length === 1) {
    const node = nodes[0]!;
    const box = scene.byId.get(node.id);
    const track = box ? timeline.byBox.get(box) : undefined;
    const spec = transitionSpec(node.props.showTransition, "show");
    if (track && track.appear > track.start + 0.005 && track.spec)
      warnings.push(t("motion.warn.gated", {seconds: (track.appear - track.start).toFixed(2)}));
    if (track && track.end > longEntrance) warnings.push(t("motion.warn.long", {seconds: track.end.toFixed(1)}));
    if (box?.placement === "root" && spec && spec.delay > 0) warnings.push(t("motion.warn.rootDelay", {seconds: spec.delay}));
    const bind = record(node.props.bind);
    if ((node.props.hideTransition !== undefined || node.props.hideSound !== undefined) && node.props.visibleWhen === undefined && bind?.visible === undefined)
      warnings.push(t("motion.warn.hideUnbound"));
    if (spec && spec.seconds === 0 && spec.delay === 0 && spec.wipe === "none" && node.props.showSound === undefined && node.props.stagger === undefined)
      warnings.push(t("motion.warn.instant"));
  }

  return (
    <Section title={t("section.animation")} defaultOpen={any} actions={(
      <>
        <IconButton icon={Play} label={t("motion.previewSelection")} shortcut="shift+p" onClick={() => play("show", edit.ids)} />
        <IconButton icon={Copy} label={t("motion.cmd.copy")} shortcut="mod+alt+c" disabled={nodes.length !== 1}
          onClick={() => nodes[0] && animationClipboard.set(nodes[0])} />
        <IconButton icon={ClipboardPaste} label={t("motion.cmd.paste")} shortcut="mod+alt+v" disabled={!editable || !clipboard}
          onClick={() => useScreenEditor.getState().update((doc) => pasteAnimation(doc, edit.ids))} />
        <IconButton icon={Eraser} label={t("motion.remove")} tone="danger" disabled={!editable || !own}
          onClick={() => useScreenEditor.getState().update((doc) => clearAnimation(doc, edit.ids))} />
      </>
    )}>
      <ScreenClipNotes moving={moving} />
      <SubHeading>{t("motion.presets")}</SubHeading>
      <PresetGallery nodes={nodes} editable={editable} />

      {roots && (
        <div className="space-y-1.5 rounded-md bg-cat-audio/[0.05] p-2 ring-1 ring-cat-audio/15 ring-inset">
          <p className="text-xs text-foreground">{t("motion.screenSound")}</p>
          <SoundField value={showSound} withDelay delayLabel={t("motion.screenSoundDelay")} onCommit={(value) => setSound("showSound", value)} />
          <Hint>{t("motion.screenSoundHint")}</Hint>
        </div>
      )}

      <SubHeading>{t("motion.phases")}</SubHeading>
      <TransitionEditor edit={edit} prop="showTransition" label={t("transition.show")} phase="show" onPreview={() => play("show", edit.ids)} />
      <TransitionEditor edit={edit} prop="hideTransition" label={t("transition.hide")} phase="hide" onPreview={() => play("hide", edit.ids)}
        extra={<Hint>{t("motion.hideHint")}</Hint>} />

      <SubHeading>{t("motion.sounds")}</SubHeading>
      {!roots && (
        <Field label={t("motion.sound.show")}>
          <SoundField value={showSound} withDelay onCommit={(value) => setSound("showSound", value)} />
        </Field>
      )}
      <Field label={t("motion.sound.hide")}>
        <SoundField value={hideSound} onCommit={(value) => setSound("hideSound", value)} />
      </Field>

      <Field label={t("animation.hoverScale")}>
        <div className="flex items-center gap-1.5">
          <NumberInput value={hoverScale} placeholder="1" min={0.1} max={4} step={0.01} className="flex-1"
            onCommit={(next) => edit.set("hoverScale", next === undefined || next === 1 ? undefined : next)} />
          <IconButton icon={MousePointer2} label={t("animation.hoverPreview")} disabled={hoverScale === undefined}
            onClick={() => play("hover", edit.ids)} />
        </div>
      </Field>
      {parents && (
        <Field label={t("animation.stagger")} hint={lists ? t("animation.staggerItemsHint") : t("animation.staggerHint")}>
          <div className="flex items-center gap-1.5">
            <NumberInput value={stagger} placeholder="0" unit={t("animation.seconds")} min={0} max={2} step={0.01} className="flex-1"
              onCommit={(next) => edit.set("stagger", next || undefined)} />
            <IconButton icon={Play} label={t("transition.preview")} disabled={!stagger} onClick={() => play("show", edit.ids)} />
          </div>
        </Field>
      )}
      {lists && (
        <>
          <TransitionEditor edit={edit} prop="itemShowTransition" label={t("animation.items")} phase="show" onPreview={() => play("show", edit.ids)} />
          <Field label={t("animation.itemHoverScale")}>
            <div className="flex items-center gap-1.5">
              <NumberInput value={itemHoverScale} placeholder="1" min={0.1} max={4} step={0.01} className="flex-1"
                onCommit={(next) => edit.set("itemHoverScale", next === undefined || next === 1 ? undefined : next)} />
              <IconButton icon={MousePointer2} label={t("animation.hoverPreview")} disabled={itemHoverScale === undefined}
                onClick={() => play("hover", edit.ids)} />
            </div>
          </Field>
          <Hint>{t("animation.itemsHint")}</Hint>
        </>
      )}
      <Field label={t("transition.linear")}><SwitchInput value={linear} onCommit={(value) => edit.set("linearTransition", value || undefined)} /></Field>
      {warnings.map((warning) => <Warning key={warning}>{warning}</Warning>)}
      <Hint>{t("animation.hint")}</Hint>
    </Section>
  );
}
