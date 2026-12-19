import {useMemo, useState, type ReactNode} from "react";
import {ArrowUpRight, Check, ChevronDown, CircleAlert, Puzzle, RotateCcw, Server, TriangleAlert, X} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT, type Locale, type MessageTable, type Translate as TranslateOf} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {useScreenContract} from "@/lib/screens/client";
import {actionArgument, type ArgumentType} from "@/lib/screens/actions";
import {
  actionStatus, argumentFromDefault, checkArguments, formatArgument, isPlaceholder, placeholdersFor, resourceFilterOf,
  type ActionSource, type ActionStatus, type ArgumentIssue, type CatalogAction,
} from "@/lib/screens/action-catalog";
import {useActionCatalog} from "@/lib/screens/use-action-catalog";
import type {ExtensionParameter} from "@/lib/extensions/manifest";
import {useParameterOptions} from "@/lib/extensions/options";
import {filterHasGlobs, resourceMatcher} from "@/lib/extensions/patterns";
import {studioExtensions} from "@/lib/i18n/messages/studio-extensions";
import type {JsonValue} from "@/lib/screens/model";
import {ColorInput, NumberInput, Picker, TextInput, inputClass, type PickerOption} from "@/components/studio/fields";
import {parseHex, toHex} from "@/components/studio/color-picker";
import {Segmented} from "@/components/studio/primitives";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {FileField, ImagePathField, PairField, RectField, actionCategoryLabel, actionLabel} from "./fields";
import {screenActions} from "@/lib/i18n/messages/screen-actions";
import {readStoryEntry} from "@/lib/story/scene-targets";
import {useProjectScan} from "@/workspaces/story/scan";

// The action a button runs: the stock Player's actions, plus the Actions the
// project's registered extensions and its host contract declare, each with
// an editor for every argument its manifest types. Checks follow the
// Authoring SDK's (PXBUILD1060–1064), so problems show while editing.

export interface ActionValue {
  id: string;
  arguments?: Record<string, JsonValue>;
}

type ScreenKey = typeof screens extends MessageTable<infer K> ? K : never;
type Translate = TranslateOf<ScreenKey>;

/** Where the extension (or host contract) that declares an Action is edited. */
export function revealSource(source: ActionSource | undefined, id?: string) {
  const nav = useNav.getState();
  if (!source) nav.show({workspace: "extensions"});
  else if (source.kind === "host") nav.show({workspace: "extensions", item: "host"});
  else nav.show({workspace: "extensions", path: source.path, item: id});
}

export function sourceLabel(t: Translate, source: ActionSource): string {
  return source.kind === "host" ? t("action.group.host") : source.extensionId;
}

/** Picks an action and edits its arguments. */
export function ActionField({value, onCommit, routes, inTemplate}: {
  value: ActionValue | undefined;
  onCommit(value: ActionValue | undefined): void;
  routes: string[];
  inTemplate?: boolean;
}) {
  const contract = useScreenContract((state) => state.contract);
  const catalog = useActionCatalog();
  const status = value ? actionStatus(value.id, catalog, contract.playerActions, catalog.playerNamespaces) : undefined;
  const declared = status?.kind === "declared" || status?.kind === "unregistered" ? status.action : undefined;
  const argument = value && status?.kind === "player" ? actionArgument(contract.playerActions, value.id) : undefined;
  const args = value?.arguments ?? {};

  const choose = (id: string | undefined) => {
    if (!id) return onCommit(undefined);
    if (id === value?.id) return;
    // Arguments the new action also takes (same name and type) carry over.
    const next = catalog.declared.get(id);
    const kept: Record<string, JsonValue> = {};
    if (next && value && declared) for (const parameter of next.parameters) {
      const old = declared.parameters.find((item) => item.name === parameter.name);
      if (old && old.type === parameter.type && args[parameter.name] !== undefined) kept[parameter.name] = args[parameter.name]!;
    }
    onCommit({id, arguments: kept});
  };

  return (
    <div className="space-y-1.5">
      <ActionPicker value={value?.id} status={status} onChoose={choose} />
      {value && status && <StatusNote id={value.id} status={status} />}
      {value && storyEntryActions.has(value.id) && (
        <StoryEntryField value={typeof args.argument === "string" ? args.argument : undefined} onCommit={(entry) => onCommit({id: value.id, arguments: entry ? {argument: entry} : {}})} />
      )}
      {value && argument && !storyEntryActions.has(value.id) && (
        <PlayerArgumentEditor
          id={value.id}
          type={argument.type}
          name={argument.key}
          value={args[argument.key]}
          onCommit={(next) => onCommit({id: value.id, arguments: next === undefined ? {} : {[argument.key]: next}})}
          routes={routes}
          options={Object.keys(contract.options)}
          inTemplate={inTemplate}
        />
      )}
      {value && declared && (
        <ActionArguments action={declared} args={args} inTemplate={inTemplate ?? false} routes={routes}
          onCommit={(next) => onCommit({id: value.id, arguments: next})} />
      )}
      {value && !argument && !declared && Object.keys(args).length > 0 && (
        <p className="break-all font-mono text-xs text-faint-foreground">{JSON.stringify(args)}</p>
      )}
    </div>
  );
}

