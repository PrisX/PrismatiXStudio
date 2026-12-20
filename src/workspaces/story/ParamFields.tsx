import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {ArrowLeft, ArrowRight, Check, ChevronDown, Image as ImageIcon, Music} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {InfoTip} from "@/components/studio/info-tip";
import {expressionLabel, paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {fileKind, useStoryAssetNames} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import {nameColorOf} from "@/lib/cast/name-style";
import {useParameterOptions} from "@/lib/extensions/options";
import {resourceMatcher} from "@/lib/extensions/patterns";
import {studioExtensions} from "@/lib/i18n/messages/studio-extensions";
import {easeNames, type AssetCategory, type ParamKind, type ParamSpec} from "@/lib/story/catalog";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {fileStem, flipValueKind, formulaValue, numberOrText, shownValue} from "@/lib/story/value";
import {ValueKindToggle} from "./ValueKind";
import {hexToRgba, rgbaToHex} from "@/lib/story/picker-keys";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {
  ColorInput, DurationInput, Field, NumberInput, Picker, SwitchInput, TextInput, Vec2Input, inputClass, type PickerOption,
} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {findCharacter} from "@/components/stage/StageView";
import {doc} from "./controller";
import {AssetThumb, AudioButton, Avatar, ExpressionThumb, unquote} from "./media";
import {useProjectScan} from "./scan";
import {labelChoices, rowOf, variablesAt} from "./reach";
import {CreateSubroutineButton, CreateVariableButton} from "./CreateInPicker";
import type {NewVariableType} from "@/lib/story/create-in-picker";
import {PositionStrip, RulePicker, TransitionField} from "./staging-ui";
import {LookPicker, PlacePicker, SliderInput} from "./dressing-ui";
import {FieldChip, FieldReference, useMacroFields} from "./macro-fields";
import {fieldReference} from "@/lib/story/macro-rows";
import {DepthValueField, PerformancePicker, WhoField} from "./StageFields";

// One control per kind of Story argument: assets with thumbnails, characters
// with avatars, expressions as a picture grid, positions as L/C/R, durations
// with presets, easing with its curve, colours, conditions with variables.

export interface ParamFieldProps {
  spec: ParamSpec;
  value: string | undefined;
  onChange(value: string | undefined): void;
  /** Other arguments of the same command (expression needs the character). */
  read(name: string): string | undefined;
  /** The command it belongs to: some arguments and values have words of their own there ([tone amount=] 強度). */
  command?: string;
}

export function ParamField({spec, value, onChange, read, command}: ParamFieldProps) {
  const t = useT(story);
  const label = paramLabel(t, spec.name, command);
  const locale = useLocale((state) => state.locale);
  // An extension's field says what it is in the manifest (descriptions per language, engine 502af7c0): behind ⓘ.
  const about = spec.descriptions?.[locale] ?? spec.description;
  const shownLabel = about ? <span className="inline-flex items-center gap-1">{label}<InfoTip label={label}>{about}</InfoTip></span> : label;
  const reset = value !== undefined ? () => onChange(undefined) : undefined;
  const stacked = spec.kind.type === "expression" || spec.kind.type === "asset" || (spec.kind.type === "text" && spec.kind.multiline) || spec.kind.type === "condition" || spec.kind.type === "duration" ||
    spec.kind.type === "position" || spec.kind.type === "transition" || (spec.kind.type === "enum" && spec.kind.look !== undefined && spec.kind.look !== "place");
  return (
    <Field label={shownLabel} onReset={reset} stacked={stacked} hint={spec.required && value === undefined ? <span className="text-warning">{label} *</span> : undefined}>
      <ParamControl spec={spec} value={value} onChange={onChange} read={read} command={command} />
    </Field>
  );
}

export function ParamControl({spec, value, onChange, read, command}: ParamFieldProps) {
  const t = useT(story);
  const kind = spec.kind;
  const placeholder = spec.defaultValue;
  switch (kind.type) {
    case "asset":
      if (kind.builtins) return <RulePicker value={value} onChange={onChange} />;
      return <AssetField category={kind.category} value={value} onChange={onChange} />;
    case "transition":
      return (
        <TransitionField
          values={{style: value}}
          allowAuto={kind.allowAuto}
          defaultStyle={placeholder ?? "dissolve"}
          onChange={(changes) => {
            if ("style" in changes) onChange(changes.style);
          }}
          stylesOnly
        />
      );
    case "loopPoint":
      return <TextInput value={value} mono onCommit={(next) => onChange(next === "" ? undefined : next)} placeholder="12.5s" />;
    case "resource":
      return <ResourceField extensions={kind.extensions} filter={kind.filter} value={value} onChange={onChange} />;
    case "options":
      return <OptionsField kind={kind} value={value} onChange={onChange} read={read} placeholder={placeholder} />;
    case "character":
      // [depth]/[camera]/[perform]'s who: a character on the stage first, or the background (StageFields.tsx).
      if (kind.targets) return <WhoField value={value} onChange={onChange} targets={kind.targets} />;
      return <CharacterField value={value} onChange={onChange} allowAll={kind.allowAll} />;
    case "depth":
      return <DepthValueField value={value} onChange={onChange} placeholder={placeholder} />;
    case "performance":
      return <PerformancePicker value={value} onChange={onChange} />;
    case "expression":
      return <ExpressionGrid character={read("character")} value={value} onChange={onChange} />;
    case "position":
      return <PositionField value={value} onChange={onChange} character={read("character")} expression={read("expression")} />;
    case "label":
      return <LabelField value={value} onChange={onChange} />;
    case "scene":
      return <SceneField value={value} onChange={onChange} />;
    case "duration":
      return <DurationInput value={value} onCommit={onChange} presets={kind.presets ?? [250, 500, 1000, 2000]} placeholder={placeholder} maxMs={kind.maxMs} />;
    case "number":
      if (kind.slider && kind.min !== undefined && kind.max !== undefined) {
        const wind = spec.name === "wind";
        return (
          <SliderInput value={numberOf(value)} placeholder={placeholder} min={kind.min} max={kind.max} step={kind.step ?? 0.05} label={paramLabel(t, spec.name, command)}
            start={wind ? <ArrowLeft className="size-3" strokeWidth={2} /> : undefined} end={wind ? <ArrowRight className="size-3" strokeWidth={2} /> : undefined}
            onChange={(next) => onChange(placeholder !== undefined && Number(placeholder) === next ? undefined : String(next))} />
        );
      }
      return <NumberInput value={numberOf(value)} onCommit={(next) => onChange(next === undefined ? undefined : String(next))} min={kind.min} max={kind.max} step={kind.step ?? 1} unit={kind.unit} placeholder={placeholder} />;
    case "integer":
      return <NumberInput value={numberOf(value)} onCommit={(next) => onChange(next === undefined ? undefined : String(Math.round(next)))} min={kind.min} max={kind.max} step={1} placeholder={placeholder} />;
    case "boolean":
      return (
        <span className="flex items-center gap-2">
          <SwitchInput value={(value ?? placeholder) === "true"} onCommit={(next) => onChange(String(next))} />
          {value === undefined && placeholder !== undefined && <span className="text-xs text-faint-foreground">{t("inspector.default", {value: valueLabel(t, placeholder)})}</span>}
        </span>
      );
    case "enum":
      if (kind.look === "place") return <PlacePicker value={value} placeholder={placeholder} onChange={onChange} label={paramLabel(t, spec.name, command)} />;
      if (kind.look) return <LookPicker look={kind.look} values={kind.values} value={value} placeholder={placeholder} onChange={onChange} command={command} param={spec.name} label={paramLabel(t, spec.name, command)} />;
      return <EnumField values={kind.values} value={value} placeholder={placeholder} onChange={onChange} command={command} param={spec.name} />;
    case "color":
      // An extension's colour is [r,g,b,a]; the field edits it as hex.
      return kind.format === "rgba"
        ? <ColorInput value={value === undefined ? undefined : rgbaToHex(value) ?? value} onCommit={(next) => onChange(next === undefined ? undefined : hexToRgba(next) ?? next)} alpha={kind.alpha} placeholder={placeholder} />
        : <ColorInput value={value} onCommit={onChange} alpha={kind.alpha} placeholder={placeholder} />;
    case "condition":
      return <ConditionField value={value} onChange={onChange} />;
    case "formula":
      // Text is quoted by itself (lib/story/value.ts): the field shows it without the quotes.
      return (
        <span className="flex items-start gap-1">
          <span className="min-w-0 flex-1">
            <ConditionField value={shownValue(value)} onChange={(next) => onChange(next === undefined || next === "" ? undefined : formulaValue(next, knownVariables()))} />
          </span>
          {/* Digits could be a number or text (an ID like 007): the field says which, one click for the other. */}
          {value !== undefined && numberOrText(value) && (
            <ValueKindToggle kind={/^\s*["']/u.test(value) ? "text" : "number"} value={value} onFlip={() => onChange(flipValueKind(value))} />
          )}
        </span>
      );
    case "variable":
      return <VariableField value={value} onChange={onChange} />;
    case "text":
      return <TextValue multiline={kind.multiline} value={value} onChange={onChange} placeholder={placeholder} />;
    case "vec2":
      return <Vec2Input value={value} onCommit={onChange} />;
    case "ease":
      return <EaseField value={value} onChange={onChange} placeholder={placeholder} />;
    case "imageLayer":
      return (
        <Picker
          value={value}
          allowCustom
          onCommit={onChange}
          placeholder={placeholder}
          options={[...(kind.allowAll ? [{value: "all", label: t("block.all")}] : []), ...(doc?.facts.imageLayers ?? []).map((layer) => ({value: layer, label: layer}))]}
        />
      );
    case "route":
      return <RouteField value={value} onChange={onChange} />;
    case "effect":
      return <EffectField value={value} onChange={onChange} allowNone={kind.allowNone} placeholder={placeholder} />;
    case "identifier":
      return <TextInput value={value} mono onCommit={(next) => onChange(next === "" ? undefined : next)} placeholder={placeholder} />;
  }
}

function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Variables (and subroutine parameters, locals, loop variables) the scene knows by name. */
function knownVariables(): Set<string> {
  const names = new Set<string>(doc?.facts.variables.map((variable) => variable.name) ?? []);
  for (const block of doc?.model.blocks ?? []) {
    if (block.kind === "command" && (block.name === "local" || block.name === "set")) for (const arg of block.args) if (arg.name) names.add(arg.name);
    if (block.kind === "command" && block.name === "for") {
      const loop = /^\s*([\p{ID_Start}_][\p{ID_Continue}]*)\s+in\b/u.exec(block.args.map((arg) => arg.raw).join(" "));
      if (loop) names.add(loop[1]!);
    }
    if (block.kind === "label") for (const part of block.name.split(/\s+/u).slice(1)) names.add(part.split("=")[0]!);
  }
  return names;
}

export function TextArea({value, onChange, mono, placeholder, rows = 3}: {value: string | undefined; onChange(value: string | undefined): void; mono?: boolean; placeholder?: string; rows?: number}) {
  const [draft, setDraft] = useState(value ?? "");
  const [last, setLast] = useState(value);
  if (last !== value) {
    setLast(value);
    setDraft(value ?? "");
  }
  return (
    <textarea
      value={draft}
      rows={rows}
      spellCheck={false}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== (value ?? "")) onChange(draft === "" ? undefined : draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) (event.target as HTMLTextAreaElement).blur();
      }}
      className={cn("field w-full resize-y rounded-md px-2 py-1.5 text-sm leading-relaxed text-foreground outline-none", mono && "font-mono")}
    />
  );
}

