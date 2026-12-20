import {useMemo, type ReactNode} from "react";
import {fileStem} from "@/lib/story/value";
import {Columns3, Play} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {expressionLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {fileKind, useStoryAssetNames} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {useParameterOptions} from "@/lib/extensions/options";
import {commandSpec, easeNames, type AssetCategory, type ParamKind, type ParamSpec} from "@/lib/story/catalog";
import {readParam} from "@/lib/story/edit";
import {depthNames} from "@/lib/story/camera-depth";
import {performanceLabel} from "@/lib/story/performances";
import {useLocale} from "@/lib/i18n";
import {usePerformanceChoices} from "./StageFields";
import type {CommandBlock} from "@/lib/story/model";
import {
  anchorPresets, durationChoices, durationMs, hexToRgba, normalizeHex, numberProblem, rgbaToHex, stepNumber, toggleBoolean, type NumberRange,
} from "@/lib/story/picker-keys";
import {findCharacter} from "@/components/stage/StageView";
import {doc} from "./controller";
import {AssetThumb, Avatar, ExpressionThumb, Swatch, togglePreview, unquote} from "./media";
import {PositionGlyph9, TransitionThumb, transitionLabel} from "./staging-ui";
import {DressingSwatch, particleIcons} from "./dressing-ui";
import {stagePositionNames, transitionStyles} from "@/lib/story/staging";
import {EaseCurve, resourceTest, siblingValues} from "./ParamFields";
import {useProjectScan, type ScannedVariable} from "./scan";
import {labelChoices, rowOf, variablesAt, type ReachVariable} from "./reach";

// What each kind of parameter offers when it gets focus in the block editor:
// the list (characters with portraits, expressions as a grid, assets with
// thumbnails, labels across scenes...) and the keys of its kind (arrows step
// a number, Space flips a boolean, Shift+Space plays a sound), with a footer
// that says the range, the default and what is wrong with what is typed.

export interface Suggestion {
  value: string;
  label?: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  keywords?: string;
  /** A sound to play with Shift+Space. */
  audio?: string;
  /** A larger picture of the highlighted row, shown in the footer. */
  preview?: ReactNode;
}

export interface PickerBehavior {
  /** The list shows as soon as the field has focus; no row is highlighted until an arrow key or typing picks one. */
  openOnFocus?: boolean;
  /** Lays the list out as a grid of tiles (arrow keys move in two directions). */
  columns?: number;
  width?: number;
  /** Arrow Up/Down on the value itself (numbers); Shift for a bigger step. */
  step?(value: string, direction: 1 | -1, big: boolean): string;
  /** Space flips the value (booleans). */
  toggle?(value: string): string;
  /** Replaces filtering: what to list for what is typed ("" while nothing is typed). */
  choices?(typed: string): Suggestion[];
  /** Under the list: range, default, keys, or what is wrong with the value. */
  footer?(value: string, active: Suggestion | undefined): ReactNode;
  /** Before the field: a swatch of the colour being typed. */
  adornment?(value: string): ReactNode;
}

export function Hint({children, tone}: {children: ReactNode; tone?: "warning"}) {
  return <span className={cn("text-xs leading-snug", tone === "warning" ? "text-warning" : "text-faint-foreground")}>{children}</span>;
}

function rangeOf(kind: ParamKind, defaultValue?: string): NumberRange | null {
  if (kind.type === "number") {
    // A range no wider than 0-1 or so (an extension's strength) steps in twentieths, not whole numbers.
    const narrow = kind.min !== undefined && kind.max !== undefined && kind.max - kind.min <= 2;
    return {min: kind.min, max: kind.max, step: kind.step ?? (narrow ? 0.05 : 1), start: defaultValue};
  }
  if (kind.type === "integer") return {min: kind.min, max: kind.max, step: 1, integer: true, start: defaultValue};
  return null;
}

function rangeText(t: Translate<StoryKey>, range: NumberRange, unit?: string): string {
  const suffix = unit ?? "";
  if (range.min !== undefined && range.max !== undefined) return t("picker.range", {min: `${range.min}${suffix}`, max: `${range.max}${suffix}`});
  if (range.min !== undefined) return t("picker.min", {min: `${range.min}${suffix}`});
  if (range.max !== undefined) return t("picker.max", {max: `${range.max}${suffix}`});
  return "";
}

/** Joins footer parts with a middle dot. */
function parts(...items: (ReactNode | null | undefined | false)[]): ReactNode {
  const kept = items.filter((item): item is ReactNode => item !== null && item !== undefined && item !== false && item !== "");
  return kept.length === 0 ? null : (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      {kept.map((item, index) => <span key={index} className="contents">{index > 0 && <Hint>·</Hint>}{typeof item === "string" ? <Hint>{item}</Hint> : item}</span>)}
    </span>
  );
}

/** The kind a parameter edits as: `[set]`'s and `[var]`'s value follow the variable's type. */
export function effectiveKind(block: CommandBlock, param: ParamSpec, variables: readonly ScannedVariable[]): ParamKind {
  const spec = commandSpec(block.name);
  if (!spec?.assignment || param.name !== "value") return param.kind;
  const type = block.name === "var" ? readParam(block, "type") : variables.find((variable) => variable.name === readParam(block, "name"))?.type;
  if (type === "boolean") return {type: "boolean"};
  if (type === "integer") return {type: "integer"};
  if (type === "number") return {type: "number", step: 0.1};
  return param.kind;
}

const basicColors = ["#FFFFFF", "#000000", "#FF5A5F", "#FFB547", "#FFE066", "#7BD88F", "#4FC3F7", "#7C8CFF", "#C792EA", "#F78FB3", "#9E9E9E", "#5C4033"];

/** The list and keys for one parameter of `block` (null: nothing being edited). */
export function useParamPicker(block: CommandBlock | null, param: ParamSpec | null, at?: number): {suggestions: Suggestion[]; picker: PickerBehavior} {
  const t = useT(story);
  // Where the line is: what is in reach depends on it.
  const row = at ?? rowOf(block?.id);
  const characters = useProject((state) => state.characters);
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const scenes = useProject((state) => state.scenes);
  const manifest = useProject((state) => state.manifest);
  const scan = useProjectScan(param !== null);
  const performances = usePerformanceChoices(param?.kind.type === "performance");
  const locale = useLocale((state) => state.locale);
  const kind = block && param ? effectiveKind(block, param, scan.variables) : null;
  const category: AssetCategory = kind?.type === "asset" ? kind.category : "bg";
  const assets = useStoryAssetNames(category);
  const optionsKind = kind?.type === "options" ? kind : null;
  const extensionOptions = useParameterOptions(optionsKind?.source ?? null,
    optionsKind && block ? siblingValues(optionsKind.siblings, (name) => readParam(block, name)) : {});

  return useMemo(() => {
    const none = {suggestions: [] as Suggestion[], picker: {} as PickerBehavior};
    if (!kind || !block || !param) return none;
    const defaultHint = param.defaultValue !== undefined ? t("picker.default", {value: param.defaultValue}) : null;
    const open = doc?.path.toLowerCase();
    const scene = scenes.find((item) => Object.values(item.sources).some((source) => source.toLowerCase() === open));
    switch (kind.type) {
      case "asset": {
        const image = category === "bg" || category === "rule" || category === "sprite";
        const audio = category === "bgm" || category === "se" || category === "voice" || category === "ambience";
        // The rule images every Player carries come first; a project file of the same name is reached by its path.
        const builtins = (kind.builtins ?? []).map((name) => ({
          value: name, label: t(`rule.${name}` as StoryKey), detail: name,
          icon: <img src={`/rules/${name}.png`} alt="" className="h-5 w-8 rounded-[3px] object-cover" />,
          keywords: `${name} ${t(`rule.${name}` as StoryKey)}`,
          preview: <img src={`/rules/${name}.png`} alt="" className="h-24 w-full rounded-[4px] object-contain" />,
        }));
        return {
          // With built-in rules, only the project's rule folders' pictures are rules too.
          suggestions: [...builtins, ...assets.filter((asset) => !kind.builtins || (!kind.builtins.includes(asset.name) &&
            (manifest?.storyAssets?.rule ?? []).some((root) => asset.rel.startsWith(`${root.replace(/\/+$/u, "")}/`)))).map((asset) => ({
            value: asset.name,
            detail: asset.rel !== asset.name ? asset.rel : undefined,
            keywords: asset.rel,
            icon: image && fileKind(asset.path) === "image" ? <AssetThumb category={category} name={asset.name} className={category === "rule" ? "size-5" : "h-5 w-8"} />
              : audio ? <Play className="size-3 text-faint-foreground" strokeWidth={1.75} /> : undefined,
            audio: audio ? asset.path : undefined,
            preview: image && fileKind(asset.path) === "image" ? <AssetThumb category={category} name={asset.name} fit="contain" className="h-24 w-full" /> : undefined,
          }))],
          picker: {
            openOnFocus: true,
            width: image ? 340 : 300,
            footer: (_value, active) => active?.preview ?? parts(audio && t("picker.play"), defaultHint, assets.length === 0 && t("inspector.noAssets")),
          },
        };
      }
      case "resource": {
        const fits = resourceTest(kind);
        const list = files
          .filter((file) => file.kind === "file" && fits(file.path))
          .map((file) => {
            const rel = file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path;
            const audio = fileKind(file.path) === "audio";
            const folder = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : undefined;
            return {value: rel, label: fileStem(rel), detail: folder, keywords: rel, audio: audio ? file.path : undefined, icon: audio ? <Play className="size-3 text-faint-foreground" strokeWidth={1.75} /> : undefined};
          });
        const filter = kind.filter ?? kind.extensions.join(" ");
        return {
          suggestions: list,
          picker: {openOnFocus: true, footer: () => parts(filter && t("picker.resourceFilter", {filter}), list.some((item) => item.audio) && t("picker.play"), list.length === 0 && t("inspector.noAssets"))},
        };
      }
      case "options":
        return {
          suggestions: extensionOptions.options.map((option) => ({value: option.value, label: option.label, detail: option.label ? option.value : undefined, keywords: option.label})),
          picker: {
            openOnFocus: true,
            footer: () => parts(
              extensionOptions.state === "loading" && t("picker.loading"),
              extensionOptions.state === "failed" && <Hint tone="warning">{extensionOptions.message}</Hint>,
              defaultHint,
            ),
          },
        };
      case "character":
        return {
          suggestions: [
            ...(kind.allowAll ? [{value: "all", label: t("inspector.allCharacters")}] : []),
            ...(kind.allowTargets ? (kind.targets ?? ["window", "bg"]).map((value) => ({value, label: valueLabel(t, value, block.name, param.name)})) : []),
            ...characters.map((character) => ({
              value: character.alias,
              label: <span style={{color: nameColorOf(character.doc)}}>{character.displayName}</span>,
              detail: character.alias,
              icon: <Avatar character={character} size={24} />,
              keywords: `${character.displayName} ${character.doc?.aliases.join(" ") ?? ""}`,
            })),
          ],
          picker: {openOnFocus: true, footer: () => parts(characters.length === 0 && t("picker.noCharacters"))},
        };
      case "expression": {
        const alias = readParam(block, "character");
        const character = alias ? findCharacter(characters, unquote(alias)) : undefined;
        const expressions = character?.doc?.expressions ?? [];
        return {
          suggestions: expressions.map((expression) => {
            // The expression's own name, as the details panel writes it (a PSD's first face has only the alias `default`).
            const value = expression.name;
            return {
              value, label: expressionLabel(t, value),
              icon: <ExpressionThumb character={character} expression={value} size={56} className="aspect-square h-auto w-full rounded-none ring-0" />,
              keywords: `${expression.name} ${expression.aliases.join(" ")}`,
            };
          }),
          picker: {
            openOnFocus: true,
            columns: 4,
            width: 316,
            footer: () => (!alias ? <Hint tone="warning">{t("picker.pickCharacter")}</Hint>
              : expressions.length === 0 ? <Hint>{t("inspector.noExpressions")}</Hint> : character ? <Hint>{character.displayName}</Hint> : null),
          },
        };
      }
      case "position":
        // 自動排列 (no position) first: what a new [show] does when left alone.
        return {
          suggestions: [
            ...(block.name === "show" ? [{value: "", label: t("stage.auto"), icon: <Columns3 className="size-3.5 text-faint-foreground" strokeWidth={1.75} />, keywords: `auto ${t("stage.auto")}`}] : []),
            ...stagePositionNames.map((value) => ({
              value, label: valueLabel(t, value), detail: value,
              icon: <PositionGlyph9 value={value} />, keywords: `${value} ${valueLabel(t, value)}`,
            })),
          ],
          picker: {openOnFocus: true, footer: () => parts(block.name === "show" && t("stage.autoHint"))},
        };
      case "transition": {
        const styles = [...transitionStyles, ...(kind.allowAuto ? ["auto"] : [])];
        return {
          suggestions: styles.map((value) => ({
            value, label: transitionLabel(t, value), detail: value,
            icon: <TransitionThumb look={{style: value, rule: "/rules/iris.png"}} className="h-6 w-auto" />,
            keywords: `${value} ${transitionLabel(t, value)}`,
          })),
          picker: {openOnFocus: true, width: 320, footer: () => parts(t("tr.preview"), defaultHint)},
        };
      }
      case "loopPoint":
        return {suggestions: [], picker: {footer: () => parts(t("picker.loopPoint"))}};
      case "vec2":
        return {
          suggestions: anchorPresets.map((anchor) => ({
            value: anchor.value, label: t(`anchor.${anchor.key}` as StoryKey), detail: anchor.value,
            icon: <AnchorGlyph value={anchor.value} />, keywords: `${anchor.value} ${anchor.key}`,
          })),
          picker: {openOnFocus: true, columns: 3, footer: () => parts(t("picker.anchorHint"), defaultHint)},
        };
      case "label": {
        // Labels of other scenes jump there: "label scene=id" (jump/call/choice take the scene beside the label).
        const takesScene = commandSpec(block.name)?.params.some((item) => item.name === "scene") ?? false;
        // Only the labels this line may go to: never into or out of a subroutine, never into a loop (reach.ts).
        const choices = labelChoices(scan, row, block.name === "call" ? "call" : "jump", scene?.id, takesScene);
        const list = choices.map((choice) => {
          const other = choice.sceneId ? scenes.find((item) => item.id === choice.sceneId) : undefined;
          return {
            value: choice.value,
            label: other ? choice.name : undefined,
            detail: other ? other.title : choice.line !== undefined ? `L${choice.line}` : undefined,
            keywords: `${choice.name} ${other ? `${other.id} ${other.title}` : ""}`,
          };
        });
        return {suggestions: list, picker: {openOnFocus: true, footer: () => parts(list.length === 0 && t("picker.noLabels"))}};
      }
      case "scene":
        return {
          suggestions: [{value: "next", label: t("block.nextScene"), detail: "next"}, ...scenes.map((item) => ({value: item.id, label: item.title, detail: item.id, keywords: item.id}))],
          picker: {openOnFocus: true},
        };
      case "duration": {
        const presets = kind.presets ?? [250, 500, 1000, 2000];
        const range = {minMs: kind.minMs, maxMs: kind.maxMs && kind.maxMs < 2147483647 ? kind.maxMs : undefined};
        const toSuggestions = (values: string[]) => values.map((value) => ({value, label: <span className="font-mono">{value}</span>}));
        return {
          suggestions: toSuggestions(durationChoices("", presets, range)),
          picker: {
            openOnFocus: true,
            choices: (typed) => toSuggestions(durationChoices(typed, presets, range)),
            footer: (value) => parts(
              value.trim() !== "" && durationMs(value) === undefined ? <Hint tone="warning">{t("picker.durationBad")}</Hint> : t("picker.duration"),
              range.maxMs !== undefined && t("picker.max", {max: `${range.maxMs}ms`}),
              defaultHint,
            ),
          },
        };
      }
      case "number":
      case "integer": {
        const range = rangeOf(kind, param.defaultValue)!;
        const unit = kind.type === "number" ? kind.unit : undefined;
        return {
          suggestions: [],
          picker: {
            openOnFocus: true,
            step: (value, direction, big) => stepNumber(value, range, direction, big),
            footer: (value) => {
              const problem = numberProblem(value, range);
              return parts(
                problem && <Hint tone="warning">{t(`picker.${problem}` as StoryKey, {min: String(range.min), max: String(range.max)})}</Hint>,
                rangeText(t, range, unit),
                t("picker.step", {step: String(range.step ?? 1)}),
                defaultHint,
              );
            },
          },
        };
      }
      case "boolean":
        return {
          suggestions: ["true", "false"].map((value) => ({value, label: valueLabel(t, value), detail: value})),
          picker: {
            openOnFocus: true,
            columns: 2,
            toggle: (value) => toggleBoolean(value, param.defaultValue ?? "false"),
            footer: () => parts(t("picker.toggle"), defaultHint),
          },
        };
      case "enum": {
        // A tone's or a mask's look as its swatch, a particle kind as its icon.
        const look = kind.look;
        const icon = (value: string): ReactNode => {
          if (look === "tone" || look === "mask") return <DressingSwatch kind={look} value={value} className="h-3.5 w-6" />;
          const Icon = look === "particles" ? particleIcons[value] : undefined;
          return Icon ? <Icon className="size-3.5 text-muted-foreground" strokeWidth={1.75} /> : undefined;
        };
        const word = (value: string) => valueLabel(t, value, block?.name, param.name);
        return {
          suggestions: kind.values.map((value) => ({value, label: word(value), detail: word(value) !== value ? value : undefined, keywords: `${value} ${word(value)}`, icon: icon(value)})),
          picker: {openOnFocus: true, footer: () => parts(defaultHint)},
        };
      }
      case "color": {
        const named = characters.map((character) => nameColorOf(character.doc)).filter((color): color is string => !!color);
        const palette = [...new Set([...named.map((color) => color.toUpperCase()), ...basicColors])];
        // An extension's colour is written [r,g,b,a]; a built-in command's #RRGGBB. Either is typed as hex.
        const rgba = kind.format === "rgba";
        const hexOf = (value: string) => (rgba ? rgbaToHex(value) ?? normalizeHex(value, alpha) : normalizeHex(value, alpha));
        const tile = (color: string) => ({
          value: rgba ? hexToRgba(color)! : color,
          label: <span className="font-mono text-xs">{color.slice(1)}</span>,
          icon: <Swatch color={color} className="size-5 rounded-[4px]" />,
          keywords: color,
        });
        const alpha = kind.alpha !== false;
        return {
          suggestions: palette.map(tile),
          picker: {
            openOnFocus: true,
            columns: 6,
            choices: (typed) => {
              const hex = typed.trim() ? hexOf(typed) : null;
              const list = palette.filter((color) => !typed.trim() || color.toLowerCase().includes(typed.trim().replace(/^#/u, "").toLowerCase()));
              return [...(hex && !list.includes(hex) ? [hex] : []), ...list].map(tile);
            },
            adornment: (value) => <Swatch color={hexOf(value) ?? undefined} className="size-4 rounded-[4px]" />,
            footer: (value) => parts(
              value.trim() && !hexOf(value) ? <Hint tone="warning">{t("picker.hexBad")}</Hint> : t(alpha ? "picker.hexAlpha" : "picker.hex"),
              rgba && t("picker.rgba"),
              defaultHint,
            ),
          },
        };
      }
      case "condition":
      case "formula": {
        // What this line can read: its subroutine's parameters and locals and its loops' variables, then the game's.
        const reach = variablesAt(scan, row);
        return {
          suggestions: reach.map((variable) => ({value: variable.name, detail: reachDetail(t, variable)})),
          picker: {openOnFocus: true, footer: () => parts(t("picker.operators"), reach.length === 0 && t("inspector.noVariables"))},
        };
      }
      case "variable": {
        // A list command takes a list, a table command a table; [set] and [add] take neither.
        const wanted = /^list\./u.test(block.name) ? ["list"] : /^table\./u.test(block.name) ? ["table"] : null;
        const fits = variablesAt(scan, row).filter((variable) => (wanted ? wanted.includes(variable.type)
          : variable.type !== "list" && variable.type !== "table" && variable.kind !== "loop" &&
            (!kind.varType || variable.type === kind.varType || (kind.varType === "number" && variable.type === "integer"))));
        return {
          suggestions: fits.map((variable) => ({
            value: variable.name,
            label: <span className="font-mono">{variable.name}</span>,
            detail: reachDetail(t, variable),
            keywords: variable.name,
          })),
          picker: {openOnFocus: true, footer: () => parts(fits.length === 0 && t("inspector.noVariables"))},
        };
      }
      case "ease":
        return {
          suggestions: easeNames.map((value) => ({value, label: <span className="font-mono">{value}</span>, icon: <EaseCurve name={value} className="text-cat-stage" />})),
          picker: {openOnFocus: true, footer: () => parts(defaultHint)},
        };
      case "imageLayer":
        return {
          suggestions: [...(kind.allowAll ? [{value: "all", label: t("block.all"), detail: "all"}] : []), ...(doc?.facts.imageLayers ?? []).map((value) => ({value}))],
          picker: {openOnFocus: true},
        };
      case "route": {
        const routes = Object.entries(manifest?.uiEntryPoints ?? {});
        return {suggestions: routes.map(([route, file]) => ({value: route, label: <span className="font-mono">{route}</span>, detail: file})), picker: {openOnFocus: true}};
      }
      case "effect": {
        const effects = files
          .filter((file) => file.kind === "file" && file.path.endsWith(".pxeffect"))
          .map((file) => ({value: file.path.split("/").pop()!.replace(/\.pxeffect$/u, ""), detail: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path}));
        return {
          suggestions: [...(kind.allowNone ? [{value: "none", label: valueLabel(t, "none"), detail: t("picker.noneEffect")}] : []), ...effects],
          picker: {openOnFocus: true, footer: () => parts(effects.length === 0 && t("picker.noEffects"), defaultHint)},
        };
      }
      case "text":
      case "identifier":
        return {suggestions: [], picker: {footer: defaultHint ? () => parts(defaultHint) : undefined}};
      case "depth":
        // The four named distances; a number from -0.9 to 50 is typed.
        return {
          suggestions: (Object.keys(depthNames) as (keyof typeof depthNames)[]).map((value) => ({
            value, label: valueLabel(t, value, "depth", "value"), keywords: `${value} ${valueLabel(t, value, "depth", "value")}`,
          })),
          picker: {openOnFocus: true, footer: () => parts(t("depth.numberHint"))},
        };
      case "performance":
        return {
          suggestions: performances.map((item) => ({
            value: item.name, label: performanceLabel(item, locale),
            detail: item.origin ? t("perform.project") : undefined,
            keywords: `${item.name} ${Object.values(item.labels).join(" ")}`,
          })),
          picker: {openOnFocus: true, footer: () => parts(performances.length === 0 && t("picker.loading"))},
        };
    }
  }, [kind, block, param, row, category, assets, files, root, characters, scenes, manifest, scan, t, extensionOptions, performances, locale]);
}

const jumpTarget: ParamSpec = {name: "target", kind: {type: "label"}};
const choiceCondition: ParamSpec = {name: "if", kind: {type: "condition"}};
const jumpBlock: CommandBlock = {kind: "command", id: "", name: "jump", args: [], lines: ["[jump]"]};

/** A choice option's target (labels here and in other scenes) or condition (variables), as [jump] and [if] offer them. */
export function useOptionPicker(field: "text" | "target" | "condition", row?: number): {suggestions: Suggestion[]; picker: PickerBehavior} {
  return useParamPicker(field === "text" ? null : jumpBlock, field === "target" ? jumpTarget : field === "condition" ? choiceCondition : null, row);
}

/** A variable's type, and where it lives when only this place reaches it. */
export function reachDetail(t: Translate<StoryKey>, variable: ReachVariable): string {
  const kind = variable.kind === "game" ? "" : t(`markup.scope.${variable.kind}` as StoryKey);
  const type = variable.type === "unknown" ? "" : valueLabel(t, variable.type);
  return [kind, type, variable.scope === "profile" ? valueLabel(t, "profile") : ""].filter(Boolean).join(" · ");
}

/** Shift+Space on a highlighted sound. */
export function playSuggestion(item: Suggestion | undefined): boolean {
  if (!item?.audio) return false;
  togglePreview(item.audio);
  return true;
}

/** A 3×3 dot grid with the anchor lit. */
function AnchorGlyph({value}: {value: string}) {
  const [x, y] = value.split(",").map(Number);
  return (
    <span className="grid size-4 grid-cols-3 gap-[2px]" aria-hidden>
      {Array.from({length: 9}, (_, index) => (
        <span key={index} className={cn("rounded-full", index % 3 === Math.round((x ?? 0) * 2) && Math.floor(index / 3) === Math.round((y ?? 0) * 2) ? "bg-current" : "bg-white/20")} />
      ))}
    </span>
  );
}
