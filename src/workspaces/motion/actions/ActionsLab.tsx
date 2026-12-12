import * as React from "react";
import {
  Activity, ArrowDown, ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowRightLeft, ArrowUp, ArrowUpFromLine,
  ArrowUpToLine, ChevronDown, ChevronsDown, Feather, Info, Move, MoveHorizontal, MoveVertical, RotateCcw, Square, Wind, Zap,
  type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, valueLabel} from "@/lib/i18n/messages/story";
import {fileUrl} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import {
  actionMatrix, actionPreset, actionPresets, approach, approachSettle, channelValue, expandAction, restPose, returnTrack, sampleAction,
  sampleTween, showFadeRate, sizeUnit, slideOffset, trackDuration, type ActorPose,
} from "@/lib/motion/actions";
import {ease} from "@/lib/motion/easing";
import type {StagePosition} from "@/lib/story/staging";
import {storyArrangeEase, storyArrangeSeconds, storyStageMoveX, storyStagePositionX} from "@/lib/story/sdk/story-stage-placement.js";
import {PositionStrip} from "@/workspaces/story/staging-ui";
import {actLine, moveLine, showLine, type ActTarget} from "@/lib/motion/story-lines";
import {useImageSize} from "@/lib/motion/client";
import {expressionPath, findCharacter} from "@/components/stage/StageView";
import {NumberInput, Picker, SwitchInput} from "@/components/studio/fields";
import {Panel, PanelBody, PanelHeader, Section, Segmented} from "@/components/studio/primitives";
import {
  ControlRow, CurvePlot, EasePicker, ImagePicker, PreviewTransport, StageFrame, StoryLine, useClock, useMotionT, useProjectImages, useResolution,
} from "../shared";
import {useMotionUi} from "../state";
import {Backdrop, Sprite, useBackground} from "../stage-parts";
import {stageScale, stageY} from "@/lib/cast/stage-size";

// The character action playground: every [act] preset replayed with the
// engine's own key expansion and easing, plus [move] and [show]/[hide],
// each producing the Story line that does the same.

interface CharacterChoice {
  alias: string | undefined;
  expression: string | undefined;
  slot: StagePosition;
}

/** Where a named position puts the character's anchor, as the Player does (the SDK's storyStagePositionX). */
function positionX(position: StagePosition, width: number, doc: CharacterInfo["doc"] | undefined): number {
  const anchor = typeof doc?.stage?.anchor === "number" ? doc.stage.anchor : undefined;
  return storyStagePositionX(position, width, anchor === undefined ? {} : {anchor});
}

function useCharacterChoice(): [CharacterChoice, (patch: Partial<CharacterChoice>) => void, CharacterInfo | undefined] {
  const characters = useProject((state) => state.characters);
  const [choice, setChoice] = React.useState<CharacterChoice>({alias: undefined, expression: undefined, slot: "center"});
  const alias = choice.alias ?? characters.find((item) => item.doc)?.alias;
  const character = alias ? findCharacter(characters, alias) : undefined;
  return [{...choice, alias}, (patch) => setChoice((current) => ({...current, ...patch})), character];
}

function CharacterControls({choice, update, character}: {choice: CharacterChoice; update(patch: Partial<CharacterChoice>): void; character: CharacterInfo | undefined}) {
  const t = useMotionT();
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root) ?? "";
  const expressions = character?.doc?.expressions ?? [];
  return (
    <>
      <ControlRow label={t("actions.character")}>
        <Picker
          value={choice.alias}
          options={characters.map((item) => ({value: item.alias, label: item.displayName, detail: item.alias}))}
          placeholder={t("actions.noCharacters")}
          onCommit={(alias) => update({alias, expression: undefined})}
        />
      </ControlRow>
      <ControlRow label={t("actions.expression")}>
        <Picker
          value={choice.expression}
          options={expressions.map((item) => ({
            value: item.aliases[0] ?? item.name,
            label: item.name,
            detail: item.aliases[0],
            icon: item.assetPath ? <img src={fileUrl(`${root}/${item.assetPath}`)} alt="" className="size-5 rounded-[3px] object-contain" /> : undefined,
          }))}
          placeholder={t("actions.defaultExpression")}
          emptyLabel={t("actions.defaultExpression")}
          onCommit={(expression) => update({expression})}
        />
      </ControlRow>
      <ControlRow label={t("actions.position")}>
        <PositionStrip value={choice.slot} allowAuto={false} character={choice.alias} expression={choice.expression}
          onChange={(slot) => slot && update({slot: slot as StagePosition})} />
      </ControlRow>
    </>
  );
}