/** Starts the game at a scene, or at a label of a scene (`scene:label`): the Player's story.start (engine d80ed6f3). */
const storyEntryAction = "story.start";
/** Buttons made before story.start (replay.launch, the replay screen's action) show the same scene picker. */
const storyEntryActions = new Set([storyEntryAction, "replay.launch"]);

/** 開始場景… / 跳到標籤…: the scene, then optionally one of its labels, picked by name. */
function StoryEntryField({value, onCommit}: {value: string | undefined; onCommit(entry: string | undefined): void}) {
  const t = useT(screenActions);
  const scenes = useProject((state) => state.scenes);
  const scan = useProjectScan(true);
  // Written as the Player documents it (a scene id, or `scene:label`); the compiler's own names read back too (lib/story/scene-targets.ts).
  const read = readStoryEntry(value, scan.labels);
  const scene = read?.scene ?? "";
  const label = read?.label;
  const labels = (scan.labels.get(scene) ?? []).filter((item) => item !== "top");
  return (
    <div className="space-y-1.5">
      <div>
        <span className="mb-1 block text-xs text-faint-foreground">{t("action.scene")}</span>
        <Picker value={scene || undefined} placeholder={t("action.pickScene")} onCommit={(next) => onCommit(next || undefined)}
          options={scenes.map((item) => ({value: item.id, label: item.title || item.id, detail: item.title && item.title !== item.id ? item.id : undefined}))} />
      </div>
      {scene && (
        <div>
          <span className="mb-1 block text-xs text-faint-foreground">{t("action.label")}</span>
          <Picker value={label} emptyLabel={t("action.fromStart")} placeholder={t("action.fromStart")} onCommit={(next) => onCommit(next ? `${scene}:${next}` : scene)}
            options={labels.map((item) => ({value: item, label: `*${item}`}))} />
        </div>
      )}
    </div>
  );
}

// The picker ------------------------------------------------------------------------------

interface Row {
  id: string;
  label: string;
  description?: string;
  search: string;
}

interface Group {
  key: string;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  rows: Row[];
}

