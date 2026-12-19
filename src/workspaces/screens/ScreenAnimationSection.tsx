import {useEffect, useRef, type ReactNode} from "react";
import {shownName} from "./layer-label";
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Play, Plus} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type MessageTable, type Translate} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useScreenEditor} from "@/lib/screens/editor";
import {nodeName, nodeSpecs, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {isItemsView} from "@/lib/screens/motion";
import {
  canonicalId, clipEase, clipEases, defaultEffect, directions, effectKinds, effectOfClip, nodeByCanonicalId, setScreenEffect, trackSummaries,
  type ClipEase, type Direction, type EffectKind, type Phase, type PlaybackContext, type ScreenClip, type ScreenClips, type ScreenEffect,
} from "@/lib/screens/screen-motion";
import {Field, NumberInput, Picker} from "@/components/studio/fields";
import {IconButton, Pill, Section, Segmented} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {EaseCurve} from "./animation-widgets";
import {Hint} from "./fields";
import {useMotionPreview} from "./motion-preview";
import {useScreenAnimationFocus} from "./screen-animation";

// The Inspector's screen animations: the clips of the screen's own
// `animations` block that the Player plays by itself (the enter as the screen
// appears, a startup screen's exit before it leaves), each as a simple effect
// to pick and tune, and every other clip summarised. Edits go through the
// layout editor (one undo step each); a clip that is not one of the simple
// effects is shown as it is and only replaced when another effect is picked.

type ScreensKey = typeof screens extends MessageTable<infer K> ? K : never;

const directionIcons = {up: ArrowUp, down: ArrowDown, left: ArrowLeft, right: ArrowRight} as const;

/** The nodes a clip can target: the whole screen and every container outside a list's items. */
function targetNodes(doc: StudioDocument): {node: StudioNode; depth: number}[] {
  const result: {node: StudioNode; depth: number}[] = [];
  const visit = (nodes: StudioNode[], depth: number) => {
    for (const node of nodes) {
      if (!nodeSpecs[node.type].container) continue;
      result.push({node, depth});
      if (!isItemsView(node)) visit(node.children, depth + 1);
    }
  };
  visit(doc.nodes, 0);
  return result;
}

/** The effect's name: 淡入, 淡入＋放大, a custom clip... */
export function effectLabel(t: Translate<ScreensKey>, phase: Phase, effect: ScreenEffect | null): string {
  return effect ? t(`screenMotion.effect.${phase}.${effect.kind}` as ScreensKey) : t("screenMotion.effect.custom");
}

const propertyKeys = new Set(["opacity", "scale", "translation", "rotation", "pivot", "modulate", "visibility", "enabled", "offsets", "minimumSize"]);

function ClipSummary({doc, clip}: {doc: StudioDocument; clip: ScreenClip["clip"]}) {
  const t = useT(screens);
  const rows = trackSummaries(clip);
  return (
    <ul className="space-y-0.5">
      {rows.map((row, index) => {
        const node = nodeByCanonicalId(doc, row.nodeId);
        return (
          <li key={index} className="flex min-w-0 items-baseline gap-1.5 text-sm">
            <button type="button" disabled={!node} onClick={() => node && useScreenEditor.getState().select([node.id])}
              className={cn("max-w-24 shrink-0 truncate", node ? "text-foreground hover:underline" : "text-danger")}>
              {node ? shownName(node) : t("screenMotion.missingTarget")}
            </button>
            <span className="shrink-0 text-muted-foreground">{propertyKeys.has(row.property) ? t(`screenMotion.property.${row.property}` as ScreensKey) : row.property}</span>
            <span className="min-w-0 truncate font-mono text-faint-foreground tabular-nums">
              {row.from} → {row.to}{row.keys > 2 ? ` · ${t("screenMotion.keys", {count: row.keys})}` : ""}
            </span>
          </li>
        );
      })}
      {rows.length === 0 && <li className="text-xs text-faint-foreground">{t("screenMotion.noTracks")}</li>}
    </ul>
  );
}

/** The four curves a clip key can take, drawn. */
function ClipEasePicker({value, onChange}: {value: ClipEase; onChange(value: ClipEase): void}) {
  const t = useT(screens);
  return (
    <div role="radiogroup" aria-label={t("motion.ease")} className="grid grid-cols-4 gap-1">
      {clipEases.map((ease) => (
        <Tooltip key={ease}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="radio"
              aria-checked={value === ease}
              onClick={() => onChange(ease)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md border px-1 pt-1.5 pb-1 text-muted-foreground transition-colors",
                value === ease ? "border-blue/50 bg-blue/10 text-foreground" : "border-edge hover:border-edge-strong hover:text-foreground",
              )}
            >
              <EaseCurve curve={(time) => clipEase(ease, time)} active={value === ease} />
              <span className="text-sm">{t(`screenMotion.ease.${ease}` as ScreensKey)}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-56">{t(`screenMotion.ease.${ease}.hint` as ScreensKey)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

function PhaseCard({phase, doc, role, context, editable, children}: {
  phase: Phase;
  doc: StudioDocument;
  role: ScreenClip | undefined;
  context: PlaybackContext;
  editable: boolean;
  children?: ReactNode;
}) {
  const t = useT(screens);
  const update = useScreenEditor((state) => state.update);
  const effect = role ? effectOfClip(doc, role.clip, phase) : null;
  const targets = targetNodes(doc);
  const whole = doc.nodes.length === 1 ? doc.nodes[0] : undefined;
  const fallbackTarget = whole?.id ?? targets[0]?.node.id;
  const write = (next: ScreenEffect | null, field?: string) =>
    update((current) => setScreenEffect(current, phase, next, context), {coalesce: field ? `screen-motion:${phase}:${field}` : undefined});
  const preview = () => {
    // The edit lands first, then the canvas plays it.
    window.setTimeout(() => useMotionPreview.getState().play(phase === "enter" ? "show" : "exit", null), 30);
  };
  const pick = (kind: EffectKind | "none") => {
    if (kind === "none") return write(null);
    write(defaultEffect(phase, kind, effect?.target ?? fallbackTarget ?? "", effect ?? undefined));
    preview();
  };
  const set = (patch: Partial<ScreenEffect>, field: string) => effect && write({...effect, ...patch}, field);
  const label = t(phase === "enter" ? "screenMotion.enter" : "screenMotion.exit");
  const when = t(context.splash ? `screenMotion.when.splash.${phase}` : "screenMotion.when.route");

  if (!role) {
    return (
      <button
        type="button"
        disabled={!editable || !fallbackTarget}
        onClick={() => pick("fade")}
        className="flex w-full items-center gap-2 rounded-md border border-dashed border-edge-strong px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:border-edge-hover hover:text-foreground disabled:opacity-40"
      >
        <Plus className="size-3.5 shrink-0" strokeWidth={1.75} />
        <span className="flex-1">{t(phase === "enter" ? "screenMotion.addEnter" : "screenMotion.addExit")}</span>
        <span className="text-xs text-faint-foreground">{when}</span>
      </button>
    );
  }

  const options = [
    {value: "none", label: t("screenMotion.effect.none")},
    ...effectKinds.map((kind) => ({value: kind, label: t(`screenMotion.effect.${phase}.${kind}` as ScreensKey)})),
  ];
  const targetOptions = targets.map(({node, depth}) => ({
    value: node.id,
    label: node === whole ? t("screenMotion.wholeScreen") : `${"  ".repeat(Math.max(0, depth - (whole ? 1 : 0)))}${shownName(node)}`,
    detail: node === whole ? shownName(node) : t(`type.${node.type}` as ScreensKey),
    keywords: `${nodeName(node)} ${shownName(node)}`,
  }));
  return (
    <div className="space-y-1.5 rounded-md bg-white/[0.025] p-2">
      <div className="flex items-center gap-2">
        <span className="text-sm text-foreground">{label}</span>
        <Pill>{when}</Pill>
        <span className="ml-auto font-mono text-xs text-faint-foreground tabular-nums">{t("screenMotion.seconds", {seconds: Number(role.clip.duration.toFixed(2))})}</span>
        <IconButton icon={Play} label={t(phase === "enter" ? "screenMotion.previewEnter" : "screenMotion.previewExit")} onClick={preview} />
      </div>
      <Field label={t("animation.effect")}>
        <Picker value={effect ? effect.kind : undefined} placeholder={t("screenMotion.effect.custom")} options={options}
          onCommit={(next) => next && pick(next as EffectKind | "none")} />
      </Field>
      {effect ? (
        <>
          {effect.kind === "slide" && (
            <Field label={t("screenMotion.direction")}>
              <Segmented<Direction>
                size="xs"
                className="w-full"
                value={effect.direction}
                options={directions.map((direction) => ({
                  value: direction, label: "", icon: directionIcons[direction],
                  title: t(`screenMotion.direction.${phase}.${direction}` as ScreensKey),
                }))}
                onChange={(direction) => {
                  set({direction}, "direction");
                  preview();
                }}
              />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput value={effect.seconds} unit={t("animation.seconds")} min={0.05} max={10} step={0.05}
              onCommit={(next) => set({seconds: next ?? effect.seconds}, "seconds")} />
            {effect.kind === "zoom" && (
              <NumberInput value={Math.round(effect.scale * 100)} unit={t(phase === "enter" ? "screenMotion.scale.from" : "screenMotion.scale.to")} min={5} max={400} step={1}
                onCommit={(next) => set({scale: (next ?? 92) / 100}, "scale")} />
            )}
            {effect.kind === "slide" && (
              <NumberInput value={effect.distance} unit={t("screenMotion.distance")} min={1} max={2000} step={1}
                onCommit={(next) => set({distance: next ?? effect.distance}, "distance")} />
            )}
          </div>
          <ClipEasePicker value={effect.ease} onChange={(ease) => {
            set({ease}, "ease");
            preview();
          }} />
          <Field label={t("screenMotion.target")}>
            <Picker value={effect.target} options={targetOptions} onCommit={(next) => next && set({target: next}, "target")} />
          </Field>
        </>
      ) : (
        <div className="space-y-1.5">
          <ClipSummary doc={doc} clip={role.clip} />
          <Hint>{t("screenMotion.customHint")}</Hint>
        </div>
      )}
      {children}
    </div>
  );
}

export function ScreenAnimationSection({doc, clips, context, editable}: {
  doc: StudioDocument;
  clips: ScreenClips;
  context: PlaybackContext;
  editable: boolean;
}) {
  const t = useT(screens);
  const nonce = useScreenAnimationFocus((state) => state.nonce);
  const anchor = useRef<HTMLDivElement>(null);
  const first = useRef(nonce);
  useEffect(() => {
    if (nonce !== first.current) anchor.current?.scrollIntoView({block: "start", behavior: "smooth"});
  }, [nonce]);
  const any = !!clips.enter || !!clips.exit || clips.others.length > 0;
  return (
    <div ref={anchor} className="scroll-mt-2">
      <Section key={nonce} title={t("section.screenAnimation")} defaultOpen={any || nonce !== first.current}>
        <Hint>{t(context.splash ? "screenMotion.hint.splash" : "screenMotion.hint.route")}</Hint>
        <fieldset disabled={!editable} className="min-w-0 space-y-2">
          <PhaseCard phase="enter" doc={doc} role={clips.enter} context={context} editable={editable} />
          {context.splash && <PhaseCard phase="exit" doc={doc} role={clips.exit} context={context} editable={editable} />}
        </fieldset>
        {clips.others.length > 0 && (
          <div className="space-y-1.5">
            <p className="pt-1 text-xs font-medium tracking-wide text-faint-foreground uppercase">{t("screenMotion.others")}</p>
            {clips.others.map((other) => (
              <div key={other.clip.id} className="space-y-1 rounded-md bg-white/[0.025] p-2">
                <div className="flex items-center gap-2">
                  <span className="truncate font-mono text-xs text-foreground">{other.clip.name}</span>
                  <span className="ml-auto shrink-0 font-mono text-xs text-faint-foreground tabular-nums">
                    {t("screenMotion.seconds", {seconds: Number(other.clip.duration.toFixed(2))})}{other.clip.loop ? ` · ${t("screenMotion.loop")}` : ""}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">{t(`screenMotion.role.${other.role}` as ScreensKey, {states: other.states.map((state) => state.name).join(", ")})}</p>
                <ClipSummary doc={doc} clip={other.clip} />
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

/** The screen clips that move `node` (it or a parent is their target), for the per-control note. */
export function clipsMoving(doc: StudioDocument, clips: ScreenClips, ancestry: StudioNode[]): {phase: Phase; clip: ScreenClip; effect: ScreenEffect | null}[] {
  const ids = new Set(ancestry.map(canonicalId).filter((id): id is string => !!id));
  const result: {phase: Phase; clip: ScreenClip; effect: ScreenEffect | null}[] = [];
  for (const phase of ["enter", "exit"] as const) {
    const clip = clips[phase];
    if (clip && clip.clip.tracks.some((track) => ids.has(track.nodeId))) result.push({phase, clip, effect: effectOfClip(doc, clip.clip, phase)});
  }
  return result;
}