const presetIcons: Record<string, LucideIcon> = {
  hop: ArrowUp, jump: ArrowUpToLine, startle: Zap, yawn: Wind, bow: ArrowDown, nod: ChevronDown, nods: ChevronsDown, tremble: Activity,
  "shake-head": MoveHorizontal, sway: RotateCcw, float: Feather, wiggle: ArrowLeftRight, dip: ArrowDownToLine, lift: ArrowUpFromLine,
  "nudge-right": ArrowRight, "nudge-left": ArrowLeft, bob: MoveVertical, waver: ArrowRightLeft,
};

function PresetCard({name, active, onClick}: {name: string; active: boolean; onClick(): void}) {
  // The action's words come from the engine's catalog (engine f25faca6), as in the Story editor.
  const ts = useT(story);
  const preset = actionPreset(name)!;
  const track = React.useMemo(() => expandAction({preset: name, loop: 1}), [name]);
  const total = track ? trackDuration(track) : 1;
  const fn = React.useCallback((time: number) => (track ? channelValue(preset, sampleAction(track, time * total).pose) : 0), [track, preset, total]);
  const Icon = presetIcons[name] ?? Move;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex flex-col gap-1 rounded-md p-1.5 text-left ring-1 ring-white/[0.06] transition-colors hover:bg-white/[0.05]",
        active && "bg-blue/12 ring-blue/50",
      )}
    >
      <span className="flex items-center gap-1">
        <Icon className={cn("size-3.5 shrink-0", active ? "text-blue" : "text-muted-foreground")} strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">{valueLabel(ts, name, "@", "act")}</span>
      </span>
      <CurvePlot fn={fn} className="h-5 w-full" samples={40} stroke={active ? "var(--blue)" : "oklch(1 0 0 / 0.4)"} />
      <span className="font-mono text-xs text-faint-foreground">{name}</span>
    </button>
  );
}

type TargetKind = "character" | "bg" | "image";

