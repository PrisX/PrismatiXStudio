import type {ReactNode} from "react";
import {
  ArrowRight, Blend, Columns3, Eye, EyeOff, FileText, Hash, Lock, Repeat, Sparkles, Volume2, Waves,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {expressionLabel, paramLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {useNav} from "@/lib/nav";
import {decodeValue, positionals} from "@/lib/story/args";
import {commandSpec} from "@/lib/story/catalog";
import {readParam, readResult, unknownArgs} from "@/lib/story/edit";
import type {CommandBlock} from "@/lib/story/model";
import {AssetThumb, AudioButton, Avatar, Chip, ExpressionThumb, Swatch, TimingBar, unquote, useCharacter} from "./media";
import {PositionGlyph9, transitionLabel} from "./staging-ui";
import {DressingSwatch, particleIcons} from "./dressing-ui";
import {builtinRuleNames, durationMs, trackWords} from "@/lib/story/staging";
import {revealLabel} from "./controller";
import {Flagged} from "./problems";
import {readCall} from "@/lib/story/scope";
import {fileStem, shownValue} from "@/lib/story/value";
import {fieldReference} from "@/lib/story/macro-rows";
import {FieldReference} from "./macro-fields";
import {mapOpenCommand} from "@/lib/story/map-choice";
import type {PackDataSource} from "@/lib/packs/declarations";
import {useParameterOptions} from "@/lib/extensions/options";
import {MapOpenSummary} from "./MapPlaces";
import {ChangeSummary, ConditionWords, DeclarationSummary} from "./VariableFields";
import {readCondition} from "@/lib/variables/conditions";
import {useLocale} from "@/lib/i18n";
import {cameraMoveDefaultMs, depthNames, depthValue, isCameraMove} from "@/lib/story/camera-depth";
import {formatMs, performanceLabel} from "@/lib/story/performances";
import {performValues, usePerformanceChoices} from "./StageFields";

// One line that says what a command does, with pictures: thumbnails for
// images, a play button for sounds, bars for timings, swatches for colours.
// A value a problem points at (an unknown asset, label or variable) is
// underlined where it is shown (Flagged).

function Name({children, mono = true, className}: {children: ReactNode; mono?: boolean; className?: string}) {
  return <span className={cn("min-w-0 truncate text-xs text-foreground/90", mono && "font-mono", className)}>{children}</span>;
}

/** How a change appears, when it is not the command's own dissolve: its name, and whether the story waits for it. */
function TransitionChip({style, block}: {style: string | undefined; block?: CommandBlock}) {
  const t = useT(story);
  if (style === undefined || style === "dissolve") return null;
  const rule = block ? readParam(block, "rule") : undefined;
  return (
    <Flagged value={style}>
      <Chip className="text-cat-effect">
        <Blend className="size-3" strokeWidth={1.75} />
        {transitionLabel(t, style)}
        {rule && <span className="text-faint-foreground">· {builtinRuleLabel(t, rule)}</span>}
      </Chip>
    </Flagged>
  );
}

function builtinRuleLabel(t: ReturnType<typeof useT<StoryKey>>, rule: string): string {
  return (builtinRuleNames as readonly string[]).includes(rule) ? t(`rule.${rule}` as StoryKey) : rule;
}

/** `[bgm opening then theme]`: each track with its play button, joined by an arrow. */
function Tracks({block, category}: {block: CommandBlock; category: "bgm"}) {
  const tracks = trackWords(block.args);
  return (
    <>
      {tracks.map((track, at) => (
        <span key={at} className="inline-flex min-w-0 items-center gap-1.5">
          {at > 0 && <ArrowRight className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} />}
          <AudioButton category={category} name={track} />
          <Flagged value={track}><Name>{track}</Name></Flagged>
        </span>
      ))}
    </>
  );
}

/** [depth]/[camera]/[perform]'s who: a character by name, the background or particles by their word, a distance by its word. */
function WhoRef({who, bare = false}: {who: string | undefined; bare?: boolean}) {
  const t = useT(story);
  if (who === undefined) return null;
  if (["bg", "particles", "particles-front", "particles-back"].includes(who)) return bare ? <>{valueLabel(t, who)}</> : <Chip>{valueLabel(t, who)}</Chip>;
  if (depthValue(who) !== undefined) return <>{depthWord(t, who)}</>;
  return <CharacterRef alias={who} />;
}

function depthWord(t: ReturnType<typeof useT<StoryKey>>, value: string): string {
  return Object.hasOwn(depthNames, value) ? valueLabel(t, value, "depth", "value") : value;
}

/** [perform]: the performance by its name in the UI language, and who it is about. */
function PerformSummary({block}: {block: CommandBlock}) {
  const locale = useLocale((state) => state.locale);
  const performances = usePerformanceChoices();
  const name = readParam(block, "name");
  const performance = performances.find((item) => item.name === name?.toLowerCase());
  const values = performValues(block, performance);
  const who = performance?.parameters.find((parameter) => parameter.kind === "who");
  return (
    <>
      <Chip className="text-cat-stage"><Sparkles className="size-3" strokeWidth={1.75} />{performance ? performanceLabel(performance, locale) : name ?? "—"}</Chip>
      {who && values.get(who.name) && <WhoRef who={values.get(who.name)} />}
      {performance && performance.length > 0 && <TimingBar value={`${performance.length}ms`} tone="bg-cat-stage" />}
    </>
  );
}

function CharacterRef({alias, expression, position}: {alias: string | undefined; expression?: string; position?: string}) {
  const character = useCharacter(alias);
  const t = useT(story);
  if (!alias) return null;
  if (alias === "all") return <Chip>{t("block.all")}</Chip>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar name={alias} size={18} />
      <Flagged value={alias}><span className="truncate text-sm text-foreground/90" style={{color: nameColorOf(character?.doc)}}>{character?.displayName ?? unquote(alias)}</span></Flagged>
      {expression && (
        <span className="inline-flex items-center gap-1">
          {!fieldReference(expression) && <ExpressionThumb character={character} expression={expression} size={20} />}
          <Flagged value={expression}><span className="text-sm text-muted-foreground" title={expression}>{expressionLabel(t, expression)}</span></Flagged>
        </span>
      )}
      {position && (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          {!fieldReference(position) && <PositionGlyph9 value={position} />}
          <Flagged value={position}><span className="text-sm">{valueLabel(t, position.toLowerCase() === "centre" ? "center" : position.toLowerCase())}</span></Flagged>
        </span>
      )}
    </span>
  );
}

