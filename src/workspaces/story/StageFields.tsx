import {useEffect, useMemo} from "react";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Clapperboard, Crosshair, Frame, Hand, Image as ImageIcon, Play, RotateCcw, Sparkles, Vibrate, ZoomIn, ZoomOut,
  type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {paramLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {commandSpec, type ParamSpec} from "@/lib/story/catalog";
import {readParam} from "@/lib/story/edit";
import type {CommandBlock, StoryArg} from "@/lib/story/model";
import {withChanges} from "@/lib/story/parse";
import {depthOf, simulateStage, type StageState} from "@/lib/story/stage";
import {durationMs} from "@/lib/story/staging";
import {
  cameraMoveDefaultMs, cameraMoves, depthNames, depthRange, depthValue, isCameraMove, movesNeedingWho, movesTakingAmount, movesTakingWho,
} from "@/lib/story/camera-depth";
import {
  formatMs, performanceDescription, performanceLabel, pickWords, stockPerformanceNames, usePerformances, type Performance, type PerformanceParameter,
} from "@/lib/story/performances";
import {storyCommandLabels} from "@/lib/story/sdk/story-labels.js";
import {findCharacter} from "@/components/stage/StageView";
import {Segmented} from "@/components/studio/primitives";
import {ColorInput, Field, NumberInput, Picker, TextInput, type PickerOption} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {Button} from "@/components/ui/button";
import {commitBlock, doc, setParams, useEditor} from "./controller";
import {ParamField} from "./ParamFields";
import {SliderInput} from "./dressing-ui";
import {Avatar, unquote} from "./media";
import {CameraPad} from "./CameraPad";
import {useStageTools} from "./stage-drag";

// 遠近、運鏡與演出 (engine 3072e160) in the Story Inspector, for people who
// do not write the syntax: [camera] as a named move picked from tiles (推近,
// 向左搖, 轉焦…) or a framed shot, [depth] as who and how far on a ruler
// from the camera, [perform] as a performance picked by its name with a
// field for each of its values. "Who" is a character on the stage at this
// line, another of the cast, or the background. 播放預覽 plays the line on
// the stage above (the engine's own picture, or the Studio's sketch).

// Who --------------------------------------------------------------------------------------------

/** The stage at the line being edited (what is on it, who stands how far). */
function useStageAt(index: number): StageState | null {
  const text = doc?.model.blocks;
  const resolution = useProject((state) => state.manifest?.resolution);
  return useMemo(() => (text ? simulateStage(text, index, {width: resolution?.width ?? 1920, height: resolution?.height ?? 1080}) : null), [text, index, resolution]);
}

/**
 * A character (on the stage at this line first, then the rest of the cast)
 * or one of `targets` (the background, particles), by name; the written
 * alias never shows as the value.
 */
export function WhoField({value, onChange, targets = ["bg"], index, placeholder, invalid}: {
  value: string | undefined;
  onChange(value: string | undefined): void;
  targets?: readonly string[];
  /** The line: who is on the stage there. */
  index?: number;
  placeholder?: string;
  invalid?: boolean;
}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const focus = useEditor((state) => state.focus);
  const stage = useStageAt(index ?? focus);
  const options = useMemo<PickerOption[]>(() => {
    const onStage = new Set((stage?.characters ?? []).map((item) => findCharacter(characters, item.alias)?.alias ?? item.alias));
    const person = (alias: string, group: string): PickerOption => {
      const info = findCharacter(characters, alias);
      return {
        value: alias, group,
        label: <span style={{color: nameColorOf(info?.doc)}}>{info?.displayName ?? unquote(alias)}</span>,
        icon: <Avatar character={info} name={info ? undefined : alias} size={18} />,
        keywords: `${alias} ${info?.displayName ?? ""} ${info?.doc?.aliases.join(" ") ?? ""}`,
      };
    };
    const list: PickerOption[] = [];
    for (const alias of onStage) list.push(person(alias, t("who.onStage")));
    for (const character of characters) if (!onStage.has(character.alias)) list.push(person(character.alias, t("who.cast")));
    for (const target of targets) {
      list.push({value: target, group: t("who.scene"), label: valueLabel(t, target), icon: <ImageIcon className="size-3.5 text-faint-foreground" strokeWidth={1.75} />, keywords: target});
    }
    return list;
  }, [characters, stage, targets, t]);
  const current = value ? findCharacter(characters, unquote(value)) : undefined;
  const shown = value === undefined ? undefined : current?.displayName ?? (targets.includes(value) ? valueLabel(t, value) : unquote(value));
  return (
    <Picker
      value={value}
      options={options}
      allowCustom
      onCommit={onChange}
      placeholder={placeholder}
      renderValue={() => (
        <span className={cn("flex min-w-0 flex-1 items-center gap-1.5", invalid && "text-warning")}>
          {value && (current ? <Avatar character={current} size={18} /> : targets.includes(value) ? <ImageIcon className="size-3.5 text-faint-foreground" strokeWidth={1.75} /> : <Avatar name={value} size={18} />)}
          <span className={cn("truncate", !value && "text-faint-foreground")} style={{color: nameColorOf(current?.doc)}}>{shown ?? placeholder ?? "—"}</span>
        </span>
      )}
    />
  );
}

// How far ----------------------------------------------------------------------------------------

const depthOrder = ["far", "back", "stage", "near"] as const;

/** far / back / stage / near, or a number of camera distances (-0.9 to 50) for in between. */
export function DepthValueField({value, onChange, placeholder}: {value: string | undefined; onChange(value: string | undefined): void; placeholder?: string}) {
  const t = useT(story);
  const named = value !== undefined && (depthOrder as readonly string[]).includes(value) ? value : undefined;
  const number = depthValue(value ?? placeholder);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Segmented
        value={named ?? (value === undefined ? placeholder : undefined)}
        onChange={(next) => onChange(next)}
        className="w-full"
        options={depthOrder.map((item) => ({value: item, label: valueLabel(t, item, "depth", "value")}))}
      />
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">{t("depth.custom")}</span>
        <NumberInput
          value={named === undefined && value !== undefined ? number : undefined}
          placeholder={number === undefined ? undefined : String(number)}
          min={depthRange.min} max={depthRange.max} step={0.1}
          onCommit={(next) => onChange(next === undefined ? undefined : String(Math.round(next * 100) / 100))}
          className="w-24"
        />
        <InfoTip label={t("depth.custom")}>{t("depth.numberHint")}</InfoTip>
      </div>
    </div>
  );
}