// Assets ------------------------------------------------------------------------------

export function AssetField({category, value, onChange}: {category: AssetCategory; value: string | undefined; onChange(value: string | undefined): void}) {
  const t = useT(story);
  const assets = useStoryAssetNames(category);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const images = category === "bg" || category === "rule" || category === "sprite";
  const audio = category === "bgm" || category === "se" || category === "voice" || category === "ambience";
  const columns = images ? 3 : 1;
  const filtered = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return assets.slice(0, 240);
    return assets
      .map((asset) => ({asset, score: Math.max(fuzzyScore(trimmed, asset.name), fuzzyScore(trimmed, asset.rel) - 5)}))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 240)
      .map((entry) => entry.asset);
  }, [assets, query]);
  const known = value === undefined || assets.some((asset) => asset.name === value) || value === "black" || value === "white";
  // The typed name as a choice of its own, after the matches.
  const custom = query.trim() && !assets.some((asset) => asset.name === query.trim()) ? query.trim() : null;
  const count = filtered.length + (custom ? 1 : 0);

  // Opening highlights the current asset; typing highlights the best match.
  useEffect(() => {
    if (!open) return;
    const current = query.trim() ? -1 : filtered.findIndex((asset) => asset.name === value);
    setActive(Math.max(0, current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);

  useEffect(() => {
    list.current?.querySelector("[data-active=true]")?.scrollIntoView({block: "nearest"});
  }, [active, open]);

  const choose = (next: string | undefined) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };

  const chooseAt = (index: number) => {
    if (index < filtered.length) choose(filtered[index]!.name);
    else if (custom) choose(custom);
  };

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {audio && <AudioButton category={category} name={value} />}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" className={cn(inputClass, "flex h-auto min-h-7 items-center gap-2 py-1 text-left")}>
            {images && <AssetThumb category={category} name={value} className={category === "rule" ? "size-5" : "h-8 w-14"} />}
            {!images && <Music className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />}
            <span className={cn("min-w-0 flex-1 truncate font-mono", !value && "text-faint-foreground", !known && "text-warning")}>{value ?? "—"}</span>
            <ChevronDown className="size-3 shrink-0 text-faint-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className={cn("glass-strong border-white/10 p-1.5", images ? "w-[26.25rem]" : "w-80")}>
          <input
            autoFocus
            value={query}
            role="combobox"
            aria-expanded
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (isImeKey(event)) return;
              // Up/Down move by a row (three thumbnails in the grid); Left/Right
              // step through the grid while nothing is typed.
              const step = event.key === "ArrowDown" ? columns : event.key === "ArrowUp" ? -columns
                : images && !query && event.key === "ArrowRight" ? 1 : images && !query && event.key === "ArrowLeft" ? -1 : 0;
              if (step !== 0 && count > 0) {
                event.preventDefault();
                setActive((index) => Math.max(0, Math.min(count - 1, index + step)));
              } else if ((event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) && count > 0) {
                event.preventDefault();
                chooseAt(Math.min(active, count - 1));
              }
            }}
            placeholder={t("inspector.searchAssets")}
            className="mb-1.5 h-7 w-full rounded-md bg-white/[0.05] px-2 text-sm outline-none placeholder:text-faint-foreground"
          />
          <div ref={list} role="listbox" className="max-h-80 overflow-y-auto overscroll-contain">
            {filtered.length === 0 && !query.trim() && <p className="py-6 text-center text-xs text-faint-foreground">{t("inspector.noAssets")}</p>}
            {images ? (
              <div className="grid grid-cols-3 gap-1.5 p-px">
                {filtered.map((asset, index) => (
                  <button
                    key={asset.path}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    data-active={index === active}
                    title={asset.rel}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(asset.name)}
                    className={cn(
                      "group/asset overflow-hidden rounded-md border text-left transition",
                      asset.name === value ? "border-blue shadow-[0_0_0_1px_var(--blue)]" : index === active ? "border-edge-hover bg-white/[0.04]" : "border-edge-strong hover:border-edge-hover",
                    )}
                  >
                    {fileKind(asset.path) === "image" ? (
                      <AssetThumb category={category} name={asset.name} className="aspect-video w-full rounded-none ring-0" />
                    ) : (
                      <span className="flex aspect-video items-center justify-center bg-white/[0.04]"><ImageIcon className="size-4 text-faint-foreground" /></span>
                    )}
                    <span className={cn("block truncate px-1.5 py-1 font-mono text-xs group-hover/asset:text-foreground", index === active ? "text-foreground" : "text-muted-foreground")}>{asset.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              filtered.map((asset, index) => (
                <div
                  key={asset.path}
                  role="option"
                  aria-selected={index === active}
                  data-active={index === active}
                  onMouseEnter={() => setActive(index)}
                  className={cn("flex h-8 items-center gap-2 rounded-md px-1.5", index === active ? "bg-white/[0.08]" : asset.name === value && "bg-blue/10")}
                >
                  {audio && <AudioButton path={asset.path} />}
                  <button type="button" onClick={() => choose(asset.name)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{asset.name}</span>
                    {asset.rel !== asset.name && <span className="truncate text-xs text-faint-foreground">{asset.rel}</span>}
                    {asset.name === value && <Check className="size-3 text-blue" />}
                  </button>
                </div>
              ))
            )}
            {custom && (
              <button
                type="button"
                data-active={active === filtered.length}
                onMouseEnter={() => setActive(filtered.length)}
                onClick={() => choose(custom)}
                className={cn("mt-1 flex h-7 w-full items-center rounded-md px-2 text-left text-sm text-muted-foreground", active === filtered.length ? "bg-white/[0.08] text-foreground" : "hover:bg-white/[0.06]")}
              >
                {t("inspector.custom", {value: custom})}
              </button>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Whether a project file fits a resource argument: its manifest filter (kinds and globs), or plain extensions. */
export function resourceTest(kind: {extensions: string[]; filter?: string}): (path: string) => boolean {
  if (kind.filter) return resourceMatcher(kind.filter);
  return (path) => kind.extensions.length === 0 || kind.extensions.some((extension) => path.toLowerCase().endsWith(extension));
}

function ResourceField({extensions, filter, value, onChange}: {extensions: string[]; filter?: string; value: string | undefined; onChange(value: string | undefined): void}) {
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  const options = useMemo<PickerOption[]>(() => {
    const fits = resourceTest({extensions, filter});
    return files
      .filter((file) => file.kind === "file" && fits(file.path))
      .map((file) => {
        const rel = file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path;
        const folder = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
        return {value: rel, label: fileStem(rel), detail: folder || undefined, keywords: rel};
      });
  }, [files, extensions, filter, root]);
  return <Picker value={value} options={options} onCommit={onChange} allowCustom />;
}

/** The other arguments of the command, unquoted, for an options provider or pointer. */
export function siblingValues(names: readonly string[], read: (name: string) => string | undefined): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = read(name);
    if (value !== undefined) values[name] = unquote(value);
  }
  return values;
}

/** A string/token argument with `optionsFrom`: a dropdown that still takes any text, or a text field when no options load. */
function OptionsField({kind, value, onChange, read, placeholder}: {
  kind: Extract<ParamKind, {type: "options"}>;
  value: string | undefined;
  onChange(value: string | undefined): void;
  read(name: string): string | undefined;
  placeholder?: string;
}) {
  const t = useT(studioExtensions);
  const parameters = siblingValues(kind.siblings, read);
  const loaded = useParameterOptions(kind.source, parameters);
  const shown = value === undefined ? undefined : unquote(value);
  const sourceName = "pointer" in kind.source ? kind.source.parameter : "provider" in kind.source ? kind.source.provider : kind.source.data.file;
  const note = loaded.state === "failed" ? t("options.unavailable", {message: loaded.message})
    : loaded.state === "idle" && loaded.waitingFor ? t("options.needResource", {name: loaded.waitingFor})
    : loaded.state === "ready" && loaded.options.length === 0 ? t("options.empty", {name: sourceName}) : null;
  if (loaded.options.length === 0 && loaded.state !== "loading") {
    return (
      <div className="min-w-0 space-y-1">
        <TextInput value={shown} onCommit={(next) => onChange(next === "" ? undefined : next)} placeholder={placeholder} />
        {note && <p className="text-xs leading-snug text-faint-foreground" data-testid="options-note">{note}</p>}
      </div>
    );
  }
  return (
    <Picker
      value={shown}
      allowCustom
      onCommit={onChange}
      placeholder={loaded.state === "loading" ? t("options.loading") : placeholder ?? t("options.choose")}
      options={loaded.options.map((option) => ({value: option.value, label: option.label ?? option.value, detail: option.label ? option.value : undefined, keywords: `${option.value} ${option.label ?? ""}`}))}
    />
  );
}

// Characters -----------------------------------------------------------------------------

export function CharacterField({value, onChange, allowAll, allowNone}: {value: string | undefined; onChange(value: string | undefined): void; allowAll?: boolean; allowNone?: string}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const speakers = doc?.facts.speakers ?? [];
  // In a custom command's definition: its character fields first (`%誰`).
  const macro = useMacroFields();
  const options = useMemo<PickerOption[]>(() => {
    const list: PickerOption[] = [];
    for (const field of macro?.fields ?? []) {
      if (field.type?.kind === "character" || !field.type || field.type.kind === "text") list.push({value: `%${field.name}`, label: <FieldChip field={field} />, keywords: `%${field.name} ${field.name} ${field.description ?? ""}`});
    }
    if (allowAll) list.push({value: "all", label: t("inspector.allCharacters")});
    const seen = new Set<string>();
    for (const character of characters) {
      seen.add(character.alias);
      seen.add(character.displayName);
      list.push({
        value: character.alias,
        label: <span style={{color: nameColorOf(character.doc)}}>{character.displayName}</span>,
        detail: character.alias,
        icon: <Avatar character={character} size={18} />,
        keywords: `${character.displayName} ${character.doc?.aliases.join(" ") ?? ""}`,
      });
    }
    for (const speaker of speakers) {
      if (seen.has(unquote(speaker))) continue;
      seen.add(unquote(speaker));
      list.push({value: speaker, label: unquote(speaker), icon: <Avatar name={speaker} size={18} />});
    }
    return list;
  }, [characters, speakers, allowAll, t, macro]);
  const current = value ? findCharacter(characters, unquote(value)) : undefined;
  const field = macro ? fieldReference(value) : null;
  return (
    <Picker
      value={value}
      options={options}
      allowCustom
      emptyLabel={allowNone}
      onCommit={onChange}
      renderValue={() => field ? <FieldReference name={field} /> : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {value && <Avatar name={value} size={18} />}
          <span className={cn("truncate", !value && "text-faint-foreground")} style={{color: nameColorOf(current?.doc)}}>
            {value === "all" ? t("inspector.allCharacters") : current?.displayName ?? (value ? unquote(value) : "—")}
          </span>
          {current && current.alias !== value && <span className="truncate font-mono text-xs text-faint-foreground">{value}</span>}
        </span>
      )}
    />
  );
}

/** Expressions drawn before "Show all": a ported character can have hundreds, each a thumbnail. */
const expressionPreview = 24;

export function ExpressionGrid({character: alias, value, onChange}: {character: string | undefined; value: string | undefined; onChange(value: string | undefined): void}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const [all, setAll] = useState(false);
  const character: CharacterInfo | undefined = alias ? findCharacter(characters, unquote(alias)) : undefined;
  const expressions = character?.doc?.expressions ?? [];
  if (!alias) return <p className="text-xs text-faint-foreground">{t("inspector.pickCharacterFirst")}</p>;
  if (expressions.length === 0) return <TextInput value={value} mono onCommit={(next) => onChange(next || undefined)} placeholder={t("inspector.noExpressions")} />;
  const matches = (expression: (typeof expressions)[number]) => value !== undefined && (expression.name === value || expression.aliases.includes(value) || expression.id === value);
  // The chosen expression stays in view when the rest are folded away.
  const chosen = expressions.findIndex(matches);
  const shown = all || expressions.length <= expressionPreview ? expressions
    : chosen >= expressionPreview ? [expressions[chosen]!, ...expressions.slice(0, expressionPreview - 1)] : expressions.slice(0, expressionPreview);
  return (
    <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto p-0.5">
      {shown.map((expression) => {
        // The expression's own name (what the rows show), not its first alias.
        const written = expression.name;
        const selected = matches(expression);
        return (
          <button
            key={expression.id ?? expression.name}
            type="button"
            title={expressionLabel(t, written)}
            onClick={() => onChange(selected ? undefined : written)}
            className={cn("group/expr overflow-hidden rounded-md border text-left transition", selected ? "border-blue bg-blue/10 shadow-[0_0_0_1px_var(--blue)]" : "border-edge-strong hover:border-edge-hover")}
          >
            <ExpressionThumb character={character} expression={written} size={64} className="aspect-square h-auto w-full rounded-none ring-0" />
            <span className={cn("line-clamp-2 border-t border-edge px-1 py-0.5 text-center text-sm leading-tight break-words group-hover/expr:text-foreground", selected ? "text-blue" : "text-muted-foreground")}>{expressionLabel(t, written)}</span>
          </button>
        );
      })}
      {shown.length < expressions.length && (
        <button type="button" onClick={() => setAll(true)} className="col-span-4 h-7 rounded-md text-sm text-blue hover:bg-white/[0.04]">
          {t("inspector.allExpressions", {count: expressions.length})}
        </button>
      )}
    </div>
  );
}

/**
 * A position: the stage strip with its nine slots (and 自動排列 when it may be
 * left out). In a custom command's definition its position fields are
 * choices too, and a value that is one (`%位置`) reads as the field's chip.
 */
export function PositionField({value, onChange, character, expression}: {value: string | undefined; onChange(value: string | undefined): void; character?: string; expression?: string}) {
  const t = useT(story);
  const macro = useMacroFields();
  const field = macro ? fieldReference(value) : null;
  const fields = (macro?.fields ?? []).filter((item) => item.type?.kind === "position");
  // A character that is itself a field (`%誰`) has no picture to stand in its slot.
  const who = character && !fieldReference(character) ? character : undefined;
  return (
    <PositionStrip
      value={value}
      onChange={onChange}
      character={who}
      expression={expression}
      shown={field ? <FieldReference name={field} /> : undefined}
      extra={fields.map((item) => (
        <button
          key={item.name}
          type="button"
          aria-pressed={field === item.name}
          title={t("macro.useField", {name: item.name})}
          onClick={() => onChange(`%${item.name}`)}
          className={cn("flex h-7 items-center rounded-md border px-1", field === item.name ? "border-blue bg-blue/10" : "border-transparent hover:border-edge-strong")}
        >
          <FieldChip field={item} />
        </button>
      ))}
    />
  );
}

/**
 * Text: typed as it is. In a custom command's definition a value that is one
 * of its fields (`%台詞`, what each use passes) reads as the field's chip,
 * with a way to write text there instead.
 */
function TextValue({value, onChange, placeholder, multiline}: {value: string | undefined; onChange(value: string | undefined): void; placeholder?: string; multiline?: boolean}) {
  const t = useT(story);
  const macro = useMacroFields();
  const field = macro ? fieldReference(value) : null;
  const [writing, setWriting] = useState(false);
  if (field && !writing) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <FieldReference name={field} />
        <button type="button" onClick={() => setWriting(true)} className="shrink-0 text-sm text-blue hover:underline">{t("macro.writeText")}</button>
      </span>
    );
  }
  return multiline
    ? <TextArea value={value} onChange={onChange} placeholder={placeholder} />
    : <TextInput value={value} autoFocus={writing} onCommit={(next) => onChange(next === "" ? undefined : next)} placeholder={placeholder} />;
}

// Flow ------------------------------------------------------------------------------------

export function LabelField({value, onChange, sceneId}: {value: string | undefined; onChange(value: string | undefined): void; sceneId?: string}) {
  const t = useT(story);
  const scan = useProjectScan(sceneId !== undefined);
  const scenes = useProject((state) => state.scenes);
  // Only labels this line may go to (reach.ts); the line is the one selected or edited.
  const row = rowOf();
  const here = doc?.model.blocks[row];
  const purpose = here?.kind === "command" && here.name === "call" ? "call" : "jump";
  const open = doc?.path.toLowerCase();
  const current = scenes.find((item) => Object.values(item.sources).some((source) => source.toLowerCase() === open))?.id;
  const labels = sceneId !== undefined
    ? (sceneId === current ? labelChoices(scan, row, purpose, current, false).map((choice) => choice.name)
      : (scan.labels.get(sceneId) ?? []).filter((name) => (purpose === "call") === (scan.subroutines.get(sceneId) ?? []).some((sub) => sub.name === name)))
    : labelChoices(scan, row, purpose, current, false).map((choice) => choice.name);
  const picker = (
    <Picker
      value={value}
      allowCustom
      emptyLabel={t("inspector.none")}
      placeholder={t("inspector.chooseLabel")}
      onCommit={onChange}
      options={labels.map((label) => ({value: label, label: <span className="font-mono">{label}</span>, keywords: label}))}
    />
  );
  // A [call] in this scene can ask for a subroutine that does not exist yet (新增副程式, one undo step).
  if (purpose !== "call" || (sceneId !== undefined && sceneId !== current)) return picker;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1">{picker}</span>
      <CreateSubroutineButton onUse={(name) => onChange(name)} />
    </span>
  );
}