function ActionPicker({value, status, onChoose}: {value: string | undefined; status: ActionStatus | undefined; onChoose(id: string | undefined): void}) {
  const t = useT(screens);
  const tq = useT(screenActions);
  const locale = useLocale((state) => state.locale);
  const table = useScreenContract((state) => state.contract.playerActions);
  const catalog = useActionCatalog();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const groups = useMemo<Group[]>(() => {
    const list: Group[] = catalog.groups.map((group) => ({
      key: group.key,
      title: group.source.kind === "host" ? t("action.group.host") : group.source.extensionId,
      subtitle: group.source.kind === "host" ? "prismatix.json" : group.source.rel,
      icon: group.source.kind === "host" ? <Server className="size-3" strokeWidth={1.75} /> : <Puzzle className="size-3" strokeWidth={1.75} />,
      rows: group.actions.map((action) => ({
        id: action.id,
        label: action.displayName ?? action.id,
        description: action.description,
        search: `${action.id} ${action.displayName ?? ""} ${action.description ?? ""} ${action.category ?? ""} ${group.source.kind === "host" ? "host" : group.source.extensionId}`.toLowerCase(),
      })),
    }));
    const player = new Map<string, Row[]>();
    for (const [id, spec] of Object.entries(table)) {
      const label = actionLabel(locale, id);
      const rows = player.get(spec.category) ?? [];
      rows.push({id, label, search: `${id} ${label} ${spec.category}`.toLowerCase()});
      player.set(spec.category, rows);
    }
    for (const [category, rows] of player) list.push({key: `player:${category}`, title: actionCategoryLabel(locale, category), subtitle: t("action.group.player"), rows});
    // What a menu button most often does, first and in words (B1): start a scene or a label, open a screen.
    const quick: Row[] = [
      {id: storyEntryAction, label: tq("action.startScene"), description: tq("action.startScene.hint"), search: `${storyEntryAction} ${tq("action.startScene")} ${tq("action.jumpLabel")} scene label`.toLowerCase()},
      {id: "screen.open", label: tq("action.openScreen"), description: tq("action.openScreen.hint"), search: `screen.open ${tq("action.openScreen")} screen route`.toLowerCase()},
    ];
    return [{key: "quick", title: tq("action.quick"), rows: quick}, ...list];
  }, [catalog.groups, table, locale, t, tq]);

  const lowered = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({...group, rows: lowered ? group.rows.filter((row) => row.search.includes(lowered) || group.title.toLowerCase().includes(lowered)) : group.rows}))
    .filter((group) => group.rows.length > 0);
  const custom = query.trim() && !groups.some((group) => group.rows.some((row) => row.id === query.trim())) ? query.trim() : undefined;
  // A typed id that matches nothing is offered last, so Enter takes the best match.
  const flat = [...shown.flatMap((group) => group.rows.map((row) => row.id)), ...(custom ? [custom] : [])];

  const choose = (id: string | undefined) => {
    onChoose(id);
    setOpen(false);
    setQuery("");
  };

  const current = value ? describe(value, status, locale) : undefined;
  let index = 0;
  return (
    <Popover open={open} onOpenChange={(next) => {
      setOpen(next);
      setActive(0);
    }}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(inputClass, "flex h-auto min-h-7 items-center gap-1.5 py-1 text-left")} data-testid="action-picker">
          {current ? (
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                {current.icon}
                <span className="truncate">{current.label}</span>
              </span>
              {/* The Player's own actions read by name only; an extension's shows its id (C4). */}
              {current.label !== value && status?.kind !== "player" && <span className="block truncate font-mono text-xs text-faint-foreground">{value}</span>}
            </span>
          ) : <span className="min-w-0 flex-1 truncate text-faint-foreground">{t("action.choose")}</span>}
          <ChevronDown className="ml-auto size-3 shrink-0 text-faint-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(23.75rem,calc(100vw-1.5rem))] p-1" align="end" side="left" sideOffset={8}>
        <input
          autoFocus
          value={query}
          placeholder={t("action.search")}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((item) => Math.min(flat.length - 1, item + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((item) => Math.max(0, item - 1));
            } else if (event.key === "Enter" && !isImeKey(event)) {
              event.preventDefault();
              if (flat[active]) choose(flat[active]);
            }
          }}
          className="field mb-1 h-7 w-full rounded-md px-2 text-sm outline-none placeholder:text-faint-foreground"
        />
        <div className="max-h-[26.25rem] overflow-y-auto">
          <button type="button" onClick={() => choose(undefined)} className="flex h-7 w-full items-center rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-white/[0.06]">
            {t("action.none")}
          </button>
          {shown.map((group) => (
            <div key={group.key} className="pt-1">
              <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-xs text-faint-foreground">
                {group.icon}
                <span className="font-medium text-muted-foreground">{group.title}</span>
                {group.subtitle && <span className="min-w-0 truncate font-mono">{group.subtitle}</span>}
              </div>
              {group.rows.map((row) => {
                const at = index++;
                return (
                  <PickerRow key={`${group.key}:${row.id}`} active={active === at} selected={row.id === value} onHover={() => setActive(at)} onClick={() => choose(row.id)}
                    label={row.label} id={row.label !== row.id && group.key !== "quick" ? row.id : undefined} description={row.description} />
                );
              })}
            </div>
          ))}
          {custom && (
            <div className="pt-1">
              <PickerRow active={active === flat.length - 1} selected={false} onHover={() => setActive(flat.length - 1)} onClick={() => choose(custom)}
                label={t("action.useCustom", {id: custom})} id={undefined} />
            </div>
          )}
          {flat.length === 0 && <p className="px-2 py-4 text-center text-xs text-faint-foreground">{t("field.noMatch")}</p>}
        </div>
        {catalog.groups.length === 0 && (
          <button type="button" onClick={() => {
            setOpen(false);
            revealSource(undefined);
          }} className="mt-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-faint-foreground hover:bg-white/[0.04] hover:text-foreground">
            <Puzzle className="size-3 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 flex-1">{t("action.noExtensions")}</span>
            <ArrowUpRight className="size-3 shrink-0" />
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function PickerRow({active, selected, onHover, onClick, label, id, description}: {
  active: boolean; selected: boolean; onHover(): void; onClick(): void; label: string; id: string | undefined; description?: string;
}) {
  return (
    <button
      type="button"
      onMouseEnter={onHover}
      onClick={onClick}
      ref={(element) => {
        if (active && element) element.scrollIntoView({block: "nearest"});
      }}
      className={cn("flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-sm", active ? "bg-white/[0.07] text-foreground" : "text-muted-foreground")}
    >
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate">{label}</span>
          {id && <span className="ml-auto shrink-0 font-mono text-xs text-faint-foreground">{id}</span>}
        </span>
        {description && <span className="line-clamp-2 text-xs leading-snug text-faint-foreground">{description}</span>}
      </span>
      {selected && <Check className="mt-0.5 size-3 shrink-0 text-blue" />}
    </button>
  );
}

function describe(id: string, status: ActionStatus | undefined, locale: Locale): {label: string; icon?: ReactNode} {
  if (status?.kind === "declared" || status?.kind === "unregistered") {
    const icon = status.action.source.kind === "host" ? <Server className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} /> : <Puzzle className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} />;
    return {label: status.action.displayName ?? id, icon};
  }
  if (status?.kind === "player") return {label: actionLabel(locale, id)};
  if (status?.kind === "unknown" || status?.kind === "notPlayer") return {label: id, icon: <TriangleAlert className="size-3 shrink-0 text-warning" strokeWidth={1.75} />};
  return {label: id};
}