export function TargetChip({label, scene}: {label?: string; scene?: string}) {
  const t = useT(story);
  const scenes = useProject((state) => state.scenes);
  const sceneInfo = scene && scene !== "next" ? scenes.find((item) => item.id === scene) : undefined;
  if (!label && !scene) return <Chip className="text-danger/80">{t("block.noTarget")}</Chip>;
  return (
    <button
      type="button"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (scene && sceneInfo) useNav.getState().show({workspace: "story", path: sceneInfo.path, label});
        else if (label && !scene) revealLabel(label);
      }}
      className="inline-flex h-5 min-w-0 items-center gap-1 rounded-[5px] bg-cat-flow/10 px-1.5 text-sm text-cat-flow transition-colors hover:bg-cat-flow/20"
    >
      {scene && (
        <>
          <FileText className="size-3 shrink-0" strokeWidth={1.75} />
          <span className="truncate">{scene === "next" ? t("block.nextScene") : sceneInfo?.title ?? scene}</span>
        </>
      )}
      {scene && label && <ArrowRight className="size-2.5 shrink-0 opacity-60" />}
      {label && (
        <>
          <Hash className="size-3 shrink-0" strokeWidth={1.75} />
          <span className="truncate font-mono">{label}</span>
        </>
      )}
    </button>
  );
}