export function SceneField({value, onChange, allowNone}: {value: string | undefined; onChange(value: string | undefined): void; allowNone?: string}) {
  const t = useT(story);
  const scenes = useProject((state) => state.scenes);
  return (
    <Picker
      value={value}
      allowCustom
      emptyLabel={allowNone ?? t("inspector.none")}
      placeholder={t("inspector.chooseScene")}
      onCommit={onChange}
      options={[
        {value: "next", label: t("inspector.sceneNext")},
        ...scenes.map((scene) => ({value: scene.id, label: scene.title, detail: scene.id, keywords: scene.id})),
      ]}
    />
  );
}

export function ConditionField({value, onChange, placeholder}: {value: string | undefined; onChange(value: string | undefined): void; placeholder?: string}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  const [draft, setDraft] = useState(value ?? "");
  const [last, setLast] = useState(value);
  const [focused, setFocused] = useState(false);
  // Up/Down highlight a variable; Escape hides the list until the next keystroke.
  const [active, setActive] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  if (last !== value) {
    setLast(value);
    setDraft(value ?? "");
  }
  const word = /([A-Za-z_][A-Za-z0-9_.]*)$/u.exec(draft)?.[1] ?? "";
  const suggestions = focused && !dismissed ? variablesAt(scan, rowOf()).filter((variable) => !word || (variable.name.toLowerCase().startsWith(word.toLowerCase()) && variable.name !== word)).slice(0, 8) : [];
  const commit = (next: string) => {
    if (next.trim() !== (value ?? "")) onChange(next.trim() === "" ? undefined : next.trim());
  };
  const complete = (name: string) => {
    setDraft(`${draft.slice(0, draft.length - word.length)}${name}`);
    setActive(-1);
  };
  return (
    <div className="space-y-1">
      <input
        value={draft}
        spellCheck={false}
        placeholder={placeholder ?? t("inspector.conditionPlaceholder")}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          setDraft(event.target.value);
          setActive(-1);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setActive(-1);
          commit(draft);
        }}
        onKeyDown={(event) => {
          if (isImeKey(event)) return;
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && suggestions.length > 0) {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) => (index < 0 ? (step > 0 ? 0 : suggestions.length - 1) : (index + step + suggestions.length) % suggestions.length));
          } else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && suggestions[active]) {
            event.preventDefault();
            complete(suggestions[active]!.name);
          } else if (event.key === "Tab" && !event.shiftKey && suggestions[0] && word) {
            event.preventDefault();
            complete(suggestions[0].name);
          } else if (event.key === "Escape" && suggestions.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            setDismissed(true);
            setActive(-1);
          } else if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
        className={cn(inputClass, "font-mono")}
      />
      {suggestions.length > 0 && (
        <div role="listbox" className="flex flex-wrap gap-1">
          {suggestions.map((variable, index) => (
            <button
              key={variable.name}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => complete(variable.name)}
              className={cn(
                "inline-flex h-5 items-center gap-1 rounded-[5px] px-1.5 font-mono text-xs text-cat-system",
                index === active ? "bg-cat-system/25 ring-1 ring-cat-system/50" : "bg-cat-system/10 hover:bg-cat-system/20",
              )}
            >
              {variable.name}
              <span className="text-faint-foreground">{variable.type}</span>
            </button>
          ))}
        </div>
      )}
      {focused && scan.variables.length === 0 && <p className="text-xs text-faint-foreground">{t("inspector.noVariables")}</p>}
    </div>
  );
}