/** Why an action will not run as authored, with the way to fix it. */
function StatusNote({id, status}: {id: string; status: ActionStatus}) {
  const t = useT(screens);
  if (status.kind === "player" || status.kind === "declared") return null;
  const namespace = id.includes(".") ? id.slice(0, id.indexOf(".")) : id;
  const message = status.kind === "unregistered"
    ? t("action.status.unregistered", {file: status.action.source.kind === "extension" ? status.action.source.rel : "", id})
    : status.kind === "notPlayer" ? t("action.status.notPlayer", {id, namespace}) : t("action.status.unknown", {id});
  const error = status.kind === "notPlayer";
  return (
    <div className={cn("flex gap-1.5 rounded-md px-2 py-1.5 text-sm leading-relaxed", error ? "bg-danger/[0.08] text-danger" : "bg-warning/[0.07] text-warning")} data-testid="action-status">
      {error ? <CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} /> : <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />}
      <span className="min-w-0 flex-1">
        {message}
        {status.kind !== "notPlayer" && (
          <button type="button" onClick={() => revealSource(status.kind === "unregistered" ? status.action.source : undefined, id)}
            className="ml-1 inline-flex items-center gap-0.5 font-medium underline-offset-2 hover:underline">
            {t(status.kind === "unregistered" ? "action.registerIn" : "action.openExtensions")}<ArrowUpRight className="size-3" />
          </button>
        )}
      </span>
    </div>
  );
}

// Declared arguments -----------------------------------------------------------------------

function ActionArguments({action, args, inTemplate, routes, onCommit}: {
  action: CatalogAction;
  args: Record<string, JsonValue>;
  inTemplate: boolean;
  routes: string[];
  onCommit(args: Record<string, JsonValue>): void;
}) {
  const t = useT(screens);
  const issues = checkArguments(action, args, inTemplate);
  const byName = new Map<string, ArgumentIssue>();
  for (const issue of issues) if (!byName.has(issue.parameter)) byName.set(issue.parameter, issue);
  const extra = Object.keys(args).filter((name) => !action.parameters.some((parameter) => parameter.name === name));
  const set = (name: string, next: JsonValue | undefined) => {
    const copy: Record<string, JsonValue> = {...args};
    if (next === undefined) delete copy[name];
    else copy[name] = next;
    onCommit(copy);
  };
  return (
    <div className="space-y-2.5 rounded-md bg-white/[0.025] p-2 ring-1 ring-inset ring-white/[0.06]" data-testid="action-arguments">
      <div className="flex items-center gap-1.5 text-xs text-faint-foreground">
        {action.source.kind === "host" ? <Server className="size-3 shrink-0" strokeWidth={1.75} /> : <Puzzle className="size-3 shrink-0" strokeWidth={1.75} />}
        <span className="min-w-0 truncate">{sourceLabel(t, action.source)}</span>
        <button type="button" onClick={() => revealSource(action.source, action.id)} title={t("action.openExtension")}
          className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded px-1 hover:bg-white/[0.06] hover:text-foreground">
          {t("action.openExtension")}<ArrowUpRight className="size-3" />
        </button>
      </div>
      {action.description && <p className="text-sm leading-relaxed text-muted-foreground">{action.description}</p>}
      {action.parameters.length === 0 && <p className="text-xs text-faint-foreground">{t("action.noArguments")}</p>}
      {action.parameters.map((parameter) => (
        <ParameterField key={parameter.name} parameter={parameter} value={args[parameter.name]} issue={byName.get(parameter.name)}
          inTemplate={inTemplate} routes={routes} args={args} onCommit={(next) => set(parameter.name, next)} />
      ))}
      {extra.map((name) => (
        <div key={name} className="flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-3 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">{t("action.extraArgument", {name})}</span>
          <button type="button" onClick={() => set(name, undefined)} className="shrink-0 rounded px-1 text-faint-foreground hover:bg-white/[0.06] hover:text-foreground">{t("action.removeArgument")}</button>
        </div>
      ))}
    </div>
  );
}

export function issueText(t: Translate, issue: ArgumentIssue, parameter?: ExtensionParameter): string {
  switch (issue.kind) {
    case "missing": return t("action.issue.missing");
    case "unknown": return t("action.issue.unknown");
    case "type": return t("action.issue.type", {expected: issue.expected ?? "", actual: issue.actual ?? ""});
    case "placeholder": return t("action.issue.placeholder", {expected: issue.expected ?? "", actual: issue.actual ?? ""});
    case "enum": return t("action.issue.enum");
    case "range": return t("action.issue.range", {range: rangeText(parameter)});
  }
}