/** Where the camera is sharp: a distance, or who to focus on. */
function FocusField({value, onChange, index}: {value: string | undefined; onChange(value: string | undefined): void; index: number}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const stage = useStageAt(index);
  const options = useMemo<PickerOption[]>(() => [
    ...depthOrder.map((item) => ({value: item, label: valueLabel(t, item, "depth", "value"), group: paramLabel(t, "value", "depth")})),
    ...(stage?.characters ?? []).map((item) => {
      const info = findCharacter(characters, item.alias);
      return {value: item.alias, group: t("who.onStage"), label: info?.displayName ?? item.alias, icon: <Avatar character={info} name={info ? undefined : item.alias} size={18} />};
    }),
    {value: "bg", group: t("who.scene"), label: valueLabel(t, "bg")},
  ], [characters, stage, t]);
  return <Picker value={value} options={options} allowCustom onCommit={onChange} placeholder={valueLabel(t, "stage", "depth", "value")} />;
}

/**
 * Who stands how far, at this line: the camera at the left, the named
 * distances as marks, each target a dot (the one being edited stands out).
 * Distances from the camera are 1 + depth, drawn on a log scale.
 */
function DepthRuler({stage, target, value}: {stage: StageState; target: string | undefined; value: number | undefined}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  // The four named distances evenly apart (near, stage, back, far), in between and beyond them in proportion.
  const at = (depth: number) => {
    const stops: [number, number][] = [[depthRange.min, 6], [depthNames.near, 18], [depthNames.stage, 40], [depthNames.back, 62], [depthNames.far, 84], [12, 96]];
    const value = Math.max(depthRange.min, Math.min(12, depth));
    for (let index = 1; index < stops.length; index += 1) {
      const [high, right] = stops[index]!;
      const [low, left] = stops[index - 1]!;
      if (value <= high) return left + ((value - low) / (high - low)) * (right - left);
    }
    return 96;
  };
  const others: {key: string; name: string; depth: number}[] = [];
  const seen = new Set<string>();
  const add = (key: string, name: string, depth: number) => {
    if (seen.has(key) || key === target) return;
    seen.add(key);
    others.push({key, name, depth});
  };
  if (stage.background) add("bg", valueLabel(t, "bg"), depthOf(stage, "bg"));
  for (const character of stage.characters) {
    const info = findCharacter(characters, character.alias);
    const key = Object.keys(stage.depths ?? {}).find((written) => findCharacter(characters, written)?.alias === info?.alias) ?? character.alias;
    add(key, info?.displayName ?? character.alias, depthOf(stage, key));
  }
  const targetName = target === undefined ? undefined : findCharacter(characters, unquote(target))?.displayName ?? (target === "bg" ? valueLabel(t, "bg") : unquote(target));
  return (
    <div className="space-y-1" title={t("depth.rulerHint")}>
      <div className="relative h-9 rounded-md border border-edge bg-surface-2">
        <Camera className="absolute top-1/2 left-1.5 size-3.5 -translate-y-1/2 text-faint-foreground" strokeWidth={1.75} aria-label={t("depth.camera")} />
        {depthOrder.map((name) => (
          <span key={name} className="absolute top-1 bottom-1 w-px bg-edge-strong" style={{left: `${at(depthNames[name])}%`}} />
        ))}
        {others.map((item) => (
          <span key={item.key} title={`${item.name} · ${item.depth}`} className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground/70" style={{left: `${at(item.depth)}%`}} />
        ))}
        {value !== undefined && (
          <span title={targetName} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-primary/30 transition-[left] duration-200" style={{left: `${at(value)}%`}} />
        )}
      </div>
      <div className="relative h-4 text-xs text-faint-foreground">
        {depthOrder.map((name) => (
          <span key={name} className="absolute -translate-x-1/2 whitespace-nowrap" style={{left: `${at(depthNames[name])}%`}}>{valueLabel(t, name, "depth", "value")}</span>
        ))}
      </div>
    </div>
  );
}