function ActTab() {
  const t = useMotionT();
  const resolution = useResolution();
  const root = useProject((state) => state.root) ?? "";
  const [choice, update, character] = useCharacterChoice();
  const [bg, setBg, bgOptions] = useBackground();
  const images = useProjectImages();
  const [target, setTarget] = React.useState<TargetKind>("character");
  const [imageLayer, setImageLayer] = React.useState<string | undefined>();
  const [layerName, setLayerName] = React.useState("cg1");
  const [presetName, setPresetName] = React.useState("hop");
  const [size, setSize] = React.useState<number | undefined>();
  const [timeMs, setTimeMs] = React.useState<number | undefined>();
  const [loop, setLoop] = React.useState(1);
  const [easeName, setEase] = React.useState<"" | "linear" | "in" | "out" | "inout">("");
  const [stopped, setStopped] = React.useState<{pose: ActorPose; at: number} | null>(null);
  const preset = actionPreset(presetName)!;
  const track = React.useMemo(() => expandAction({preset: presetName, size: size ?? 0, timeMs: timeMs ?? 0, loop, ease: easeName}), [presetName, size, timeMs, loop, easeName]);
  const total = track ? trackDuration(track) : 0;
  const forever = loop === -1;
  const clockSpan = forever ? Math.max(total * 4, 4) : total + 0.35;
  const clock = useClock(clockSpan, {loop: forever, autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => {
    setStopped(null);
    restart();
  }, [track, restart]);

  let pose: ActorPose = restPose;
  if (track) {
    if (stopped) pose = sampleAction(returnTrack(stopped.pose), clock.elapsed - stopped.at).pose;
    else pose = sampleAction(track, clock.elapsed).pose;
  }

  const bgPath = bgOptions.find((item) => item.value === bg)?.path;
  const spritePath = expressionPath(root, character, choice.expression);
  const imagePath = images.find((item) => item.value === imageLayer)?.path;
  const imageSize = useImageSize(target === "image" ? imagePath : undefined);
  const portrait = target === "character" && spritePath?.endsWith(".pxportrait");

  const actTarget: ActTarget = target === "bg" ? {kind: "bg"} : target === "image" ? {kind: "image", name: layerName || "cg1"} : {kind: "character", alias: choice.alias ?? "alias"};
  const line = actLine(actTarget, presetName, {size, timeMs, loop, ease: easeName});
  const unit = sizeUnit(preset);
  const keyMarks = track ? track.keys.reduce<number[]>((marks, key) => [...marks, (marks[marks.length - 1] ?? 0) + key.duration], []) : [];

  const bgMatrix = target === "bg" ? actionMatrix(pose, resolution.width / 2, resolution.height / 2) : null;
  const imageMatrix = target === "image" && imageSize
    ? actionMatrix(pose, imageSize.width / 2, imageSize.height / 2)
    : null;

  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("actions.tab.act")} subtitle={t("actions.act.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <StageFrame width={resolution.width} height={resolution.height} className="well min-h-0 flex-1 rounded-md">
            {target !== "bg" && <Backdrop path={bgPath} />}
            {bgMatrix && bgPath && (
              <img src={fileUrl(bgPath)} alt="" draggable={false} className="absolute top-0 left-0 max-w-none object-cover"
                style={{width: resolution.width, height: resolution.height, transformOrigin: "0 0", transform: `matrix(${bgMatrix.join(",")})`}} />
            )}
            {target === "character" && (
              <Sprite src={spritePath} doc={character?.doc} x={positionX(choice.slot, resolution.width, character?.doc)} pose={pose} height={resolution.height} />
            )}
            {target === "bg" && (
              <Sprite src={spritePath} doc={character?.doc} x={positionX(choice.slot, resolution.width, character?.doc)} pose={restPose} height={resolution.height} />
            )}
            {imageMatrix && imagePath && imageSize && (
              <img src={fileUrl(imagePath)} alt="" draggable={false} className="absolute max-w-none"
                style={{
                  left: (resolution.width - imageSize.width) / 2,
                  top: (resolution.height - imageSize.height) / 2,
                  width: imageSize.width,
                  height: imageSize.height,
                  transformOrigin: "0 0",
                  transform: `matrix(${imageMatrix.join(",")})`,
                }} />
            )}
          </StageFrame>
          {portrait && <p className="flex items-center gap-1.5 text-sm text-warning"><Info className="size-3" />{t("actions.portraitNote")}</p>}
          <PreviewTransport clock={clock} duration={forever ? clockSpan : total} marks={forever ? [] : keyMarks}>
            {forever && (
              <button
                type="button"
                onClick={() => setStopped({pose, at: clock.elapsed})}
                disabled={!!stopped}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground disabled:opacity-40"
              >
                <Square className="size-3" strokeWidth={1.75} /> {t("actions.stop")}
              </button>
            )}
          </PreviewTransport>
          <div className="well rounded-md px-3 py-2">
            <div className="mb-1 flex items-center justify-between text-xs text-faint-foreground">
              <span>{t(`actions.channel.${preset.channel}` as "actions.channel.x")}</span>
              <span className="font-mono tabular-nums">{t("actions.totalTime", {seconds: forever ? "∞" : total.toFixed(2)})}</span>
            </div>
            <CurvePlot
              fn={(time) => (track ? channelValue(preset, sampleAction(track, time).pose) : 0)}
              from={0}
              to={forever ? clockSpan : Math.max(total, 0.001)}
              playhead={Math.min(clock.elapsed, forever ? clockSpan : total)}
              className="h-12 w-full"
              samples={160}
            />
          </div>
          <StoryLine line={line} />
        </div>
      </Panel>
      <Panel className="w-[17rem] xl:w-[21.25rem] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("actions.target")}>
            <Segmented value={target} className="w-full" options={[
              {value: "character", label: t("actions.target.character")},
              {value: "bg", label: t("actions.target.bg")},
              {value: "image", label: t("actions.target.image")},
            ]} onChange={(value) => setTarget(value as TargetKind)} />
            {target !== "image" && <CharacterControls choice={choice} update={update} character={character} />}
            <ControlRow label={t("actions.background")}>
              <ImagePicker value={bg} options={bgOptions} onCommit={setBg} allowNone />
            </ControlRow>
            {target === "image" && (
              <>
                <ControlRow label={t("actions.image")}>
                  <ImagePicker value={imageLayer} options={images} onCommit={setImageLayer} />
                </ControlRow>
                <ControlRow label={t("actions.layerName")} hint={t("actions.layerNameHint")}>
                  <input value={layerName} onChange={(event) => setLayerName(event.target.value.replace(/\s+/gu, ""))}
                    className="field h-7 w-full rounded-md px-2 font-mono text-sm outline-none" />
                </ControlRow>
              </>
            )}
          </Section>
          <Section title={t("actions.presets")}>
            <div className="grid grid-cols-3 gap-1.5">
              {actionPresets.map((item) => (
                <PresetCard key={item.name} name={item.name} active={presetName === item.name} onClick={() => {
                  if (presetName === item.name) restart();
                  setPresetName(item.name);
                }} />
              ))}
            </div>
          </Section>
          <Section title={t("actions.options")}>
            <ControlRow label={t("actions.size")} hint={t(`actions.sizeHint.${unit === "%" ? "percent" : unit === "°" ? "degrees" : "pixels"}`)}>
              <NumberInput value={size} placeholder={String(Math.abs(preset.size))} min={0} step={1} unit={unit} onCommit={(value) => setSize(value || undefined)} />
            </ControlRow>
            <ControlRow label={t("actions.time")} hint={t("actions.timeHint")}>
              <NumberInput value={timeMs} placeholder={String(preset.timeMs)} min={0} max={600000} step={10} unit="ms" onCommit={(value) => setTimeMs(value || undefined)} />
            </ControlRow>
            <ControlRow label={t("actions.loop")}>
              <div className="flex items-center gap-2">
                <NumberInput value={forever ? undefined : loop} placeholder={forever ? "∞" : "1"} min={1} max={1000} step={1} onCommit={(value) => setLoop(value ? Math.round(value) : 1)} className="w-24" />
                <SwitchInput value={forever} onCommit={(value) => setLoop(value ? -1 : 1)} label={t("actions.forever")} />
              </div>
            </ControlRow>
            <ControlRow label={t("actions.ease")}>
              <Segmented size="xs" value={easeName} className="w-full" options={[
                {value: "", label: t("actions.ease.default")}, {value: "linear", label: "linear"}, {value: "in", label: "in"},
                {value: "out", label: "out"}, {value: "inout", label: "inout"},
              ]} onChange={(value) => setEase(value as typeof easeName)} />
            </ControlRow>
            <p className="text-xs leading-snug text-faint-foreground">{t("actions.optionsHint", {ease: preset.ease || "outQuad / inQuad"})}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

function MoveTab() {
  const t = useMotionT();
  const resolution = useResolution();
  const root = useProject((state) => state.root) ?? "";
  const [choice, update, character] = useCharacterChoice();
  const [bg, setBg, bgOptions] = useBackground();
  const [to, setTo] = React.useState<StagePosition>("right");
  const [x, setX] = React.useState<number | undefined>();
  const [y, setY] = React.useState<number | undefined>();
  const [scale, setScale] = React.useState<number | undefined>();
  const [rotate, setRotate] = React.useState<number | undefined>();
  const [durationMs, setDuration] = React.useState(600);
  const [easeName, setEase] = React.useState("outCubic");
  const [wait, setWait] = React.useState(false);
  const tweened = x !== undefined || y !== undefined || scale !== undefined || rotate !== undefined;
  const moves = to !== choice.slot;
  const span = (moves || tweened ? durationMs / 1000 : 0) + 0.4;
  const clock = useClock(span, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [to, x, y, scale, rotate, durationMs, easeName, choice.slot, restart]);
  const elapsed = clock.elapsed;
  // A move to a position eases over the [move]'s duration, as the Player's StartMove (the SDK's storyStageMoveX).
  const fromX = positionX(choice.slot, resolution.width, character?.doc);
  const toX = positionX(to, resolution.width, character?.doc);
  const slotX = storyStageMoveX(fromX, toX, elapsed, durationMs / 1000, easeName);
  const offX = x === undefined ? 0 : sampleTween(0, x, durationMs, easeName, elapsed);
  // A move starts from the character's own stage size and offset.
  const baseScale = stageScale(character?.doc);
  const baseY = stageY(character?.doc);
  const offY = y === undefined ? baseY : sampleTween(baseY, y, durationMs, easeName, elapsed);
  const sc = scale === undefined ? baseScale : sampleTween(baseScale, scale, durationMs, easeName, elapsed);
  const rot = rotate === undefined ? 0 : sampleTween(0, rotate, durationMs, easeName, elapsed);
  const bgPath = bgOptions.find((item) => item.value === bg)?.path;
  const spritePath = expressionPath(root, character, choice.expression);
  const line = moveLine(choice.alias ?? "alias", {position: moves ? to : undefined, x, y, scale, rotate, durationMs, ease: easeName, wait});

  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("actions.tab.move")} subtitle={t("actions.move.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <StageFrame width={resolution.width} height={resolution.height} className="well min-h-0 flex-1 rounded-md">
            <Backdrop path={bgPath} />
            <Sprite src={spritePath} doc={character?.doc} x={slotX + offX} offsetY={offY} scale={sc} rotate={rot} pose={restPose} height={resolution.height} />
          </StageFrame>
          <PreviewTransport clock={clock} duration={span} />
          <div className="well rounded-md px-3 py-2">
            <p className="mb-1 text-xs text-faint-foreground">{t("actions.move.tweenCurve", {ease: easeName})}</p>
            <CurvePlot fn={(time) => ease(easeName, time)} playhead={Math.min(1, elapsed / Math.max(0.001, durationMs / 1000))} className="h-12 w-full" />
          </div>
          <StoryLine line={line} />
        </div>
      </Panel>
      <Panel className="w-[17rem] xl:w-[21.25rem] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("actions.target")}>
            <CharacterControls choice={choice} update={update} character={character} />
            <ControlRow label={t("actions.background")}>
              <ImagePicker value={bg} options={bgOptions} onCommit={setBg} allowNone />
            </ControlRow>
          </Section>
          <Section title={t("actions.move.to")}>
            <ControlRow label={t("actions.position")}>
              <PositionStrip value={to} allowAuto={false} character={choice.alias} expression={choice.expression}
                onChange={(slot) => slot && setTo(slot as StagePosition)} />
            </ControlRow>
            <p className="text-xs leading-snug text-faint-foreground">{t("actions.move.slotHint")}</p>
          </Section>
          <Section title={t("actions.move.tween")}>
            <ControlRow label="x"><NumberInput value={x} unit="px" onCommit={setX} placeholder="—" /></ControlRow>
            <ControlRow label="y"><NumberInput value={y} unit="px" onCommit={setY} placeholder="—" /></ControlRow>
            <ControlRow label="scale"><NumberInput value={scale} step={0.05} min={0.01} onCommit={setScale} placeholder="—" /></ControlRow>
            <ControlRow label="rotate"><NumberInput value={rotate} unit="°" onCommit={setRotate} placeholder="—" /></ControlRow>
            <ControlRow label={t("actions.duration")}><NumberInput value={durationMs} min={0} step={50} unit="ms" onCommit={(value) => setDuration(value ?? 600)} /></ControlRow>
            <ControlRow label={t("actions.ease")}><EasePicker value={easeName} onCommit={(value) => setEase(value ?? "outCubic")} /></ControlRow>
            <ControlRow label={t("actions.wait")}><SwitchInput value={wait} onCommit={setWait} /></ControlRow>
            <p className="text-xs leading-snug text-faint-foreground">{t("actions.move.tweenHint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

function ShowTab() {
  const t = useMotionT();
  const resolution = useResolution();
  const root = useProject((state) => state.root) ?? "";
  const [choice, update, character] = useCharacterChoice();
  const [bg, setBg, bgOptions] = useBackground();
  const [mode, setMode] = React.useState<"show" | "hide">("show");
  const [transition, setTransition] = React.useState(true);
  const span = transition ? approachSettle(showFadeRate) + 0.4 : 0.6;
  const clock = useClock(span, {autoplay: true});
  const restart = clock.restart;
  React.useEffect(() => restart(), [mode, transition, choice.slot, restart]);
  const elapsed = clock.elapsed;
  const slotX = positionX(choice.slot, resolution.width, character?.doc);
  const alpha = !transition ? (mode === "show" ? 1 : elapsed > 0.05 ? 0 : 1) : mode === "show" ? approach(0, 1, showFadeRate, elapsed) : approach(1, 0, showFadeRate, elapsed);
  // A newcomer slides in from 40 px to the right over 0.3 s (the Player's Show: StartMove, outCubic).
  const x = mode === "show" && transition ? storyStageMoveX(slotX + slideOffset, slotX, elapsed, storyArrangeSeconds, storyArrangeEase) : slotX;
  const bgPath = bgOptions.find((item) => item.value === bg)?.path;
  const spritePath = expressionPath(root, character, choice.expression);
  const line = mode === "show"
    ? showLine(choice.alias ?? "alias", choice.expression, choice.slot, transition)
    : `[hide ${choice.alias ?? "alias"}${transition ? "" : " transition=none"}]`;
  return (
    <>
      <Panel className="min-w-0 flex-1">
        <PanelHeader title={t("actions.tab.show")} subtitle={t("actions.show.subtitle")} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <StageFrame width={resolution.width} height={resolution.height} className="well min-h-0 flex-1 rounded-md">
            <Backdrop path={bgPath} />
            <Sprite src={spritePath} doc={character?.doc} x={x} alpha={alpha} pose={restPose} height={resolution.height} />
          </StageFrame>
          <PreviewTransport clock={clock} duration={span} />
          <StoryLine line={line} />
        </div>
      </Panel>
      <Panel className="w-[17rem] xl:w-[21.25rem] shrink-0">
        <PanelHeader title={t("actions.controls")} />
        <PanelBody>
          <Section title={t("actions.target")}>
            <CharacterControls choice={choice} update={update} character={character} />
            <ControlRow label={t("actions.background")}>
              <ImagePicker value={bg} options={bgOptions} onCommit={setBg} allowNone />
            </ControlRow>
          </Section>
          <Section title={t("actions.show.mode")}>
            <Segmented value={mode} className="w-full" options={[{value: "show", label: "[show]"}, {value: "hide", label: "[hide]"}]} onChange={(value) => setMode(value as "show" | "hide")} />
            <ControlRow label={t("actions.show.transition")}><SwitchInput value={transition} onCommit={setTransition} /></ControlRow>
            <p className="text-xs leading-snug text-faint-foreground">{t("actions.show.hint")}</p>
          </Section>
        </PanelBody>
      </Panel>
    </>
  );
}

export default function ActionsLab() {
  const tab = useMotionUi((state) => state.actionsTab);
  const characters = useProject((state) => state.characters);
  const t = useMotionT();
  if (characters.length === 0 && tab !== "act") {
    return <Panel className="flex-1 items-center justify-center p-8 text-center text-xs text-faint-foreground">{t("actions.noCharactersHint")}</Panel>;
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2">
      {tab === "act" && <ActTab />}
      {tab === "move" && <MoveTab />}
      {tab === "show" && <ShowTab />}
    </div>
  );
}