function rangeText(parameter: ExtensionParameter | undefined): string {
  const range = parameter?.range;
  if (!range) return "";
  return `${range.minimum ?? "−∞"} – ${range.maximum ?? "∞"}`;
}

const wide = new Set(["vec2", "rect", "array", "object"]);

function ParameterField({parameter, value, issue, inTemplate, routes, args, onCommit}: {
  parameter: ExtensionParameter;
  value: JsonValue | undefined;
  issue: ArgumentIssue | undefined;
  inTemplate: boolean;
  routes: string[];
  /** Every argument of the Action, for `optionsFrom`. */
  args: Record<string, JsonValue>;
  onCommit(value: JsonValue | undefined): void;
}) {
  const t = useT(screens);
  const placeholders = inTemplate ? placeholdersFor(parameter.type) : [];
  const dynamic = inTemplate && isPlaceholder(value) ? value : undefined;
  const fallback = argumentFromDefault(parameter.type, parameter.default);
  const defaultText = fallback === undefined ? undefined : formatArgument(fallback);
  const stacked = wide.has(parameter.type) || parameter.editorHint === "multiline" || (parameter.type === "resource" && resourceFilterOf(parameter.resourceFilter, parameter.editorHint).kind === "image");
  const label = parameter.displayName || parameter.name;
  const missing = issue?.kind === "missing";
  // Controls without room for a placeholder say the default underneath.
  const showDefault = value === undefined && defaultText !== undefined && !dynamic && ["boolean", "vec2", "rect", "resource"].includes(parameter.type);
  return (
    <div className="space-y-1" data-testid={`action-arg-${parameter.name}`}>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className={cn("truncate text-sm", missing ? "text-danger" : "text-muted-foreground")} title={parameter.displayName ? parameter.name : undefined}>{label}</span>
        {parameter.required && <span className={cn("text-xs", missing ? "text-danger" : "text-faint-foreground")} title={t("action.required")}>*</span>}
        <span className="shrink-0 font-mono text-xs text-faint-foreground">{parameter.type}</span>
        {value !== undefined && (
          <button type="button" aria-label={t("action.reset")} title={t("action.reset")} onClick={() => onCommit(undefined)} className="ml-auto shrink-0 text-faint-foreground hover:text-foreground">
            <RotateCcw className="size-3" />
          </button>
        )}
      </div>
      <div className={cn("flex gap-1", stacked ? "flex-col" : "items-center")}>
        <div className="min-w-0 flex-1">
          {dynamic ? (
            <div className={cn(inputClass, "flex items-center font-mono text-blue")}>{dynamic}</div>
          ) : (
            <ParameterControl parameter={parameter} value={value} placeholder={defaultText} routes={routes} args={args} onCommit={onCommit} />
          )}
        </div>
        {placeholders.length > 0 && (
          <Segmented size="xs" className={stacked ? "self-start" : undefined} value={dynamic ?? "fixed"}
            options={[{value: "fixed", label: t("action.fixed")}, ...placeholders.map((item) => ({value: item, label: item}))]}
            onChange={(next) => onCommit(next === "fixed" ? undefined : next)} />
        )}
      </div>
      {(parameter.description || showDefault) && (
        <p className="text-xs leading-snug text-faint-foreground">
          {parameter.description}
          {showDefault && <span className={cn(parameter.description && "ml-1")}>{t("action.default", {value: defaultText!})}</span>}
        </p>
      )}
      {dynamic === "$index" && (parameter.range?.minimum ?? 0) > 0 && !issue && (
        <p className="flex items-start gap-1 text-sm leading-snug text-warning"><TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />{t("action.indexBelowMin", {min: parameter.range!.minimum!})}</p>
      )}
      {issue && <p className="flex items-start gap-1 text-sm leading-snug text-danger" data-testid="action-issue"><CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />{issueText(t, issue, parameter)}</p>}
    </div>
  );
}