// Play preview -----------------------------------------------------------------------------------

/** Plays the line on the stage above: the engine plays on from it, the sketch moves to it. */
function PreviewButton({index, ms}: {index: number; ms: number}) {
  const t = useT(story);
  const play = () => {
    const line = (doc?.starts[index] ?? 0) + 1;
    useStageTools.setState({replay: {index, line, ms: Math.max(300, ms), nonce: Date.now()}});
  };
  return (
    <Button size="sm" variant="secondary" onClick={play} title={t("cam.previewHint")}>
      <Play /> {t("cam.preview")}
    </Button>
  );
}

/** A time as written (`1.2s`, `800ms`), in milliseconds; undefined when it is not one. */
function writtenMs(value: string | undefined): number | undefined {
  return value === undefined ? undefined : durationMs(value);
}

// [camera] ---------------------------------------------------------------------------------------

const moveIcons: Record<string, LucideIcon> = {
  "push-in": ZoomIn, "pull-back": ZoomOut, "pan-left": ArrowLeft, "pan-right": ArrowRight, "pan-up": ArrowUp, "pan-down": ArrowDown,
  "rack-focus": Crosshair, sway: Vibrate, still: Hand, reset: RotateCcw,
};

const shotParams = ["x", "y", "zoom", "rotate", "focus", "blur", "sway", "value", "image"];

/** A [camera] line is a named move or a framed shot; an empty one starts as a move. */
export function cameraMode(block: CommandBlock): "move" | "shot" {
  if (isCameraMove(readParam(block, "move"))) return "move";
  return shotParams.some((name) => readParam(block, name) !== undefined) ? "shot" : "move";
}

/** The arguments a move keeps when the line becomes a shot (and back): its time, curve and wait, by name. */
function keptTiming(block: CommandBlock): StoryArg[] {
  return ["duration", "ease", "wait"].flatMap((name) => {
    const value = readParam(block, name);
    return value === undefined ? [] : [{name, raw: value}];
  });
}