/** A variable by name; with `type`, only variables of that type (and a new one is made with it). */
export function VariableField({value, onChange, type}: {value: string | undefined; onChange(value: string | undefined): void; type?: NewVariableType}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1">
        <Picker
          value={value}
          allowCustom
          onCommit={onChange}
          options={variablesAt(scan, rowOf()).filter((variable) => variable.kind !== "loop" && (!type || variable.type === type || variable.type === "unknown")).map((variable) => ({value: variable.name, label: <span className="font-mono">{variable.name}</span>, detail: valueLabel(t, variable.type), keywords: variable.name}))}
        />
      </span>
      {/* 新增變數: the field takes the new name and its declaration is written, one undo step. */}
      <CreateVariableButton onUse={(name) => onChange(name)} {...(type ? {allowed: [type]} : {})} />
    </span>
  );
}

function RouteField({value, onChange}: {value: string | undefined; onChange(value: string | undefined): void}) {
  const manifest = useProject((state) => state.manifest);
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  return <Picker value={value} allowCustom onCommit={onChange} options={routes.map((route) => ({value: route, label: <span className="font-mono">{route}</span>, detail: manifest?.uiEntryPoints?.[route]}))} />;
}

/** A project .pxeffect by name (what [transition effect=] and [effect] take). */
function EffectField({value, onChange, allowNone, placeholder}: {value: string | undefined; onChange(value: string | undefined): void; allowNone?: boolean; placeholder?: string}) {
  const t = useT(story);
  const files = useProject((state) => state.files);
  const options = useMemo<PickerOption[]>(() => [
    ...(allowNone ? [{value: "none", label: valueLabel(t, "none")}] : []),
    ...files.filter((file) => file.kind === "file" && file.path.endsWith(".pxeffect")).map((file) => {
      const name = file.path.split("/").pop()!.replace(/\.pxeffect$/u, "");
      return {value: name, label: <span className="font-mono">{name}</span>, keywords: name};
    }),
  ], [files, allowNone, t]);
  return <Picker value={value} allowCustom onCommit={onChange} placeholder={placeholder} options={options} />;
}