function ParameterControl({parameter, value, placeholder, routes, args, onCommit}: {
  parameter: ExtensionParameter;
  value: JsonValue | undefined;
  placeholder: string | undefined;
  routes: string[];
  args: Record<string, JsonValue>;
  onCommit(value: JsonValue | undefined): void;
}) {
  const t = useT(screens);
  const characters = useProject((state) => state.characters);
  const tagged = (key: string) => (value && typeof value === "object" && !Array.isArray(value) ? value[key] : undefined);
  const range = parameter.range;
  const choices = Array.isArray(parameter.enum) ? parameter.enum : undefined;
  if (choices && choices.length > 0) {
    const options: PickerOption[] = choices.map((choice) => ({value: String(choice), label: String(choice)}));
    return (
      <Picker value={typeof value === "string" ? value : undefined} options={options}
        emptyLabel={parameter.required ? undefined : placeholder !== undefined ? t("action.default", {value: placeholder}) : t("field.none")}
        placeholder={placeholder ?? t("action.chooseValue")}
        onCommit={(next) => onCommit(next === undefined ? undefined : choices.find((choice) => String(choice) === next) as JsonValue)} />
    );
  }
  if (parameter.optionsFrom && (parameter.type === "string" || parameter.type === "token")) {
    const token = parameter.type === "token";
    const text = token ? (typeof tagged("value") === "string" ? tagged("value") as string : undefined) : typeof value === "string" ? value : undefined;
    return (
      <OptionsPicker parameter={parameter} args={args} value={text} placeholder={placeholder}
        onCommit={(next) => onCommit(next === undefined || next === "" ? undefined : token ? {type: "token", value: next} : next)} />
    );
  }
  switch (parameter.type) {
    case "boolean":
      return (
        <Segmented value={value === true ? "on" : value === false ? "off" : undefined}
          options={[{value: "on", label: t("value.on")}, {value: "off", label: t("value.off")}]}
          onChange={(next) => onCommit(next === "on")} />
      );
    case "integer":
    case "number": {
      const integer = parameter.type === "integer";
      const step = range?.step ?? (integer ? 1 : 0.1);
      return (
        <NumberInput value={typeof value === "number" ? value : undefined} min={range?.minimum} max={range?.maximum} step={integer ? Math.max(1, Math.round(step)) : step}
          placeholder={placeholder}
          onCommit={(next) => onCommit(next === undefined ? undefined : integer ? Math.round(next) : next)} />
      );
    }
    case "color": {
      const current = typeof tagged("value") === "string" ? tagged("value") as string : undefined;
      return (
        <ColorInput value={current} alpha placeholder={placeholder}
          onCommit={(next) => {
            const rgba = parseHex(next);
            onCommit(rgba ? {type: "color", value: toHex(rgba, rgba.a < 1)} : undefined);
          }} />
      );
    }
    case "vec2": {
      const x = tagged("x");
      const y = tagged("y");
      return (
        <PairField value={typeof x === "number" && typeof y === "number" ? [x, y] : undefined} labels={["x", "y"]}
          onCommit={(next) => onCommit(next ? {type: "vec2", x: next[0], y: next[1]} : undefined)} />
      );
    }
    case "rect": {
      const parts = ["x", "y", "width", "height"].map(tagged);
      return (
        <RectField value={parts.every((part) => typeof part === "number") ? parts as number[] : undefined} labels={["x", "y", "w", "h"]}
          onCommit={(next) => onCommit(next ? {type: "rect", x: next[0] ?? 0, y: next[1] ?? 0, width: next[2] ?? 0, height: next[3] ?? 0} : undefined)} />
      );
    }
    case "resource": {
      const path = typeof tagged("value") === "string" ? tagged("value") as string : undefined;
      const commit = (next: string | undefined) => onCommit(next ? {type: "resource", value: next} : undefined);
      return <ResourceField filter={parameter.resourceFilter} hint={parameter.editorHint} value={path} placeholder={placeholder} onCommit={commit} />;
    }
    case "uuid":
    case "token": {
      const text = typeof tagged("value") === "string" ? tagged("value") as string : "";
      return <TextInput value={text} mono placeholder={placeholder ?? (parameter.type === "uuid" ? "00000000-0000-4000-8000-000000000000" : undefined)}
        onCommit={(next) => onCommit(next.trim() ? {type: parameter.type, value: next.trim()} : undefined)} />;
    }
    case "array":
    case "object":
      return <JsonInput value={value} placeholder={placeholder} kind={parameter.type} onCommit={onCommit} />;
    default: {
      const text = typeof value === "string" ? value : value === undefined ? undefined : JSON.stringify(value);
      if (parameter.editorHint === "route")
        return <Picker value={text} options={routes.map((route) => ({value: route, label: route}))} allowCustom placeholder={placeholder ?? t("action.route")} onCommit={(next) => onCommit(next)} />;
      if (parameter.editorHint === "character")
        return (
          <Picker value={text} allowCustom placeholder={placeholder}
            options={characters.map((character) => ({value: character.alias, label: character.displayName, detail: character.alias, keywords: character.alias}))}
            onCommit={(next) => onCommit(next)} />
        );
      if (parameter.editorHint === "animation") return <FileField kind="motion" value={text} emptyLabel={placeholder} onCommit={(next) => onCommit(next)} />;
      if (parameter.editorHint === "multiline") return <TextArea value={text} placeholder={placeholder} onCommit={(next) => onCommit(next)} />;
      return <TextInput value={text ?? ""} placeholder={placeholder} onCommit={(next) => onCommit(next === "" ? undefined : next)} />;
    }
  }
}

/** Plain values of the other arguments: a resource or token is its text. */
function plainArguments(args: Record<string, JsonValue>, except: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(args)) {
    if (name === except || value === undefined) continue;
    const tagged = value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
    result[name] = tagged && (tagged.type === "resource" || tagged.type === "token" || tagged.type === "uuid") && typeof tagged.value === "string" ? tagged.value : value;
  }
  return result;
}