export function CameraFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const mode = cameraMode(block);
  const spec = commandSpec("camera")!;
  const param = (name: string) => spec.params.find((item) => item.name === name)!;
  const read = (name: string) => readParam(block, name);
  const set = (name: string) => (value: string | undefined) => setParams(index, {[name]: value}, `camera:${index}:${name}`);
  const move = read("move");
  const who = read("target") ?? read("image");
  const amount = read("amount");

  const switchMode = (next: "move" | "shot") => {
    if (next === mode) return;
    const args: StoryArg[] = next === "move" ? [{raw: "push-in"}, ...keptTiming(block)] : keptTiming(block);
    commitBlock(index, withChanges(block, {args}), `camera:${index}:mode`);
  };
  const pickMove = (next: string) => {
    const changes: Record<string, string | undefined> = {move: next};
    // What the new move does not take goes in the same step.
    if (!movesTakingWho.has(next)) Object.assign(changes, {target: undefined, image: undefined});
    if (!movesTakingAmount.has(next)) changes.amount = undefined;
    setParams(index, changes, `camera:${index}:move`);
  };
  const timeMs = writtenMs(read("duration")) ?? (mode === "move" && isCameraMove(move) ? cameraMoveDefaultMs(move) : 600);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Segmented
          value={mode}
          onChange={switchMode}
          className="flex-1"
          options={[{value: "move", label: t("cam.mode.move"), icon: Clapperboard}, {value: "shot", label: t("cam.mode.shot"), icon: Frame}]}
        />
        <InfoTip label={t("cam.mode.move")}>{t("cam.modeHint")}</InfoTip>
      </div>
      {mode === "move" ? (
        <>
          <div role="radiogroup" aria-label={paramLabel(t, "move", "camera")} className="grid grid-cols-5 gap-1">
            {cameraMoves.map((name) => {
              const Icon = moveIcons[name] ?? Camera;
              const selected = move === name;
              return (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={t(`cam.hint.${name}` as StoryKey)}
                  onClick={() => pickMove(name)}
                  className={cn(
                    "flex min-w-0 flex-col items-center gap-1 rounded-md border px-0.5 py-1.5 text-xs transition-colors",
                    selected ? "border-primary/60 bg-primary/12 text-foreground" : "border-edge bg-surface text-muted-foreground hover:border-edge-strong hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" strokeWidth={1.75} />
                  {/* Two words wrap ("Handheld sway") rather than cut; the row's tiles keep one height. */}
                  <span className="w-full text-center leading-tight text-balance">{valueLabel(t, name, "camera", "move")}</span>
                </button>
              );
            })}
          </div>
          {isCameraMove(move) && movesTakingWho.has(move) && (
            <Field label={paramLabel(t, "target", "camera")} onReset={who !== undefined ? () => setParams(index, {target: undefined, image: undefined}) : undefined}>
              <WhoField
                value={who}
                onChange={(next) => setParams(index, {image: undefined, target: next}, `camera:${index}:target`)}
                targets={["bg"]}
                index={index}
                placeholder={movesNeedingWho.has(move) ? t("cam.pickWho") : t("cam.centre")}
                invalid={movesNeedingWho.has(move) && who === undefined}
              />
            </Field>
          )}
          {isCameraMove(move) && movesTakingAmount.has(move) && (
            <Field label={paramLabel(t, "amount", "camera")} onReset={amount !== undefined ? () => set("amount")(undefined) : undefined}>
              <SliderInput value={amount === undefined ? undefined : Number(amount)} placeholder="1" min={0} max={4} step={0.05} label={paramLabel(t, "amount", "camera")}
                onChange={(next) => set("amount")(next === 1 ? undefined : String(next))} />
            </Field>
          )}
          <ParamField spec={{...param("duration"), defaultValue: isCameraMove(move) ? formatMs(cameraMoveDefaultMs(move)) : "600ms"}} value={read("duration")} onChange={set("duration")} read={read} command="camera" />
          <ParamField spec={{...param("ease"), defaultValue: "inOutCubic"}} value={read("ease")} onChange={set("ease")} read={read} command="camera" />
          <ParamField spec={param("wait")} value={read("wait")} onChange={set("wait")} read={read} command="camera" />
        </>
      ) : (
        <>
          {["x", "y", "zoom"].map((name) => <ParamField key={name} spec={param(name)} value={read(name)} onChange={set(name)} read={read} command="camera" />)}
          <CameraPad block={block} index={index} />
          <Field label={paramLabel(t, "rotate", "camera")} onReset={read("rotate") !== undefined ? () => set("rotate")(undefined) : undefined}>
            <SliderInput value={read("rotate") === undefined ? undefined : Number(read("rotate"))} placeholder="0" min={-30} max={30} step={0.5} label={paramLabel(t, "rotate", "camera")}
              onChange={(next) => set("rotate")(String(next))} />
          </Field>
          <Field label={paramLabel(t, "focus", "camera")} onReset={read("focus") !== undefined ? () => set("focus")(undefined) : undefined}>
            <FocusField value={read("focus")} onChange={set("focus")} index={index} />
          </Field>
          {(["blur", "sway"] as const).map((name) => (
            <Field key={name} label={paramLabel(t, name, "camera")} onReset={read(name) !== undefined ? () => set(name)(undefined) : undefined}>
              <SliderInput value={read(name) === undefined ? undefined : Number(read(name))} placeholder="0" min={0} max={1} step={0.05} label={paramLabel(t, name, "camera")}
                onChange={(next) => set(name)(String(next))} />
            </Field>
          ))}
          <ParamField spec={param("duration")} value={read("duration")} onChange={set("duration")} read={read} command="camera" />
          <ParamField spec={param("ease")} value={read("ease")} onChange={set("ease")} read={read} command="camera" />
          <ParamField spec={param("wait")} value={read("wait")} onChange={set("wait")} read={read} command="camera" />
        </>
      )}
      <PreviewButton index={index} ms={timeMs} />
    </div>
  );
}