export function EnumField({values, value, placeholder, onChange, command, param}: {
  values: readonly string[];
  value: string | undefined;
  placeholder?: string;
  onChange(value: string | undefined): void;
  /** Where the values are words of their own ([particles layer=back] 角色後). */
  command?: string;
  param?: string;
}) {
  const t = useT(story);
  const word = (item: string) => valueLabel(t, item, command, param);
  if (values.length <= 4) {
    return (
      <Segmented
        value={value ?? placeholder}
        onChange={(next) => onChange(next)}
        className="w-full"
        options={values.map((item) => ({value: item, label: word(item), title: item}))}
      />
    );
  }
  // The written word finds an option when typed, but is not shown beside its name.
  return <Picker value={value} placeholder={placeholder} onCommit={onChange} allowCustom options={values.map((item) => ({value: item, label: word(item), keywords: item}))} />;
}

// Easing ----------------------------------------------------------------------------------

const c1 = 1.70158;
const c3 = c1 + 1;
function bounceOut(x: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
}
const curves: Record<string, (x: number) => number> = {
  linear: (x) => x,
  inQuad: (x) => x * x,
  outQuad: (x) => 1 - (1 - x) * (1 - x),
  inOutQuad: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2),
  inCubic: (x) => x ** 3,
  outCubic: (x) => 1 - (1 - x) ** 3,
  inOutCubic: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  inQuart: (x) => x ** 4,
  outQuart: (x) => 1 - (1 - x) ** 4,
  inOutQuart: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
  inSine: (x) => 1 - Math.cos((x * Math.PI) / 2),
  outSine: (x) => Math.sin((x * Math.PI) / 2),
  inOutSine: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
  inExpo: (x) => (x === 0 ? 0 : 2 ** (10 * x - 10)),
  outExpo: (x) => (x === 1 ? 1 : 1 - 2 ** (-10 * x)),
  inOutExpo: (x) => (x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2),
  inBack: (x) => c3 * x ** 3 - c1 * x * x,
  outBack: (x) => 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2,
  inOutBack: (x) => {
    const c2 = c1 * 1.525;
    return x < 0.5 ? ((2 * x) ** 2 * ((c2 + 1) * 2 * x - c2)) / 2 : ((2 * x - 2) ** 2 * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
  },
  inElastic: (x) => (x === 0 ? 0 : x === 1 ? 1 : -(2 ** (10 * x - 10)) * Math.sin((x * 10 - 10.75) * ((2 * Math.PI) / 3))),
  outElastic: (x) => (x === 0 ? 0 : x === 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  inBounce: (x) => 1 - bounceOut(1 - x),
  outBounce: bounceOut,
  smoothstep: (x) => x * x * (3 - 2 * x),
};

export function EaseCurve({name, size = 18, className}: {name: string | undefined; size?: number; className?: string}) {
  const curve = (name && curves[name]) || curves.linear!;
  const points = Array.from({length: 25}, (_, index) => {
    const x = index / 24;
    const y = curve(x);
    return `${(2 + x * (size - 4)).toFixed(2)},${(size - 3 - y * (size - 7)).toFixed(2)}`;
  }).join(" ");
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn("shrink-0 overflow-visible", className)} aria-hidden>
      <rect x="0.5" y="0.5" width={size - 1} height={size - 1} rx="3" className="fill-white/[0.04] stroke-white/10" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function EaseField({value, onChange, placeholder}: {value: string | undefined; onChange(value: string | undefined): void; placeholder?: string}) {
  return (
    <Picker
      value={value}
      placeholder={placeholder}
      onCommit={onChange}
      options={easeNames.map((name) => ({value: name, label: <span className="font-mono">{name}</span>, icon: <EaseCurve name={name} className="text-cat-stage" />}))}
      renderValue={() => (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <EaseCurve name={value ?? placeholder} className="text-cat-stage" />
          <span className={cn("truncate font-mono", !value && "text-faint-foreground")}>{value ?? placeholder ?? "—"}</span>
        </span>
      )}
    />
  );
}

/**
 * Tab takes the highlighted row of a Picker's list, as Enter does (the shared
 * Picker answers Enter only). Its list is portaled, but its key events still
 * pass through this element in React's tree; the Tab becomes that Enter.
 */
export function TabPicks({children}: {children: ReactNode}) {
  return (
    <div
      className="contents"
      onKeyDownCapture={(event) => {
        if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || isImeKey(event)) return;
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || !target.closest("[data-slot=popover-content]")) return;
        event.preventDefault();
        event.stopPropagation();
        target.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", code: "Enter", bubbles: true, cancelable: true}));
      }}
    >
      {children}
    </div>
  );
}

export function FieldGroup({children}: {children: ReactNode}) {
  return <div className="space-y-2.5">{children}</div>;
}

export type {ParamKind};