/** A string/token argument with `optionsFrom`: options from a JSON resource or an extension, any text allowed. */
function OptionsPicker({parameter, args, value, placeholder, onCommit}: {
  parameter: ExtensionParameter;
  args: Record<string, JsonValue>;
  value: string | undefined;
  placeholder: string | undefined;
  onCommit(value: string | undefined): void;
}) {
  const t = useT(studioExtensions);
  const loaded = useParameterOptions(parameter.optionsFrom, plainArguments(args, parameter.name));
  const source = parameter.optionsFrom!;
  const sourceName = "pointer" in source ? source.parameter : source.provider;
  if (loaded.options.length === 0 && loaded.state !== "loading") {
    const note = loaded.state === "failed" ? t("options.unavailable", {message: loaded.message})
      : loaded.state === "idle" && loaded.waitingFor ? t("options.needResource", {name: loaded.waitingFor})
      : loaded.state === "ready" ? t("options.empty", {name: sourceName}) : null;
    return (
      <div className="min-w-0 space-y-1">
        <TextInput value={value ?? ""} placeholder={placeholder} onCommit={(next) => onCommit(next === "" ? undefined : next)} />
        {note && <p className="text-xs leading-snug text-faint-foreground" data-testid="options-note">{note}</p>}
      </div>
    );
  }
  return (
    <Picker value={value} allowCustom placeholder={loaded.state === "loading" ? t("options.loading") : placeholder ?? t("options.choose")}
      options={loaded.options.map((option) => ({value: option.value, label: option.label ?? option.value, detail: option.label ? option.value : undefined, keywords: `${option.value} ${option.label ?? ""}`}))}
      onCommit={onCommit} />
  );
}

/** A project file for a `resource` argument, picked the way its filter suggests. */
function ResourceField({filter, hint, value, placeholder, onCommit}: {filter: string | undefined; hint: string | undefined; value: string | undefined; placeholder?: string; onCommit(value: string | undefined): void}) {
  // A filter with file-name globs (`*.model3.json`) or several kinds lists matching files of any kind.
  const parsed = resourceFilterOf(filter, hint);
  const generic = filterHasGlobs(filter);
  const kind = generic ? "any" : parsed.kind;
  const extensions = generic ? [] : parsed.extensions;
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const options = useMemo<PickerOption[]>(() => {
    if (kind !== "video" && kind !== "any") return [];
    const video = [".mp4", ".webm", ".mkv", ".mov"];
    const fits = resourceMatcher(filter);
    return files
      .filter((file) => file.kind === "file" && !file.path.includes("/.prismatix") && !file.path.includes("/node_modules/") && file.path.startsWith(`${root}/`))
      .map((file) => file.path.slice(root.length + 1))
      .filter((path) => {
        const lower = path.toLowerCase();
        if (kind === "any" && filter) return fits(path);
        if (extensions.length > 0) return extensions.some((extension) => lower.endsWith(extension));
        return kind === "video" ? video.some((extension) => lower.endsWith(extension)) : true;
      })
      .sort((a, b) => a.localeCompare(b))
      .map((path) => ({value: path, label: path.split("/").pop() ?? path, detail: path.split("/").slice(0, -1).join("/"), keywords: path}));
  }, [kind, extensions.join(","), filter, files, root]); // eslint-disable-line react-hooks/exhaustive-deps
  if (kind === "image") return <ImagePathField value={value} placeholder={placeholder} onCommit={onCommit} />;
  if (kind === "audio" || kind === "font" || kind === "motion") return <FileField kind={kind} value={value} emptyLabel={placeholder} onCommit={onCommit} />;
  return <Picker value={value} options={options} allowCustom placeholder={placeholder} onCommit={onCommit} />;
}

function TextArea({value, placeholder, onCommit}: {value: string | undefined; placeholder?: string; onCommit(value: string | undefined): void}) {
  const [draft, setDraft] = useState(value ?? "");
  const [last, setLast] = useState(value);
  if (last !== value) {
    setLast(value);
    setDraft(value ?? "");
  }
  return (
    <textarea
      value={draft}
      rows={3}
      spellCheck={false}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== (value ?? "")) onCommit(draft === "" ? undefined : draft);
      }}
      className="field w-full resize-y rounded-md px-2 py-1.5 text-sm leading-relaxed text-foreground outline-none placeholder:text-faint-foreground"
    />
  );
}