/** [camera]'s rarely used arguments, behind 進階: a layer to move towards, a project preset. */
export function cameraAdvanced(block: CommandBlock): ParamSpec[] {
  const spec = commandSpec("camera")!;
  const names = cameraMode(block) === "move" ? ["image"] : ["image", "value"];
  return spec.params.filter((param) => names.includes(param.name) && (param.name !== "image" || cameraMode(block) === "shot" || isCameraMove(readParam(block, "move")) && movesTakingWho.has(readParam(block, "move")!)));
}

// [depth] ----------------------------------------------------------------------------------------

export function DepthFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const spec = commandSpec("depth")!;
  const param = (name: string) => spec.params.find((item) => item.name === name)!;
  const read = (name: string) => readParam(block, name);
  const set = (name: string) => (value: string | undefined) => setParams(index, {[name]: value}, `depth:${index}:${name}`);
  const stage = useStageAt(index - 1);
  const who = read("target");
  const layer = read("image");
  const value = depthValue(read("value"));
  return (
    <div className="space-y-2.5">
      {layer === undefined && (
        <Field label={paramLabel(t, "target", "depth")} hint={who === undefined ? <span className="text-warning">{paramLabel(t, "target", "depth")} *</span> : undefined}>
          <WhoField value={who} onChange={set("target")} targets={["bg", "particles-back", "particles-front"]} index={index} invalid={who === undefined} />
        </Field>
      )}
      <Field label={paramLabel(t, "value", "depth")} stacked hint={read("value") === undefined ? <span className="text-warning">{paramLabel(t, "value", "depth")} *</span> : undefined}>
        <DepthValueField value={read("value")} onChange={set("value")} />
      </Field>
      {stage && <DepthRuler stage={stage} target={who ?? layer} value={value} />}
      <ParamField spec={{...param("duration"), defaultValue: t("depth.instant")}} value={read("duration")} onChange={set("duration")} read={read} command="depth" />
      {read("duration") !== undefined && writtenMs(read("duration"))! > 0 && (
        <>
          <ParamField spec={param("ease")} value={read("ease")} onChange={set("ease")} read={read} command="depth" />
          <ParamField spec={param("wait")} value={read("wait")} onChange={set("wait")} read={read} command="depth" />
        </>
      )}
      <PreviewButton index={index} ms={writtenMs(read("duration")) ?? 0} />
    </div>
  );
}

// [perform] --------------------------------------------------------------------------------------

/** The stock performances by the engine's words, for a list before (or without) the project's SDK. */
function stockChoices(): Performance[] {
  const words = storyCommandLabels.perform?.params?.name?.values ?? {};
  return stockPerformanceNames.map((name) => ({
    name, labels: {...(words[name] ?? {})},
    parameters: name === "reveal" ? [{name: "who", kind: "who", labels: {...(storyCommandLabels.perform?.params?.who?.label ?? {})}}]
      : name === "impact" || name === "tension" ? [{name: "who", kind: "who", labels: {...(storyCommandLabels.perform?.params?.who?.label ?? {})}, default: ""}] : [],
    length: 0, steps: [],
  }));
}

/** Stock and project performances (loaded on first use; the stock ones by their names until then). */
export function usePerformanceChoices(active = true): Performance[] {
  const state = usePerformances();
  const revision = useProject((store) => store.revision);
  const root = useProject((store) => store.root);
  useEffect(() => {
    if (active && root) void usePerformances.getState().load();
  }, [active, root, revision]);
  return useMemo(() => (state.status === "ready" ? state.performances : stockChoices()), [state.status, state.performances]);
}

