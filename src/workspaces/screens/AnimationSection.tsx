import type {ReactNode} from "react";
import {MousePointer2, Play} from "lucide-react";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {pair, record, str, type JsonValue, type Props, type StudioNode} from "@/lib/screens/model";
import type {ResolvedScene} from "@/lib/screens/resolve";
import {Field, NumberInput, Picker, SwitchInput} from "@/components/studio/fields";
import {IconButton, Section, Segmented} from "@/components/studio/primitives";
import {Hint} from "./fields";
import {animationSpec, previewHover, previewItems, previewNode, previewStagger, type Wipe} from "./animation-preview";

// The Inspector's Animation section: what a control does when it appears,
// disappears and is pointed at, how its children (or a list's items) follow
// one another, each with a preview on the canvas. Everything is written as
// the SDK's typed props (showTransition, hideTransition, stagger, hoverScale,
// itemShowTransition, itemHoverScale), which the Player plays as authored.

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

/** A list the Player fills (or one with an item template): its items get `itemShowTransition`. */
export function isItemList(node: StudioNode): boolean {
  if (["ItemsGrid", "ItemsList", "ItemsPlaced"].includes(node.type)) return true;
  // An empty Grid is a GridView the Player fills (save slots, gallery).
  if (node.type === "Grid" && node.children.length === 0) return true;
  return node.type === "Control" && ["GridView", "ListView", "PlacedItemsView"].includes(str(node.props.runtimeType) ?? "");
}

function TransitionEditor({edit, prop, label, phase, onPreview}: {
  edit: AnimationEdit;
  prop: TransitionKey;
  label: ReactNode;
  phase: "show" | "hide";
  onPreview(): void;
}) {
  const t = useT(screens);
  const value = record(edit.get(prop));
  const set = (patch: Record<string, JsonValue | undefined>) => edit.patch((props) => {
    const next = {...(record(props[prop]) ?? {seconds: 0.3}), ...patch} as Record<string, JsonValue | undefined>;
    for (const entry of Object.keys(next)) if (next[entry] === undefined) delete next[entry];
    return {...props, [prop]: next as JsonValue};
  }, prop);
  const offset = value ? pair(value.offset) ?? [0, phase === "show" ? 8 : 0] : [0, 0];
  const effect = value ? effectOf(value) : undefined;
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
          <Segmented size="xs" className="w-full" value={typeof value.ease === "string" ? value.ease as "quad" : "quad"}
            options={(["quad", "linear", "cubic", "back"] as const).map((ease) => ({value: ease, label: t(`transition.ease.${ease}`)}))}
            onChange={(ease) => set({ease: ease === "quad" ? undefined : ease})} />
          <Field label={t("animation.offset")}>
            <div className="grid grid-cols-2 gap-1.5">
              <NumberInput value={offset[0]} unit="x" onCommit={(next) => set({offset: [next ?? 0, offset[1]]})} />
              <NumberInput value={offset[1]} unit="y" onCommit={(next) => set({offset: [offset[0], next ?? 0]})} />
            </div>
          </Field>
          <Field label={t("animation.wipe")}>
            <Picker value={str(value.wipe) ?? "none"}
              options={(["none", "left", "right", "up", "down"] as Wipe[]).map((wipe) => ({value: wipe, label: t(`animation.wipe.${wipe}` as "animation.wipe.none")}))}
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
        </>
      )}
    </div>
  );
}

export function AnimationSection({edit, scene, nodes}: {edit: AnimationEdit; scene: ResolvedScene; nodes: StudioNode[]}) {
  const t = useT(screens);
  const linear = edit.get("linearTransition") === true;
  const lists = nodes.every(isItemList);
  const parents = nodes.every((node) => node.children.length > 0 || isItemList(node));
  const stagger = typeof edit.get("stagger") === "number" ? edit.get("stagger") as number : undefined;
  const hoverScale = typeof edit.get("hoverScale") === "number" ? edit.get("hoverScale") as number : undefined;
  const itemHoverScale = typeof edit.get("itemHoverScale") === "number" ? edit.get("itemHoverScale") as number : undefined;
  const any = ["showTransition", "hideTransition", "stagger", "hoverScale", "itemShowTransition", "itemHoverScale"].some((key) => edit.get(key) !== undefined);

  const previewOwn = (phase: "show" | "hide") => {
    for (const node of nodes) {
      const spec = animationSpec(node.props[phase === "show" ? "showTransition" : "hideTransition"] as JsonValue, phase, linear);
      if (spec) previewNode(scene, node.id, spec, phase);
      if (phase === "show" && typeof node.props.stagger === "number" && !isItemList(node)) previewStagger(scene, node.id, node.props.stagger, linear);
    }
  };
  const previewList = () => {
    for (const node of nodes) {
      const spec = animationSpec(node.props.itemShowTransition as JsonValue, "show");
      if (spec) previewItems(scene, node.id, spec, typeof node.props.stagger === "number" ? node.props.stagger : 0);
    }
  };

  return (
    <Section title={t("section.animation")} defaultOpen={any}>
      <TransitionEditor edit={edit} prop="showTransition" label={t("transition.show")} phase="show" onPreview={() => previewOwn("show")} />
      <TransitionEditor edit={edit} prop="hideTransition" label={t("transition.hide")} phase="hide" onPreview={() => previewOwn("hide")} />
      <Field label={t("animation.hoverScale")}>
        <div className="flex items-center gap-1.5">
          <NumberInput value={hoverScale} placeholder="1" min={0.1} max={4} step={0.01} className="flex-1"
            onCommit={(next) => edit.set("hoverScale", next === undefined || next === 1 ? undefined : next)} />
          <IconButton icon={MousePointer2} label={t("animation.hoverPreview")} disabled={hoverScale === undefined}
            onClick={() => hoverScale !== undefined && previewHover(scene, edit.ids, hoverScale, 0.12)} />
        </div>
      </Field>
      {parents && (
        <Field label={t("animation.stagger")} hint={lists ? t("animation.staggerItemsHint") : t("animation.staggerHint")}>
          <div className="flex items-center gap-1.5">
            <NumberInput value={stagger} placeholder="0" unit={t("animation.seconds")} min={0} max={2} step={0.01} className="flex-1"
              onCommit={(next) => edit.set("stagger", next || undefined)} />
            {!lists && <IconButton icon={Play} label={t("transition.preview")} disabled={!stagger}
              onClick={() => nodes.forEach((node) => stagger && previewStagger(scene, node.id, stagger, linear))} />}
          </div>
        </Field>
      )}
      {lists && (
        <>
          <TransitionEditor edit={edit} prop="itemShowTransition" label={t("animation.items")} phase="show" onPreview={previewList} />
          <Field label={t("animation.itemHoverScale")}>
            <NumberInput value={itemHoverScale} placeholder="1" min={0.1} max={4} step={0.01}
              onCommit={(next) => edit.set("itemHoverScale", next === undefined || next === 1 ? undefined : next)} />
          </Field>
          <Hint>{t("animation.itemsHint")}</Hint>
        </>
      )}
      <Field label={t("transition.linear")}><SwitchInput value={linear} onCommit={(value) => edit.set("linearTransition", value || undefined)} /></Field>
      <Hint>{t("animation.hint")}</Hint>
    </Section>
  );
}