/** Colours the parts of a condition so it reads at a glance. */
export function ConditionText({value}: {value: string | undefined}) {
  if (!value) return <span className="text-xs text-faint-foreground">—</span>;
  // A condition the menus can show reads in words: 背包 包含 筆記本 而且 學力 至少 3.
  const words = <ConditionWords value={value} />;
  if (readCondition(value)?.clauses.length) return words;
  const parts = value.split(/(\s*(?:==|!=|>=|<=|&&|\|\||>|<|!)\s*|\s+(?:and|or|not)\s+)/u);
  return (
    <span className="min-w-0 truncate font-mono text-xs">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="text-cat-flow">{part}</span>
        ) : /^-?\d+(\.\d+)?$|^(true|false)$|^".*"$/u.test(part.trim()) ? (
          <span key={index} className="text-cat-audio">{part}</span>
        ) : (
          <Flagged key={index} value={part.trim()}><span className="text-foreground/90">{part}</span></Flagged>
        ))}
    </span>
  );
}

function ExtraArgs({block}: {block: CommandBlock}) {
  const extra = unknownArgs(block);
  if (extra.length === 0) return null;
  return (
    <>
      {extra.slice(0, 4).map((arg, index) => (
        <Flagged key={index} value={arg.raw} also={arg.name}><Chip mono className="text-faint-foreground">{arg.name ? `${arg.name}=${arg.raw}` : arg.raw}</Chip></Flagged>
      ))}
      {extra.length > 4 && <Chip>+{extra.length - 4}</Chip>}
    </>
  );
}

function AudioLine({block, category}: {block: CommandBlock; category: "bgm" | "se" | "voice" | "ambience"}) {
  const read = (name: string) => readParam(block, name);
  const asset = read("asset");
  const volume = read("volume");
  return (
    <>
      {category === "bgm" ? <Tracks block={block} category="bgm" /> : (
        <>
          <AudioButton category={category} name={asset} />
          <Flagged value={asset}><Name>{asset ?? "—"}</Name></Flagged>
        </>
      )}
      {read("fade") && <TimingBar value={read("fade")} tone="bg-cat-audio" />}
      {volume && <Chip><Volume2 className="size-3" strokeWidth={1.75} />{volume}%</Chip>}
      {read("loop") === "true" && category !== "bgm" && <Repeat className="size-3 text-muted-foreground" strokeWidth={1.75} />}
      {read("loop") === "false" && category === "bgm" && <Chip>loop=false</Chip>}
      {read("channel") && <Chip mono>ch {read("channel")}</Chip>}
      {(read("loop-start") || read("loop-end")) && <Chip><Repeat className="size-3" strokeWidth={1.75} />{read("loop-start") ?? "0"}–{read("loop-end") ?? "∎"}</Chip>}
    </>
  );
}