/** A JSON array or object, typed as text. */
function JsonInput({value, placeholder, kind, onCommit}: {value: JsonValue | undefined; placeholder?: string; kind: "array" | "object"; onCommit(value: JsonValue | undefined): void}) {
  const t = useT(screens);
  const text = value === undefined ? "" : JSON.stringify(value);
  const [draft, setDraft] = useState(text);
  const [last, setLast] = useState(text);
  const [bad, setBad] = useState(false);
  if (last !== text) {
    setLast(text);
    setDraft(text);
    setBad(false);
  }
  return (
    <div className="space-y-0.5">
      <textarea
        value={draft}
        rows={2}
        spellCheck={false}
        placeholder={placeholder ?? (kind === "array" ? "[1, 2]" : "{\"key\": 1}")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft.trim() === "") {
            setBad(false);
            if (value !== undefined) onCommit(undefined);
            return;
          }
          try {
            const parsed = JSON.parse(draft) as JsonValue;
            const fits = kind === "array" ? Array.isArray(parsed) : parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
            setBad(!fits);
            if (fits && JSON.stringify(parsed) !== text) onCommit(parsed);
          } catch {
            setBad(true);
          }
        }}
        className={cn("field w-full resize-y rounded-md px-2 py-1.5 font-mono text-sm leading-relaxed text-foreground outline-none placeholder:text-faint-foreground", bad && "ring-1 ring-danger/60")}
      />
      {bad && <p className="flex items-center gap-1 text-sm text-danger"><X className="size-3" />{t("action.badJson", {kind})}</p>}
    </div>
  );
}

// The Player's own argument ------------------------------------------------------------------

function PlayerArgumentEditor({id, type, name, value, onCommit, routes, options, inTemplate}: {
  id: string;
  type: ArgumentType;
  name: string;
  value: JsonValue | undefined;
  onCommit(value: JsonValue | undefined): void;
  routes: string[];
  options: string[];
  inTemplate?: boolean;
}) {
  const t = useT(screens);
  const label = <span className="mb-1 block text-xs text-faint-foreground">{t("action.argument", {name})}</span>;
  if (id === "screen.open") {
    // Each screen by its name (標題畫面, 存檔…); the project's own by theirs.
    const named = (route: string) => (["title", "hud", "backlog", "save", "load", "gallery", "settings", "video", "licenses"].includes(route) ? t(`stock.${route}` as ScreenKey) : route);
    return <div>{label}<Picker value={typeof value === "string" ? value : undefined} options={routes.map((route) => ({value: route, label: named(route), detail: named(route) !== route ? route : undefined}))} allowCustom onCommit={(next) => onCommit(next)} placeholder={t("action.route")} /></div>;
  }
  if (id === "saveLoad.page") {
    // A page number, or the next / previous page (the engine wraps around).
    const pages = [
      {value: "previous", label: t("action.page.previous")}, {value: "next", label: t("action.page.next")},
      ...Array.from({length: 9}, (_, index) => ({value: String(index + 1), label: String(index + 1)})),
    ];
    const current = typeof value === "number" ? String(value) : typeof value === "string" ? value : undefined;
    return <div>{label}<Picker value={current} options={pages} allowCustom onCommit={(next) => onCommit(next)} placeholder={t("action.page")} /></div>;
  }
  if (id === "option.set") {
    const [key, number] = typeof value === "string" ? value.split("=") : ["", ""];
    return (
      <div className="grid grid-cols-[1fr_4.5rem] gap-1">
        <Picker value={key || undefined} options={options.map((option) => ({value: option, label: option}))} allowCustom placeholder={t("action.option")} onCommit={(next) => onCommit(next ? `${next}=${number || 0}` : undefined)} />
        <NumberInput value={number === "" || number === undefined ? undefined : Number(number)} onCommit={(next) => key && onCommit(`${key}=${Math.round(next ?? 0)}`)} />
      </div>
    );
  }
  if (type === "boolean") {
    return <div>{label}<Segmented value={value === true ? "on" : value === false ? "off" : undefined} options={[{value: "on", label: t("value.on")}, {value: "off", label: t("value.off")}]} onChange={(next) => onCommit(next === "on")} /></div>;
  }
  if (type === "integer") {
    const placeholder = typeof value === "string" && value.startsWith("$");
    return (
      <div>
        {label}
        <div className="flex items-center gap-1">
          {placeholder ? (
            <TextInput value={value as string} mono onCommit={(next) => onCommit(next.startsWith("$") ? next : Number.isFinite(Number(next)) ? Math.round(Number(next)) : undefined)} />
          ) : (
            <NumberInput value={typeof value === "number" ? value : undefined} onCommit={(next) => onCommit(next === undefined ? undefined : Math.round(next))} />
          )}
          {inTemplate && (
            <Segmented size="xs" value={placeholder ? (value as string) : "fixed"} options={[{value: "fixed", label: "#"}, {value: "$key", label: "$key"}, {value: "$index", label: "$index"}]}
              onChange={(next) => onCommit(next === "fixed" ? 0 : next)} />
          )}
        </div>
      </div>
    );
  }
  return <div>{label}<TextInput value={typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)} onCommit={(next) => onCommit(next === "" ? undefined : next)} /></div>;
}