/** Values given to a performance, as the engine binds them: by name, then the unnamed words in order to the rest. */
export function performValues(block: CommandBlock, performance: Performance | undefined): Map<string, string> {
  const values = new Map<string, string>();
  if (!performance) return values;
  const unnamed = block.args.filter((arg) => arg.name === undefined).slice(1).map((arg) => unquote(arg.raw));
  for (const arg of block.args) {
    if (arg.name === undefined || arg.name === "name" || arg.name === "wait") continue;
    if (performance.parameters.some((parameter) => parameter.name === arg.name)) values.set(arg.name, unquote(arg.raw));
  }
  let at = 0;
  for (const parameter of performance.parameters) {
    if (values.has(parameter.name)) continue;
    if (at < unnamed.length) values.set(parameter.name, unnamed[at++]!);
  }
  return values;
}

/**
 * Writes a performance's values: `who` as the second word when it is the
 * first value ([perform reveal shirone]), the others by name; values the
 * performance does not take go.
 */
export function writePerformValues(block: CommandBlock, performance: Performance, values: ReadonlyMap<string, string | undefined>): StoryArg[] {
  const head = block.args.find((arg) => arg.name === undefined) ?? block.args.find((arg) => arg.name === "name");
  const wait = block.args.find((arg) => arg.name === "wait");
  const args: StoryArg[] = head ? [{raw: head.raw}] : [];
  performance.parameters.forEach((parameter, position) => {
    const value = values.get(parameter.name);
    if (value === undefined || value === "") return;
    const raw = /[\s"\]]/u.test(value) ? JSON.stringify(value) : value;
    if (position === 0 && parameter.kind === "who") args.push({raw});
    else args.push({name: parameter.name, raw});
  });
  if (wait) args.push({...wait});
  return args;
}

function ParameterField({parameter, value, onChange, index}: {parameter: PerformanceParameter; value: string | undefined; onChange(value: string | undefined): void; index: number}) {
  const t = useT(story);
  switch (parameter.kind) {
    case "who":
      return <WhoField value={value} onChange={onChange} index={index} targets={["bg"]} placeholder={parameter.default !== undefined ? t("perform.optional") : undefined} invalid={parameter.default === undefined && value === undefined} />;
    case "number":
      return <NumberInput value={value === undefined || !Number.isFinite(Number(value)) ? undefined : Number(value)} placeholder={parameter.default || undefined} step={0.1} onCommit={(next) => onChange(next === undefined ? undefined : String(next))} />;
    case "color":
      return <ColorInput value={value} placeholder={parameter.default || undefined} onCommit={onChange} />;
    default:
      return <TextInput value={value} placeholder={parameter.default || (parameter.default !== undefined ? t("perform.optional") : undefined)} onCommit={(next) => onChange(next === "" ? undefined : next)} />;
  }
}

/** A performance by its name in the UI language (stock first, then the project's). */
export function PerformancePicker({value, onChange}: {value: string | undefined; onChange(value: string | undefined): void}) {
  const t = useT(story);
  const locale = useLocale((state) => state.locale);
  const performances = usePerformanceChoices();
  const options = useMemo<PickerOption[]>(() => performances.map((item) => ({
    value: item.name, label: performanceLabel(item, locale), group: item.origin ? t("perform.project") : t("perform.stock"),
    keywords: `${item.name} ${Object.values(item.labels).join(" ")}`,
  })), [performances, locale, t]);
  return <Picker value={value} options={options} onCommit={onChange} placeholder={t("perform.pick")} />;
}

export function PerformFields({block, index, onEdit}: {block: CommandBlock; index: number; onEdit?: (name: string) => void}) {
  const t = useT(story);
  const locale = useLocale((state) => state.locale);
  const performances = usePerformanceChoices();
  const loading = usePerformances((state) => state.status === "loading" || state.status === "idle");
  const name = readParam(block, "name");
  const performance = performances.find((item) => item.name === name?.toLowerCase());
  const values = performValues(block, performance);
  const options = useMemo<PickerOption[]>(() => performances.map((item) => ({
    value: item.name,
    label: performanceLabel(item, locale),
    group: item.origin ? t("perform.project") : t("perform.stock"),
    detail: item.length > 0 ? `${item.length / 1000} s` : undefined,
    keywords: `${item.name} ${Object.values(item.labels).join(" ")}`,
  })), [performances, locale, t]);
  const description = performanceDescription(performance, locale);

  const pick = (next: string | undefined) => {
    if (next === undefined) return;
    const chosen = performances.find((item) => item.name === next);
    if (!chosen) return setParams(index, {name: next}, `perform:${index}:name`);
    // The values the new one takes too stay (who, mostly); the rest go.
    const kept = new Map([...values].filter(([key]) => chosen.parameters.some((parameter) => parameter.name === key)));
    const args = writePerformValues({...block, args: [{raw: next}, ...block.args.filter((arg) => arg.name === "wait")]}, chosen, kept);
    commitBlock(index, withChanges(block, {args}), `perform:${index}:name`);
  };
  const setValue = (parameter: string) => (value: string | undefined) => {
    if (!performance) return;
    const next = new Map<string, string | undefined>(values);
    next.set(parameter, value);
    commitBlock(index, withChanges(block, {args: writePerformValues(block, performance, next)}), `perform:${index}:${parameter}`);
  };
  const wait = readParam(block, "wait");
  const spec = commandSpec("perform")!;

  return (
    <div className="space-y-2.5">
      <Field label={paramLabel(t, "name", "perform")} hint={name === undefined ? <span className="text-warning">{paramLabel(t, "name", "perform")} *</span> : undefined}>
        <Picker
          value={name}
          options={options}
          onCommit={pick}
          placeholder={t("perform.pick")}
          renderValue={() => (
            <span className={cn("flex min-w-0 flex-1 items-center gap-1.5", name !== undefined && !performance && !loading && "text-warning")}>
              <Sparkles className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className={cn("truncate", name === undefined && "text-faint-foreground")}>
                {performance ? performanceLabel(performance, locale) : name === undefined ? t("perform.pick") : loading ? name : `${name} · ${t("perform.unknown")}`}
              </span>
            </span>
          )}
        />
      </Field>
      {(description || (performance && performance.length > 0)) && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {description}
          {performance && performance.length > 0 && <span className="text-faint-foreground">{description ? " · " : ""}{t("perform.length", {value: `${performance.length / 1000} s`})}</span>}
        </p>
      )}
      {performance?.parameters.map((parameter) => (
        <Field
          key={parameter.name}
          label={pickWords(parameter.labels, locale) ?? parameter.name}
          onReset={values.get(parameter.name) !== undefined ? () => setValue(parameter.name)(undefined) : undefined}
          hint={parameter.default === undefined && values.get(parameter.name) === undefined ? <span className="text-warning">{pickWords(parameter.labels, locale) ?? parameter.name} *</span> : undefined}
        >
          <ParameterField parameter={parameter} value={values.get(parameter.name)} onChange={setValue(parameter.name)} index={index} />
        </Field>
      ))}
      <ParamField spec={spec.params.find((item) => item.name === "wait")!} value={wait} onChange={(next) => setParams(index, {wait: next}, `perform:${index}:wait`)} read={(param) => readParam(block, param)} command="perform" />
      <div className="flex flex-wrap items-center gap-2">
        <PreviewButton index={index} ms={performance?.length ?? 1000} />
        {performance && onEdit && (
          <Button size="sm" variant="ghost" onClick={() => onEdit(performance.name)}>{t("perform.edit")}</Button>
        )}
      </div>
    </div>
  );
}

/** For the Inspector: the fields a [depth], [camera] or [perform] line shows instead of plain ones. */
export function StageCommandFields({block, index, onEdit}: {block: CommandBlock; index: number; onEdit?: (name: string) => void}) {
  if (block.name === "camera") return <CameraFields block={block} index={index} />;
  if (block.name === "depth") return <DepthFields block={block} index={index} />;
  return <PerformFields block={block} index={index} onEdit={onEdit} />;
}

export const stageCommandNames: ReadonlySet<string> = new Set(["camera", "depth", "perform"]);

/** Advanced arguments of these commands (behind 進階). */
export function stageCommandAdvanced(block: CommandBlock): ParamSpec[] {
  if (block.name === "camera") return cameraAdvanced(block);
  if (block.name === "depth") return commandSpec("depth")!.params.filter((param) => param.name === "image");
  return [];
}