export function CommandSummary({block, expressionChange = false}: {block: CommandBlock; /** A [show] that only changes the face of someone on stage (換表情): it keeps its place. */ expressionChange?: boolean}) {
  const t = useT(story);
  const read = (name: string) => readParam(block, name);
  const spec = commandSpec(block.name);
  let body: ReactNode = null;

  switch (block.name) {
    case "bg":
      body = (
        <>
          <AssetThumb category="bg" name={read("asset")} className="h-6 w-10" />
          <Flagged value={read("asset")}><Name>{read("asset") ?? "—"}</Name></Flagged>
          {read("duration") && <Flagged value={read("duration")}><TimingBar value={read("duration")} tone="bg-cat-stage" /></Flagged>}
          <TransitionChip style={read("transition")} block={block} />
        </>
      );
      break;
    case "image":
      body = (
        <>
          <Chip mono>{read("name")}</Chip>
          <AssetThumb category="bg" name={read("asset")} className="h-6 w-10" />
          <Flagged value={read("asset")}><Name>{read("asset") ?? "—"}</Name></Flagged>
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-stage" />}
          {read("z") && <Chip mono>z {read("z")}</Chip>}
        </>
      );
      break;
    case "image.hide":
      body = (
        <>
          <Chip mono>{read("name") === "all" ? t("block.all") : read("name")}</Chip>
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-stage" />}
        </>
      );
      break;
    case "show":
      body = (
        <>
          <CharacterRef alias={read("character")} expression={read("expression")} position={read("position")} />
          {/* No position: the character shares the stage with the others (自動排列). */}
          {!read("position") && !expressionChange && !block.args.some((arg) => fieldReference(arg.raw)) && <Chip className="text-faint-foreground"><Columns3 className="size-3" strokeWidth={1.75} />{t("stage.auto")}</Chip>}
          <TransitionChip style={read("transition")} block={block} />
        </>
      );
      break;
    case "arrange":
      body = <Chip>{t(read("mode") === "off" ? "stage.arrangeOff" : "stage.arrangeOn")}</Chip>;
      break;
    case "hide": {
      const image = block.args.find((arg) => arg.name === "image");
      body = image ? <Chip mono>{decodeValue(image.raw)}</Chip> : <CharacterRef alias={read("character")} />;
      body = <>{body}<TransitionChip style={read("transition")} block={block} /></>;
      break;
    }
    case "move":
      body = (
        <>
          <CharacterRef alias={read("character")} position={read("position")} />
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-stage" />}
          {read("ease") && <Chip mono>{read("ease")}</Chip>}
        </>
      );
      break;
    case "face":
      body = <><CharacterRef alias={read("character")} expression={read("face")} />{read("transition") !== "auto" && <TransitionChip style={read("transition")} block={block} />}</>;
      break;
    case "act":
      body = (
        <>
          {block.args.some((arg) => arg.name === "image") ? <Chip mono>{read("image")}</Chip> : <CharacterRef alias={read("character")} />}
          <Chip className="text-cat-stage">{read("preset") ?? "—"}</Chip>
          {read("time") && <TimingBar value={read("time")} tone="bg-cat-stage" />}
          {read("loop") && <Chip><Repeat className="size-3" strokeWidth={1.75} />{read("loop") === "-1" ? "∞" : read("loop")}</Chip>}
        </>
      );
      break;
    case "depth":
      body = (
        <>
          <WhoRef who={read("target") ?? read("image")} />
          {read("value") !== undefined && <Chip className="text-cat-stage">{depthWord(t, read("value")!)}</Chip>}
          {read("duration") && durationMs(read("duration")!) !== 0 && <TimingBar value={read("duration")} tone="bg-cat-stage" />}
        </>
      );
      break;
    case "perform":
      body = <PerformSummary block={block} />;
      break;
    case "camera": {
      const value = read("value");
      const move = read("move");
      if (isCameraMove(move)) {
        body = (
          <>
            <Chip className="text-cat-stage">{valueLabel(t, move, "camera", "move")}</Chip>
            {(read("target") ?? read("image")) && <WhoRef who={read("target") ?? read("image")} />}
            {read("amount") !== undefined && <Chip mono>×{read("amount")}</Chip>}
            <TimingBar value={read("duration") ?? formatMs(cameraMoveDefaultMs(move))} tone="bg-cat-stage" />
          </>
        );
        break;
      }
      body = (
        <>
          {value && <Chip mono>{value}</Chip>}
          {read("rotate") !== undefined && <Chip mono>{read("rotate")}°</Chip>}
          {read("focus") !== undefined && <Chip><span className="text-faint-foreground">{paramLabel(t, "focus", "camera")}</span><WhoRef who={read("focus")} bare /></Chip>}
          {read("blur") !== undefined && <Chip><span className="text-faint-foreground">{paramLabel(t, "blur", "camera")}</span>{read("blur")}</Chip>}
          {read("sway") !== undefined && <Chip><span className="text-faint-foreground">{paramLabel(t, "sway", "camera")}</span>{read("sway")}</Chip>}
          {read("x") !== undefined && <Chip mono>x {read("x")}</Chip>}
          {read("y") !== undefined && <Chip mono>y {read("y")}</Chip>}
          {read("zoom") !== undefined && <Chip mono>×{read("zoom")}</Chip>}
          <TimingBar value={read("duration") ?? "600ms"} tone="bg-cat-stage" />
          {read("ease") && <Chip mono>{read("ease")}</Chip>}
        </>
      );
      break;
    }
    case "bgm":
    case "se":
    case "voice":
    case "ambience":
      body = <AudioLine block={block} category={block.name} />;
      break;
    case "bgm.queue":
      body = <><Tracks block={block} category="bgm" />{read("loop") === "false" && <Chip>{t("music.once")}</Chip>}</>;
      break;
    case "bgm.next":
      body = read("fade") ? <TimingBar value={read("fade")} tone="bg-cat-audio" /> : null;
      break;
    case "bgm.stop":
    case "ambience.stop":
    case "se.stop":
      body = (
        <>
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-audio" />}
          {read("channel") && <Chip mono>ch {read("channel")}</Chip>}
        </>
      );
      break;
    case "call": {
      // The subroutine, the values it gets and where its result goes, without the line's syntax.
      const call = readCall(block.args);
      body = (
        <>
          <Flagged value={call.target} also={call.scene}><TargetChip label={call.target} scene={call.scene} /></Flagged>
          {call.args.map((arg) => <Chip key={arg.name}><span className="text-faint-foreground">{arg.name}</span>{shownValue(arg.raw)}</Chip>)}
          {call.result && <><span className="text-faint-foreground">→</span><Chip>{call.result}</Chip></>}
        </>
      );
      return <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">{body}</span>;
    }
    case "return":
      // A calculation is written with spaces: shown whole.
      body = block.args.length > 0 ? <Chip>{shownValue(block.args.map((arg) => (arg.name ? `${arg.name}=${arg.raw}` : arg.raw)).join(" "))}</Chip> : null;
      return <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">{body}</span>;
    case "for": {
      const words = block.args.filter((arg) => !arg.name).map((arg) => arg.raw);
      const at = words.indexOf("in");
      body = at > 0 ? <><Chip>{words[at - 1]}</Chip><span className="text-faint-foreground">←</span><Chip>{words.slice(at + 1).join(" ")}</Chip></> : <Chip>{words.join(" ")}</Chip>;
      return <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">{body}</span>;
    }
    case "jump": {
      const scene = block.args.find((arg) => arg.name === "scene");
      body = (
        <Flagged value={read("target")} also={scene ? decodeValue(scene.raw) : undefined}>
          <TargetChip label={read("target")} scene={scene ? decodeValue(scene.raw) : undefined} />
        </Flagged>
      );
      break;
    }
    case "if":
    case "elseif":
    case "while":
      body = <ConditionText value={read("condition")} />;
      break;
    case "chapter":
      body = <span className="truncate text-sm font-medium text-foreground">{read("title")}</span>;
      break;
    case "wait":
      // Without a time it waits for a click.
      body = read("duration") ? <TimingBar value={read("duration")} tone="bg-cat-flow" /> : <Chip>{t("c.waitClick")}</Chip>;
      break;
    case "transition":
    case "transition.default":
      body = (
        <>
          {read("effect") ? <Chip mono>{read("effect")}</Chip> : <Chip className="text-cat-effect"><Blend className="size-3" strokeWidth={1.75} />{transitionLabel(t, read("style") ?? "dissolve")}
            {read("rule") && <span className="text-faint-foreground">· {builtinRuleLabel(t, read("rule")!)}</span>}</Chip>}
          {(block.name === "transition" || read("duration")) && <TimingBar value={read("duration") ?? "500ms"} tone="bg-cat-effect" />}
          {read("wait") === "false" && <Chip>{t("block.noWait")}</Chip>}
        </>
      );
      break;
    case "shake":
      body = (
        <>
          <Waves className="size-3.5 text-cat-effect" strokeWidth={1.75} />
          <TimingBar value={read("duration")} tone="bg-cat-effect" />
          {read("amplitude") && <Chip mono>{read("amplitude")}px</Chip>}
          {read("target") && <Chip>{valueLabel(t, read("target")!)}</Chip>}
          {read("dir") && <Chip>{valueLabel(t, read("dir")!)}</Chip>}
        </>
      );
      break;
    case "flash":
      body = (
        <>
          <Swatch color={read("color") ?? "#FFFFFF"} />
          <Name>{read("color") ?? "#FFFFFF"}</Name>
          {read("alpha") && <Chip mono>α {read("alpha")}</Chip>}
          <TimingBar value={read("duration") ?? "200ms"} tone="bg-cat-effect" />
          {read("loop") && <Chip>×{read("loop")}</Chip>}
        </>
      );
      break;
    case "tone": {
      const mode = read("mode");
      const color = read("color");
      body = (
        <>
          <DressingSwatch kind="tone" value={mode} color={color} className="h-4 w-7 shrink-0" />
          {mode !== undefined || color === undefined
            ? <Flagged value={mode}><span className="text-sm text-foreground/90">{mode ? valueLabel(t, mode) : "—"}</span></Flagged>
            : <Name>{color}</Name>}
          {read("amount") && <Chip mono>{read("amount")}</Chip>}
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-effect" />}
        </>
      );
      break;
    }
    case "particles": {
      const kind = read("kind");
      const Icon = kind ? particleIcons[kind] : undefined;
      body = (
        <>
          {Icon && <Icon className="size-3.5 shrink-0 text-cat-effect" strokeWidth={1.75} />}
          <Flagged value={kind}><span className="text-sm text-foreground/90">{kind ? valueLabel(t, kind) : "—"}</span></Flagged>
          {read("amount") && <Chip>{valueLabel(t, read("amount")!, "particles", "amount")}</Chip>}
          {read("wind") && read("wind") !== "0" && <Chip mono>{Number(read("wind")) < 0 ? "←" : "→"} {Math.abs(Number(read("wind")))}</Chip>}
          {read("layer") && <Chip>{valueLabel(t, read("layer")!, "particles", "layer")}</Chip>}
        </>
      );
      break;
    }
    case "mask": {
      const kind = read("kind");
      const image = read("image");
      body = image !== undefined && kind === undefined ? (
        <>
          <AssetThumb category="bg" name={image} className="h-5 w-8" />
          <Flagged value={image}><Name>{image}</Name></Flagged>
          {read("amount") && <Chip mono>{read("amount")}</Chip>}
        </>
      ) : (
        <>
          <DressingSwatch kind="mask" value={kind} className="h-4 w-7 shrink-0" />
          <Flagged value={kind}><span className="text-sm text-foreground/90">{kind ? valueLabel(t, kind) : "—"}</span></Flagged>
          {read("amount") && <Chip mono>{read("amount")}</Chip>}
        </>
      );
      break;
    }
    case "letterbox":
    case "curtain": {
      const mode = read("mode");
      body = (
        <>
          <Flagged value={mode}><span className="text-sm text-foreground/90">{mode ? valueLabel(t, mode) : "—"}</span></Flagged>
          {read("color") && <><Swatch color={`#${read("color")!.replace(/^#/u, "")}`} /><Name>{read("color")}</Name></>}
          {read("size") && <Chip mono>{read("size")}</Chip>}
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-effect" />}
        </>
      );
      break;
    }
    case "caption": {
      const text = read("text");
      body = text === "none" ? <span className="text-sm text-foreground/90">{valueLabel(t, "none")}</span> : (
        <>
          {/* In a custom command's definition the words can be one of its fields (`%說明`): its chip. */}
          {fieldReference(text) ? <FieldReference name={fieldReference(text)!} /> : <span className="min-w-0 truncate text-sm text-foreground/90">「{text ?? "—"}」</span>}
          {read("style") && <Chip>{valueLabel(t, read("style")!)}</Chip>}
          {read("at") && <Chip>{valueLabel(t, read("at")!)}</Chip>}
        </>
      );
      break;
    }
    case "notice": {
      // 顯示提示: its words, and how long it stays when not the usual 2.5 seconds.
      const text = read("text");
      body = (
        <>
          <span className="min-w-0 truncate text-sm text-foreground/90">「{text ?? "—"}」</span>
          {read("duration") && <TimingBar value={read("duration")} tone="bg-cat-system" />}
        </>
      );
      break;
    }
    case "direction": {
      const mode = read("mode");
      const parts = (["focus", "camera", "motion"] as const).filter((part) => read(part) !== undefined);
      body = (
        <>
          {mode && <Flagged value={mode}><span className="text-sm text-foreground/90">{valueLabel(t, mode)}</span></Flagged>}
          {parts.map((part) => <Chip key={part}>{paramLabel(t, part, "direction")} {valueLabel(t, read(part)!)}</Chip>)}
        </>
      );
      break;
    }
    case "motion":
    case "timeline":
    case "effect":
    case "video": {
      const value = read(block.name === "timeline" ? "timeline" : block.name === "effect" ? "value" : "asset");
      body = (
        <>
          <Flagged value={value}><Name>{value ?? "—"}</Name></Flagged>
          {read("await") === "true" && <Chip>{t("block.wait")}</Chip>}
          {read("speed") && <Chip mono>×{read("speed")}</Chip>}
        </>
      );
      break;
    }
    case "var":
      body = <DeclarationSummary block={block} />;
      break;
    case "set":
    case "add":
    case "list.add":
    case "list.remove":
    case "list.clear":
      // In words (VariableFields.tsx): 學力 加 1, 背包 加入 麵包屑; a calculation as written.
      body = <ChangeSummary block={block} />;
      break;
    case "input":
      body = (
        <>
          <Flagged value={read("var")}><span className="font-mono text-xs text-cat-system">{read("var")}</span></Flagged>
          {read("prompt") && <span className="truncate text-sm text-muted-foreground">“{read("prompt")}”</span>}
        </>
      );
      break;
    case "hud": {
      const visible = (read("visible") ?? positionals(block.args)[0]?.raw) !== "false";
      body = (
        <>
          {visible ? <Eye className="size-3.5 text-cat-system" strokeWidth={1.75} /> : <EyeOff className="size-3.5 text-cat-system" strokeWidth={1.75} />}
          <span className="text-sm text-foreground/90">{t(visible ? "block.on" : "block.off")}</span>
          {read("time") && <TimingBar value={read("time")} tone="bg-cat-system" />}
        </>
      );
      break;
    }
    case "ui":
      body = (
        <>
          <Chip mono className="text-cat-system">{read("route")}</Chip>
          {read("operation") && <Chip>{valueLabel(t, read("operation")!)}</Chip>}
        </>
      );
      break;
    case "auto":
      body = (
        <>
          <span className="text-sm text-foreground/90">{valueLabel(t, read("mode") ?? "on")}</span>
          {read("speed") && <Chip mono>{read("speed")}ms</Chip>}
          {read("wait") && <TimingBar value={read("wait")} tone="bg-cat-system" />}
          {read("lock") === "true" && <Lock className="size-3 text-muted-foreground" strokeWidth={1.75} />}
        </>
      );
      break;
    case "unlock":
      body = <><Chip mono>{read("kind")}</Chip><Name>{read("id")}</Name></>;
      break;
    case "id":
      body = <Name className="text-faint-foreground">{read("value")}</Name>;
      break;
    default:
      // A custom command: each value as its picker shows it (a character's face, a position's label, a sound's play button).
      if (spec?.macro) {
        body = (
          <>
            {spec.params.map((param) => {
              const value = read(param.name);
              if (value === undefined) return null;
              const kind = param.kind;
              if (kind.type === "character") return <CharacterRef key={param.name} alias={value} />;
              if (kind.type === "position") return <Chip key={param.name}><PositionGlyph9 value={value} />{valueLabel(t, value)}</Chip>;
              if (kind.type === "transition") return <TransitionChip key={param.name} style={value} />;
              if (kind.type === "asset" && (kind.category === "bgm" || kind.category === "se" || kind.category === "voice" || kind.category === "ambience"))
                return <span key={param.name} className="inline-flex items-center gap-1"><AudioButton category={kind.category} name={value} /><Flagged value={value}><Name>{value}</Name></Flagged></span>;
              if (kind.type === "asset") return <span key={param.name} className="inline-flex items-center gap-1"><AssetThumb category={kind.category} name={value} className="h-5 w-8" /><Flagged value={value}><Name>{value}</Name></Flagged></span>;
              if (kind.type === "boolean") return <Chip key={param.name}><span className="text-faint-foreground">{param.name}</span>{valueLabel(t, value)}</Chip>;
              return <Flagged key={param.name} value={value}><Chip><span className="text-faint-foreground">{param.name}</span>{value}</Chip></Flagged>;
            })}
          </>
        );
        break;
      }
      // An extension's command: each value under its field's name in this language; Map select's [map.open] shows its map.
      if (spec?.extension) {
        body = (
          <>
            {block.name === mapOpenCommand && <MapOpenSummary block={block} />}
            {spec.params.map((param) => {
              const value = read(param.name);
              if (value === undefined) return null;
              // An official pack's item (a TIPS entry, a phone thread): its name in the interface language, the id beside it.
              const shown = param.kind.type === "options" && "data" in param.kind.source
                ? <PackItemName source={param.kind.source} value={value} siblings={Object.fromEntries(param.kind.siblings.map((name) => [name, read(name)]))} />
                : param.kind.type === "resource" ? <span title={unquote(value)}>{fileStem(unquote(value))}</span>
                : param.kind.type === "label" ? <span className="text-cat-flow">{unquote(value)}</span>
                : value;
              // Whole chips, one line each: a row with many values ends at its edge instead of squeezing every name onto two lines.
              return <Flagged key={param.name} value={value}><Chip className="shrink-0 whitespace-nowrap"><span className="text-faint-foreground">{paramLabel(t, param.name, block.name)}</span>{shown}</Chip></Flagged>;
            })}
            {/* `-> name`: where what it gives back goes, as a [call]'s result shows. */}
            {spec.result && readResult(block) && <><span className="text-faint-foreground">→</span><Chip>{readResult(block)}</Chip></>}
          </>
        );
        break;
      }
      if (!spec) {
        body = block.args.length > 0 ? (
          <>
            {block.args.slice(0, 6).map((arg, index) => (
              <Flagged key={index} value={arg.raw} also={arg.name}><Chip mono>{arg.name ? <><span className="text-faint-foreground">{arg.name}=</span>{arg.raw}</> : arg.raw}</Chip></Flagged>
            ))}
            {block.args.length > 6 && <Chip>+{block.args.length - 6}</Chip>}
          </>
        ) : null;
      }
      break;
  }

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
      {body}
      {spec && <ExtraArgs block={block} />}
    </span>
  );
}

/** An official pack's item named in the row: its label from the pack's data file (lib/packs/declarations.ts), or its id when the file has no such item. */
function PackItemName({source, value, siblings}: {source: PackDataSource; value: string; siblings: Record<string, string | undefined>}) {
  const id = value.replace(/^"|"$/gu, "");
  const options = useParameterOptions(source, Object.fromEntries(Object.entries(siblings).map(([name, item]) => [name, item?.replace(/^"|"$/gu, "")])));
  const found = options.options.find((option) => option.value === id);
  if (options.state === "ready" && !found) return <span className="text-danger" title={id}>{id}</span>;
  return found?.label ? <span title={id}>{found.label}</span> : <>{id}</>;
}
