import * as React from "react";
import {AlertTriangle, ChevronLeft, Clapperboard, Copy, Frame, Hash, Link2, Palette, Plus, Trash2, Type, UserRound, X, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {localeName, useLocale, useT} from "@/lib/i18n";
import {paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {commandSpec, type ParamSpec} from "@/lib/story/catalog";
import {depthNames} from "@/lib/story/camera-depth";
import {fieldReference} from "@/lib/story/macro-rows";
import {
  performanceDescription, performanceLanguages, performanceNamePattern, performanceStepCommands, pickWords, type Performance, type PerformanceParameter, type Words,
} from "@/lib/story/performances";
import {useProject} from "@/lib/project/store";
import {useStoryAssetNames} from "@/lib/project/assets";
import {Field, NumberInput, Picker, SwitchInput, TextInput, type PickerOption} from "@/components/studio/fields";
import {Button} from "@/components/ui/button";
import {IconButton, PanelBody, PanelHeader, Section, Segmented} from "@/components/studio/primitives";
import {InfoTip} from "@/components/studio/info-tip";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {ParamControl} from "@/workspaces/story/ParamFields";
import {useMotionT} from "../shared";
import {
  cameraStepMode, contentEnd, duplicateStep, freeParameterName, parameterKinds, parameterNamePattern, parseStep, readStepParam, removeStep, renameParameter, resizeStep,
  setCameraStepMode, setCameraStepMove, setLength, setStepCommand, stepParamApplies, stepTemplate, stepTiming, stepsNeedingWho, whoParameter, withStepParam,
  type PerformanceIssue, type StepCommand,
} from "./model";
import {fourLanguages} from "./actions";
import {readableMs} from "./PerformanceList";
import {usePerformanceEditor} from "./store";
import {stepIcon, stepTone, useStepWords} from "./words";

// The side panel: the selected step (its kind, start, and its command's own
// settings with the Story's controls, any of them taken from one of the
// performance's fields), or the performance itself (names in four
// languages, length, fields, and its name in the Story).

type Commit = (next: Performance, group?: string) => void;

const kindIcon: Record<string, LucideIcon> = {who: UserRound, number: Hash, color: Palette, text: Type};

/** Which of a performance's fields can stand in for a setting of this kind. */
function fitsKind(parameter: PerformanceParameter, kind: ParamSpec["kind"]): boolean {
  switch (parameter.kind) {
    case "who": return kind.type === "character" || (kind.type === "depth");
    case "number": return kind.type === "number" || kind.type === "integer";
    case "color": return kind.type === "color";
    default: return kind.type === "text" || kind.type === "enum" || kind.type === "asset" || kind.type === "identifier" || kind.type === "depth" || kind.type === "position";
  }
}

export function IssueList({issues, className}: {issues: readonly PerformanceIssue[]; className?: string}) {
  const t = useMotionT();
  if (issues.length === 0) return null;
  return (
    <div className={cn("space-y-1.5", className)}>
      {issues.map((issue, index) => (
        <div key={index} className="flex gap-2 rounded-md border border-warning/25 bg-warning/[0.07] px-2.5 py-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
          <div className="min-w-0 text-sm leading-snug">
            <p className="text-foreground">{t(issue.key, issue.values)}</p>
            <p className="text-muted-foreground">{t(issue.fix, issue.values)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A field of the performance standing in for a setting: its chip, and a way back to a value of its own. */
function FieldChip({parameter, onUnlink}: {parameter: PerformanceParameter | undefined; name: string; onUnlink(): void}) {
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const Icon = kindIcon[parameter?.kind ?? "text"] ?? Type;
  return (
    <span className={cn("flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-dashed px-2 text-sm",
      parameter ? "border-cat-system/45 bg-cat-system/[0.08] text-cat-system" : "border-warning/50 text-warning")}>
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{parameter ? t("perf.fieldValue", {name: pickWords(parameter.labels, locale) ?? parameter.name}) : t("perf.fieldMissing")}</span>
      <button type="button" aria-label={t("perf.unlink")} title={t("perf.unlink")} onClick={onUnlink} className="flex size-5 shrink-0 items-center justify-center rounded text-current/70 hover:bg-white/10">
        <X className="size-3" />
      </button>
    </span>
  );
}

/** Who a step is about: one of the performance's who fields, a character, or the background and the like. */
function TargetPicker({spec, command, value, onChange, parameters}: {
  spec: ParamSpec;
  command: string;
  value: string | undefined;
  onChange(value: string | undefined): void;
  parameters: readonly PerformanceParameter[];
}) {
  const ts = useT(story);
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const characters = useProject((state) => state.characters);
  const kind = spec.kind;
  const targets = kind.type === "character" && kind.allowTargets ? kind.targets ?? ["bg"] : [];
  const options: PickerOption[] = [
    ...parameters.filter((parameter) => parameter.kind === "who").map((parameter) => ({
      value: `%${parameter.name}`, label: t("perf.fieldValue", {name: pickWords(parameter.labels, locale) ?? parameter.name}),
      icon: <UserRound className="size-3.5 text-cat-system" strokeWidth={1.75} />, group: t("perf.fields"),
    })),
    ...characters.map((character) => ({value: character.alias, label: character.displayName, keywords: character.doc?.aliases.join(" "), group: t("perf.characters")})),
    ...targets.map((target) => ({value: target, label: valueLabel(ts, target, command, spec.name), group: t("perf.otherTargets")})),
  ];
  return <Picker value={value} options={options} allowCustom onCommit={onChange} emptyLabel={spec.required ? undefined : t("perf.nobody")} placeholder={t("perf.pickWho")} />;
}

/** How far ([depth]'s far/back/stage/near or a number), or for the camera's focus, someone's depth. */
function DepthPicker({value, onChange, parameters, allowWho}: {
  value: string | undefined;
  onChange(value: string | undefined): void;
  parameters: readonly PerformanceParameter[];
  allowWho: boolean;
}) {
  const ts = useT(story);
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const characters = useProject((state) => state.characters);
  const options: PickerOption[] = [
    ...Object.entries(depthNames).map(([name, depth]) => ({value: name, label: valueLabel(ts, name, "depth", "value"), detail: String(depth)})),
    ...(allowWho ? parameters.filter((parameter) => parameter.kind === "who").map((parameter) => ({
      value: `%${parameter.name}`, label: t("perf.fieldValue", {name: pickWords(parameter.labels, locale) ?? parameter.name}), group: t("perf.fields"),
    })) : []),
    ...(allowWho ? characters.map((character) => ({value: character.alias, label: character.displayName, group: t("perf.characters")})) : []),
  ];
  return <Picker value={value} options={options} allowCustom onCommit={onChange} placeholder={t("perf.depthHint")} />;
}

function StepField({spec, command, text, parameters, onWrite}: {
  spec: ParamSpec;
  command: string;
  text: string;
  parameters: readonly PerformanceParameter[];
  onWrite(param: string, value: string | undefined): void;
}) {
  const ts = useT(story);
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const value = readStepParam(text, spec.name);
  const linked = fieldReference(value);
  const fits = parameters.filter((parameter) => fitsKind(parameter, spec.kind));
  const label = paramLabel(ts, spec.name, command);
  const change = (next: string | undefined) => onWrite(spec.name, next);
  const kind = spec.kind;
  let control: React.ReactNode;
  if (linked && !(kind.type === "character" || kind.type === "depth")) {
    control = <FieldChip name={linked} parameter={parameters.find((parameter) => parameter.name === linked)} onUnlink={() => change(undefined)} />;
  } else if (kind.type === "character") {
    control = <TargetPicker spec={spec} command={command} value={value} onChange={change} parameters={parameters} />;
  } else if (kind.type === "depth") {
    control = <DepthPicker value={value} onChange={change} parameters={parameters} allowWho={command === "camera"} />;
  } else {
    control = <ParamControl spec={spec} value={value} onChange={change} read={(name) => readStepParam(text, name)} command={command} />;
  }
  const stacked = kind.type === "asset" || kind.type === "duration" || kind.type === "position" || (kind.type === "enum" && kind.look !== undefined && kind.look !== "place");
  const linkable = fits.length > 0 && !(kind.type === "character" || kind.type === "depth");
  return (
    <Field label={label} stacked={stacked} onReset={value !== undefined && !spec.required ? () => change(undefined) : undefined}
      hint={spec.required && value === undefined ? t("perf.required") : undefined}>
      <div className="flex min-w-0 items-start gap-1">
        <div className="min-w-0 flex-1">{control}</div>
        {linkable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon={Link2} label={t("perf.useField")} active={linked !== null} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs text-faint-foreground">{t("perf.useFieldHint")}</DropdownMenuLabel>
              {fits.map((parameter) => {
                const Icon = kindIcon[parameter.kind] ?? Type;
                return (
                  <DropdownMenuItem key={parameter.name} onSelect={() => change(`%${parameter.name}`)}>
                    <Icon /> {pickWords(parameter.labels, locale) ?? parameter.name}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </Field>
  );
}

function StepPanel({performance, index, editable, onCommit, onBack, issues}: {
  performance: Performance;
  index: number;
  editable: boolean;
  onCommit: Commit;
  onBack(): void;
  issues: readonly PerformanceIssue[];
}) {
  const t = useMotionT();
  const ts = useT(story);
  const words = useStepWords(performance);
  const ses = useStoryAssetNames("se");
  const step = performance.steps[index]!;
  const block = parseStep(step.command);
  const command = block?.name ?? "";
  const spec = commandSpec(command);
  const Icon = stepIcon(command);
  const timing = stepTiming(step.command);
  const write = (param: string, value: string | undefined) => onCommit(setStepCommand(performance, index,
    command === "camera" && param === "move" ? setCameraStepMove(step.command, value) : withStepParam(step.command, param, value)), `param:${index}:${param}`);
  const cameraMode = command === "camera" ? cameraStepMode(step.command) : null;
  const retype = (next: StepCommand) => {
    if (next === command) return;
    let doc = performance;
    let who = doc.parameters.find((parameter) => parameter.kind === "who")?.name;
    // [act] and [move] are about someone: the performance gets a who field for them.
    if (!who && stepsNeedingWho.has(next)) {
      doc = {...doc, parameters: [...doc.parameters, whoParameter(false)]};
      who = "who";
    }
    onCommit(setStepCommand(doc, index, stepTemplate(next, {who, se: ses[0]?.name})));
  };
  // How long it plays has its own control (a flash's cycles and an act's segments scale to fit); a step never waits.
  // Only what does something in this step: a camera move shows no x, y or zoom.
  const params = (spec?.params ?? []).filter((param) => param.name !== "wait" && param.name !== "duration" && param.name !== "image" &&
    (param.name !== "value" || command === "depth") && stepParamApplies(command, step.command, param.name));
  const main = params.filter((param) => !param.advanced || param.name === "ease");
  const more = params.filter((param) => param.advanced && param.name !== "ease");
  const options: PickerOption[] = performanceStepCommands.map((name) => {
    const StepIcon = stepIcon(name);
    return {value: name, label: words.name(name), icon: <StepIcon className={cn("size-3.5", stepTone(name).text)} strokeWidth={1.75} />};
  });
  return (
    <>
      <PanelHeader>
        <button type="button" onClick={onBack} className="-ml-1.5 inline-flex h-7 min-w-0 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
          <ChevronLeft className="size-3.5" strokeWidth={1.75} /> <span className="truncate">{t("perf.settings")}</span>
        </button>
        {editable && (
          <>
            <IconButton icon={Copy} label={t("perf.duplicateStep")} onClick={() => onCommit(duplicateStep(performance, index).performance)} />
            <IconButton icon={Trash2} label={t("perf.deleteStep")} tone="danger" onClick={() => onCommit(removeStep(performance, index))} />
          </>
        )}
      </PanelHeader>
      <PanelBody>
        <fieldset disabled={!editable} className="contents">
          <div className="space-y-2.5 p-3">
            <div className="flex items-center gap-2">
              <Icon className={cn("size-4", stepTone(command).text)} strokeWidth={1.75} />
              <span className="text-sm font-semibold text-foreground">{command ? words.name(command) : t("perf.badStep")}</span>
              <span className="ml-auto text-xs text-faint-foreground tabular-nums">{t("perf.plays", {length: readableMs(timing.durationMs)})}</span>
            </div>
            <IssueList issues={issues} />
            <Field label={t("perf.type")}>
              <Picker value={command || undefined} options={options} onCommit={(next) => next && retype(next as StepCommand)} />
            </Field>
            {cameraMode && (
              <Segmented value={cameraMode} className="w-full"
                options={[{value: "move", label: ts("cam.mode.move"), icon: Clapperboard}, {value: "shot", label: ts("cam.mode.shot"), icon: Frame}]}
                onChange={(next) => onCommit(setStepCommand(performance, index, setCameraStepMode(step.command, next)))} />
            )}
            <Field label={t("perf.start")} hint={t("perf.startHint")}>
              <NumberInput value={step.at} min={0} max={performance.length} step={50} unit="ms"
                onCommit={(next) => onCommit({...performance, steps: performance.steps.map((item, at) => (at === index ? {...item, at: Math.min(performance.length, Math.max(0, Math.round(next ?? 0)))} : item))})} />
            </Field>
            <Field label={t("perf.length")} hint={timing.resizable && !timing.written ? t("perf.defaultTime") : undefined}>
              {timing.resizable ? (
                <NumberInput value={timing.durationMs} min={0} max={60000} step={50} unit="ms"
                  onCommit={(next) => next !== undefined && onCommit(resizeStep(performance, index, next))} />
              ) : <span className="text-sm text-muted-foreground">{t("perf.instant")}</span>}
            </Field>
            {block && main.map((param) => (
              <StepField key={param.name} spec={param} command={command} text={step.command} parameters={performance.parameters} onWrite={write} />
            ))}
          </div>
          {block && more.length > 0 && (
            <Section title={t("perf.more")} defaultOpen={false}>
              {more.map((param) => <StepField key={param.name} spec={param} command={command} text={step.command} parameters={performance.parameters} onWrite={write} />)}
            </Section>
          )}
          <Section title={<span className="inline-flex items-center gap-1">{t("perf.source")}<InfoTip label={t("perf.source")}>{t("perf.sourceHint")}</InfoTip></span>} defaultOpen={!block}>
            <TextInput value={step.command} mono onCommit={(next) => next.trim() && onCommit(setStepCommand(performance, index, next.trim()))} aria-label={t("perf.source")} />
          </Section>
        </fieldset>
      </PanelBody>
    </>
  );
}

/** Four inputs, one per language a performance is named in. */
function WordsFields({value, onCommit, required}: {value: Words | undefined; onCommit(next: Words): void; required?: boolean}) {
  return (
    <div className="space-y-1.5">
      {performanceLanguages.map((language) => (
        <Field key={language} label={localeName(language)}>
          <TextInput value={value?.[language]} onCommit={(next) => onCommit({...(value ?? {}), [language]: next.trim()})}
            aria-invalid={required && !(value?.[language] ?? "").trim() ? true : undefined}
            className={cn(required && !(value?.[language] ?? "").trim() && "ring-1 ring-warning/60")} />
        </Field>
      ))}
    </div>
  );
}

function ParameterRow({performance, index, editable, onCommit, issues}: {
  performance: Performance;
  index: number;
  editable: boolean;
  onCommit: Commit;
  issues: readonly PerformanceIssue[];
}) {
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const [open, setOpen] = React.useState(false);
  const parameter = performance.parameters[index]!;
  const Icon = kindIcon[parameter.kind] ?? Type;
  const uses = performance.steps.filter((step) => new RegExp(`%${parameter.name}(?![A-Za-z0-9_])`, "u").test(step.command)).length;
  const update = (patch: Partial<PerformanceParameter>, group?: string) =>
    onCommit({...performance, parameters: performance.parameters.map((item, at) => (at === index ? {...item, ...patch} : item))}, group);
  const optional = parameter.default !== undefined;
  return (
    <div className="rounded-md border border-edge">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <Icon className="size-3.5 shrink-0 text-cat-system" strokeWidth={1.75} />
          <span className="min-w-0 truncate text-sm text-foreground">{pickWords(parameter.labels, locale) ?? parameter.name}</span>
          <span className="shrink-0 text-xs text-faint-foreground">{t(`perf.kind.${parameter.kind as "who"}`)}{optional ? ` · ${t("perf.optional")}` : ""}</span>
          {issues.length > 0 && <AlertTriangle className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} />}
        </button>
        <span className="shrink-0 text-xs text-faint-foreground">{t("perf.uses", {count: uses})}</span>
        {editable && <IconButton icon={Trash2} label={t("perf.deleteField")} tone="danger"
          onClick={() => onCommit({...performance, parameters: performance.parameters.filter((_, at) => at !== index)})} />}
      </div>
      {open && (
        <div className="space-y-2 border-t border-edge p-2">
          <IssueList issues={issues} />
          <Field label={t("perf.kind")}>
            <Segmented value={parameter.kind} className="w-full" options={parameterKinds.map((kind) => ({value: kind, label: t(`perf.kind.${kind}`)}))}
              onChange={(kind) => update({kind})} />
          </Field>
          <WordsFields value={parameter.labels} required onCommit={(labels) => update({labels})} />
          <Field label={t("perf.optional")} hint={t("perf.optionalHint")}>
            <SwitchInput value={optional} onCommit={(next) => update({default: next ? "" : undefined})} />
          </Field>
          {optional && (
            <Field label={t("perf.defaultValue")}>
              <TextInput value={parameter.default} onCommit={(next) => update({default: next})} placeholder={t("perf.empty")} />
            </Field>
          )}
          <Field label={t("perf.fieldName")} hint={t("perf.fieldNameHint")}>
            <TextInput value={parameter.name} mono onCommit={(next) => {
              const name = next.trim().toLowerCase();
              if (parameterNamePattern.test(name) && !performance.parameters.some((item, at) => at !== index && item.name === name))
                onCommit(renameParameter(performance, parameter.name, name));
            }} />
          </Field>
        </div>
      )}
    </div>
  );
}

function PerformancePanel({performance, editable, onCommit, issues, others, onDuplicate, rel}: {
  performance: Performance;
  editable: boolean;
  onCommit: Commit;
  issues: readonly PerformanceIssue[];
  others: readonly string[];
  onDuplicate(): void;
  rel?: string;
}) {
  const t = useMotionT();
  const locale = useLocale((state) => state.locale);
  const [name, setName] = React.useState(performance.name);
  React.useEffect(() => setName(performance.name), [performance.name]);
  const nameProblem = !performanceNamePattern.test(name) ? t("perf.issue.name") : others.includes(name) ? t("perf.issue.nameTaken", {name}) : null;
  const general = issues.filter((issue) => issue.step === undefined && issue.parameter === undefined);
  const addField = (kind: (typeof parameterKinds)[number]) => {
    const fresh: PerformanceParameter = kind === "who" && !performance.parameters.some((item) => item.name === "who")
      ? whoParameter(true)
      : {name: freeParameterName(performance, kind === "who" ? "who" : kind === "number" ? "amount" : kind), kind, labels: fourLanguages(`perf.kind.${kind}`), default: ""};
    onCommit({...performance, parameters: [...performance.parameters, fresh]});
  };
  const end = contentEnd(performance);
  return (
    <>
      <PanelHeader title={t("perf.settings")} />
      <PanelBody>
        {!editable && (
          <div className="hairline-b space-y-2 p-3">
            <p className="text-sm text-muted-foreground">{t("perf.readOnly")}</p>
            <Button size="sm" className="w-full" onClick={onDuplicate}><Copy className="size-3.5" /> {t("perf.duplicateToEdit")}</Button>
          </div>
        )}
        <fieldset disabled={!editable} className="contents">
          {general.length > 0 && <IssueList issues={general} className="p-3 pb-0" />}
          <Section title={t("perf.names")}>
            <WordsFields value={performance.labels} required onCommit={(labels) => onCommit({...performance, labels}, "labels")} />
          </Section>
          <Section title={t("perf.description")} defaultOpen={false}>
            <WordsFields value={performance.description} onCommit={(description) => {
              const filled = Object.values(description).some((text) => text.trim() !== "");
              const next = {...performance};
              if (filled) next.description = description;
              else delete next.description;
              onCommit(next, "description");
            }} />
          </Section>
          <Section title={t("perf.timing")}>
            <Field label={t("perf.length")} hint={t("perf.lengthHint")}>
              <NumberInput value={performance.length} min={50} max={60000} step={50} unit="ms" onCommit={(next) => onCommit(setLength(performance, next ?? performance.length))} />
            </Field>
            {editable && end > 0 && end !== performance.length && (
              <button type="button" onClick={() => onCommit(setLength(performance, Math.min(60000, end)))} className="text-sm text-blue hover:underline">
                {t("perf.fitLength", {length: readableMs(Math.min(60000, end))})}
              </button>
            )}
          </Section>
          <Section title={<span className="inline-flex items-center gap-1">{t("perf.fields")}<InfoTip label={t("perf.fields")}>{t("perf.fieldsHint")}</InfoTip></span>} actions={editable ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton icon={Plus} label={t("perf.addField")} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {parameterKinds.map((kind) => {
                  const Icon = kindIcon[kind]!;
                  return <DropdownMenuItem key={kind} onSelect={() => addField(kind)}><Icon /> {t(`perf.kind.${kind}`)}</DropdownMenuItem>;
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined}>
            {performance.parameters.length === 0 && <p className="text-sm text-faint-foreground">{t("perf.noFields")}</p>}
            <div className="space-y-1.5">
              {performance.parameters.map((parameter, index) => (
                <ParameterRow key={`${index}:${parameter.name}`} performance={performance} index={index} editable={editable} onCommit={onCommit}
                  issues={issues.filter((issue) => issue.parameter === index)} />
              ))}
            </div>
          </Section>
          <Section title={t("perf.advanced")} defaultOpen={false}>
            <Field label={t("perf.storyName")} hint={t("perf.storyNameHint")} stacked>
              <TextInput value={name} mono onCommit={(next) => {
                const clean = next.trim().toLowerCase();
                setName(clean);
                // Its Story lines follow, in the same undo step.
                if (performanceNamePattern.test(clean) && !others.includes(clean) && clean !== performance.name)
                  usePerformanceEditor.getState().commit({...performance, name: clean}, undefined, {from: performance.name, to: clean});
              }} />
            </Field>
            {nameProblem && <p className="text-sm text-warning">{nameProblem}</p>}
            {rel && <p className="truncate text-xs text-faint-foreground" title={rel}>{t("perf.file", {file: rel})}</p>}
          </Section>
        </fieldset>
        {performanceDescription(performance, locale) && !editable && (
          <p className="px-3 py-3 text-sm leading-snug text-muted-foreground">{performanceDescription(performance, locale)}</p>
        )}
      </PanelBody>
    </>
  );
}

export function PerformanceInspector({performance, editable, selected, onSelect, onCommit, issues, others, onDuplicate, rel}: {
  performance: Performance;
  editable: boolean;
  selected: number | null;
  onSelect(index: number | null): void;
  onCommit: Commit;
  issues: readonly PerformanceIssue[];
  others: readonly string[];
  onDuplicate(): void;
  rel?: string;
}) {
  if (selected !== null && performance.steps[selected]) {
    return <StepPanel performance={performance} index={selected} editable={editable} onCommit={onCommit} onBack={() => onSelect(null)}
      issues={issues.filter((issue) => issue.step === selected)} />;
  }
  return <PerformancePanel performance={performance} editable={editable} onCommit={onCommit} issues={issues} others={others} onDuplicate={onDuplicate} rel={rel} />;
}
