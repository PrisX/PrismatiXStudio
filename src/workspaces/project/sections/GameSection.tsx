import * as React from "react";
import {Braces, FileWarning, Gamepad2, Image as ImageIcon, Keyboard, Plus, Trash2, Variable} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {fileUrl} from "@/lib/host/bridge";
import {useJsonDocument} from "@/lib/project-settings/json-document";
import {isIdentifier, manifestDefaults, patchManifest} from "@/lib/project-settings/manifest";
// A variable is named in any script, without - or . (the game contract's variableName).
import {isStoryVariableName} from "@/lib/story/sdk/story-syntax.js";
import {
  builtinInputActions, catalogPath, coerceDefault, defaultMatches, emptyCatalog, resourcePath, sdlKeyName, withResourcePath,
  type CatalogVariable, type GalleryItem, type GameCatalog, type InputAction, type InputBinding, type Unlockable,
  type VariableScope, type VariableType,
} from "@/lib/project-settings/game";
import {storyFacts} from "@/lib/story/analyze";
import {useProjectStories} from "@/lib/extensions/stories";
import {NumberInput, Picker} from "@/components/studio/fields";
import {EmptyState, Pill, Segmented} from "@/components/studio/primitives";
import {Switch} from "@/components/ui/switch";
import {Button} from "@/components/ui/button";
import {CellInput, Chips, Group, IssueLine, JsonValueEditor, MiniButton, PageHeader, PathPicker, TextButton} from "@/components/studio/form-bits";

type Tab = "variables" | "gallery" | "unlockables" | "input";

export function GameSection() {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const path = root ? catalogPath(root, manifest) : null;
  const doc = useJsonDocument<GameCatalog>(path);
  const [tab, setTab] = React.useState<Tab>("variables");

  if (!root || !path) return null;
  const rel = path.slice(root.length + 1);
  const openRaw = () => useNav.getState().show({workspace: "project", path});

  if (doc.loading) return <div className="p-6 text-xs text-faint-foreground">{t("common.loading")}</div>;
  if (doc.missing) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={t("game.title")} description={t("game.description")} />
        <EmptyState icon={Gamepad2} title={t("game.missing.title")} description={t("game.missing.description", {path: rel})}>
          <Button size="sm" onClick={async () => {
            await doc.create(emptyCatalog());
            if (!manifest?.gameCatalog) await patchManifest(["gameCatalog"], manifestDefaults.gameCatalog);
          }}>
            <Plus /> {t("game.missing.create")}
          </Button>
        </EmptyState>
      </div>
    );
  }
  if (doc.error || !doc.value) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={t("game.title")} description={t("game.description")} />
        <EmptyState icon={FileWarning} title={t("game.invalid.title")} description={t("game.invalid.description", {error: doc.error ?? ""})}>
          <Button size="sm" variant="secondary" onClick={openRaw}><Braces /> {t("game.openRaw")}</Button>
        </EmptyState>
      </div>
    );
  }
  const catalog = doc.value;
  const write = (change: Partial<GameCatalog>) => {
    const next: GameCatalog = {...catalog, ...change};
    for (const key of ["progressionFlags", "inputBindings", "inputActions"] as const) {
      if (Array.isArray(next[key]) && next[key]!.length === 0) delete next[key];
    }
    void doc.write(next);
  };

  return (
    <div className="pb-10">
      <PageHeader title={t("game.title")} description={t("game.description")}>
        <code className="mr-1 font-mono text-xs text-faint-foreground">{rel}</code>
        <TextButton icon={Braces} onClick={openRaw}>{t("game.openRaw")}</TextButton>
      </PageHeader>
      <div className="px-6 pb-4">
        <Segmented
          value={tab}
          onChange={(value) => setTab(value as Tab)}
          options={[
            {value: "variables", label: t("game.tab.variables"), icon: Variable},
            {value: "gallery", label: t("game.tab.gallery"), icon: ImageIcon},
            {value: "unlockables", label: t("game.tab.unlockables")},
            {value: "input", label: t("game.tab.input"), icon: Keyboard},
          ]}
        />
      </div>
      {tab === "variables" && <VariablesTab catalog={catalog} write={write} />}
      {tab === "gallery" && <GalleryTab catalog={catalog} write={write} />}
      {tab === "unlockables" && <UnlockablesTab catalog={catalog} write={write} />}
      {tab === "input" && <InputTab catalog={catalog} write={write} />}
    </div>
  );
}

interface TabProps {
  catalog: GameCatalog;
  write(change: Partial<GameCatalog>): void;
}

const variableTypes: VariableType[] = ["integer", "number", "boolean", "string"];

function VariablesTab({catalog, write}: TabProps) {
  const t = useT(messages);
  const variables = catalog.variables ?? [];
  const stories = useProjectStories();
  const declared = React.useMemo(() => stories.flatMap((story) => {
    if (story.text === null || story.shared || !story.text.includes("[var")) return [];
    return storyFacts(story.path, story.text).facts.variables.map((variable) => ({...variable, path: story.path, rel: story.rel}));
  }), [stories]);
  const names = new Map<string, number>();
  for (const variable of variables) names.set(variable.name, (names.get(variable.name) ?? 0) + 1);
  const update = (index: number, change: Partial<CatalogVariable> | null) => {
    const next = variables.flatMap((variable, other) => {
      if (other !== index) return [variable];
      if (change === null) return [];
      const merged = {...variable, ...change};
      if (change.type && change.type !== variable.type && !defaultMatches(change.type, merged.default)) merged.default = coerceDefault(change.type, String(variable.default ?? ""));
      if (merged.description === undefined || merged.description === "") delete merged.description;
      return [merged];
    });
    write({variables: next});
  };
  const add = () => {
    let index = variables.length + 1;
    while (names.has(`flag${index}`)) index += 1;
    write({variables: [...variables, {name: `flag${index}`, type: "boolean", default: false, scope: "session"}]});
  };

  return (
    <>
      <Group
        title={t("game.variables")}
        description={t("game.variables.description")}
        actions={<TextButton icon={Plus} onClick={add}>{t("game.variables.add")}</TextButton>}
      >
        {variables.length === 0 ? (
          <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.variables.empty")}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-faint-foreground">
                <th className="px-2 py-2 font-medium">{t("game.variables.name")}</th>
                <th className="w-32 px-1 py-2 font-medium">{t("game.variables.type")}</th>
                <th className="w-40 px-1 py-2 font-medium">{t("game.variables.default")}</th>
                <th className="w-40 px-1 py-2 font-medium">{t("game.variables.scope")}</th>
                <th className="px-1 py-2 font-medium">{t("game.variables.note")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {variables.map((variable, index) => {
                const duplicate = (names.get(variable.name) ?? 0) > 1;
                const story = declared.find((item) => item.name === variable.name);
                const conflict = story && ((story.type && story.type !== variable.type) || (story.scope && story.scope !== variable.scope));
                return (
                  <tr key={index} className="group/row align-top">
                    <td className="px-1 py-1">
                      <CellInput mono value={variable.name} invalid={!isStoryVariableName(variable.name) || duplicate} onCommit={(value) => update(index, {name: value.trim()})} />
                      {duplicate && <IssueLine level="error">{t("game.variables.duplicate")}</IssueLine>}
                      {conflict && <IssueLine level="warning">{t("game.variables.conflict", {path: story.rel, line: story.line})}</IssueLine>}
                    </td>
                    <td className="px-1 py-1">
                      <Picker value={variable.type} options={variableTypes.map((type) => ({value: type, label: t(`game.type.${type}`), detail: type}))} onCommit={(value) => value && update(index, {type: value as VariableType})} />
                    </td>
                    <td className="px-1 py-1">
                      <DefaultCell variable={variable} onCommit={(value) => update(index, {default: value})} />
                    </td>
                    <td className="px-1 py-1">
                      <Segmented size="xs" value={variable.scope} options={[{value: "session", label: t("game.scope.session")}, {value: "profile", label: t("game.scope.profile")}]} onChange={(scope) => update(index, {scope: scope as VariableScope})} />
                    </td>
                    <td className="px-1 py-1">
                      <CellInput value={variable.description ?? ""} placeholder="—" onCommit={(value) => update(index, {description: value})} />
                    </td>
                    <td className="px-1 py-1 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                      <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => update(index, null)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Group>
      <Group title={t("game.storyVariables")} description={t("game.storyVariables.description")}>
        {declared.length === 0 ? (
          <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.storyVariables.empty")}</p>
        ) : declared.map((variable, index) => (
          <button
            key={`${variable.path}-${variable.line}-${index}`}
            type="button"
            onClick={() => useNav.getState().show({workspace: "story", path: variable.path, line: variable.line})}
            className="grid w-full grid-cols-[minmax(0,1fr)_5.625rem_7.5rem_5rem_minmax(0,1fr)] items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-white/[0.04]"
          >
            <span className="truncate font-mono text-foreground">{variable.name}</span>
            <span className="text-muted-foreground">{variable.type ?? inferType(variable.value)}</span>
            <span className="truncate font-mono text-muted-foreground">{variable.value}</span>
            <span className="text-muted-foreground">{variable.scope ?? "session"}</span>
            <span className="truncate text-right font-mono text-xs text-faint-foreground">{variable.rel}:{variable.line}</span>
          </button>
        ))}
      </Group>
      <Group title={t("game.flags")} description={t("game.flags.description")}>
        <div className="p-3">
          <Chips items={catalog.progressionFlags ?? []} validate={isIdentifier} placeholder="ending-a" onChange={(items) => write({progressionFlags: items})} />
        </div>
      </Group>
    </>
  );
}

function inferType(value: string): string {
  if (value === "true" || value === "false") return "boolean";
  if (/^-?\d+$/u.test(value)) return "integer";
  if (/^-?\d*\.\d+$/u.test(value)) return "number";
  return "string";
}

function DefaultCell({variable, onCommit}: {variable: CatalogVariable; onCommit(value: unknown): void}) {
  const t = useT(messages);
  if (variable.type === "boolean") {
    return (
      <label className="flex h-7 items-center gap-2 px-1.5">
        <Switch checked={variable.default === true} onCheckedChange={onCommit} className="scale-90" />
        <span className="font-mono text-xs text-muted-foreground">{String(variable.default === true)}</span>
      </label>
    );
  }
  const valid = defaultMatches(variable.type, variable.default);
  return (
    <div>
      <CellInput
        mono
        value={variable.default === undefined || variable.default === null ? "" : String(variable.default)}
        invalid={!valid}
        onCommit={(value) => onCommit(coerceDefault(variable.type, value))}
      />
      {!valid && <IssueLine level="error">{t("game.variables.badDefault")}</IssueLine>}
    </div>
  );
}

function GalleryTab({catalog, write}: TabProps) {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const gallery = catalog.gallery ?? [];
  const flags = [...(catalog.progressionFlags ?? []), ...(catalog.variables ?? []).filter((variable) => variable.type === "boolean").map((variable) => variable.name)];
  const update = (index: number, change: Partial<GalleryItem> | null) => {
    const next = gallery.flatMap((item, other) => {
      if (other !== index) return [item];
      if (change === null) return [];
      const merged = {...item, ...change};
      for (const key of Object.keys(merged) as (keyof GalleryItem)[]) if (merged[key] === undefined || merged[key] === "") delete merged[key];
      return [merged as GalleryItem];
    });
    write({gallery: next});
  };
  const imageFilter = (_path: string, kind: string) => kind === "image";
  return (
    <Group
      title={t("game.gallery")}
      description={t("game.gallery.description")}
      actions={<TextButton icon={Plus} onClick={() => write({gallery: [...gallery, {id: `cg${gallery.length + 1}`, image: ""}]})}>{t("game.gallery.add")}</TextButton>}
    >
      {gallery.length === 0 && <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.gallery.empty")}</p>}
      {gallery.map((item, index) => {
        const image = resourcePath(item.thumbnail) || resourcePath(item.image);
        return (
          <div key={index} className="group/row flex gap-3 px-3 py-2.5">
            <div className="checker flex h-[4.5rem] w-[8rem] shrink-0 items-center justify-center overflow-hidden rounded-md ring-1 ring-white/10">
              {image ? <img src={fileUrl(`${root}/${image}`)} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-faint-foreground" strokeWidth={1.5} />}
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-1.5">
              <LabeledCell label={t("game.gallery.id")}>
                <CellInput mono value={item.id} invalid={!isIdentifier(item.id)} onCommit={(value) => update(index, {id: value.trim()})} />
              </LabeledCell>
              <LabeledCell label={t("game.gallery.titleField")}>
                <CellInput value={item.title ?? ""} placeholder="—" onCommit={(value) => update(index, {title: value})} />
              </LabeledCell>
              <LabeledCell label={t("game.gallery.image")}>
                <PathPicker value={resourcePath(item.image) || undefined} filter={imageFilter} onCommit={(value) => update(index, {image: withResourcePath(item.image, value ?? "") ?? ""})} />
              </LabeledCell>
              <LabeledCell label={t("game.gallery.thumbnail")}>
                <PathPicker value={resourcePath(item.thumbnail) || undefined} filter={imageFilter} emptyLabel={t("game.gallery.sameAsImage")} placeholder={t("game.gallery.sameAsImage")} onCommit={(value) => update(index, {thumbnail: withResourcePath(item.thumbnail, value ?? "")})} />
              </LabeledCell>
              <LabeledCell label={t("game.gallery.unlockFlag")}>
                <Picker value={item.unlockFlag} allowCustom emptyLabel={t("game.gallery.alwaysOpen")} placeholder={t("game.gallery.alwaysOpen")} options={flags.map((flag) => ({value: flag, label: flag}))} onCommit={(value) => update(index, {unlockFlag: value})} className="font-mono" />
              </LabeledCell>
              {!resourcePath(item.image) && <div className="flex items-end"><IssueLine level="error">{t("game.gallery.needsImage")}</IssueLine></div>}
            </div>
            <div className="opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => update(index, null)} />
            </div>
          </div>
        );
      })}
    </Group>
  );
}

function LabeledCell({label, children}: {label: React.ReactNode; children: React.ReactNode}) {
  return (
    <div className="min-w-0">
      <span className="block px-1.5 text-xs text-faint-foreground">{label}</span>
      {children}
    </div>
  );
}

function UnlockablesTab({catalog, write}: TabProps) {
  const t = useT(messages);
  const unlockables = catalog.unlockables ?? [];
  const update = (index: number, change: Partial<Unlockable> | null) => {
    const next = unlockables.flatMap((item, other) => {
      if (other !== index) return [item];
      if (change === null) return [];
      const merged = {...item, ...change};
      if (merged.payload === undefined) delete merged.payload;
      return [merged];
    });
    write({unlockables: next});
  };
  return (
    <Group
      title={t("game.unlockables")}
      description={t("game.unlockables.description")}
      actions={<TextButton icon={Plus} onClick={() => write({unlockables: [...unlockables, {id: `unlock${unlockables.length + 1}`, kind: "gallery", condition: "flag == true"}]})}>{t("game.unlockables.add")}</TextButton>}
    >
      {unlockables.length === 0 && <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.unlockables.empty")}</p>}
      {unlockables.map((item, index) => (
        <div key={index} className="group/row space-y-1.5 px-3 py-2.5">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_1.75rem] gap-2">
            <LabeledCell label={t("game.unlockables.id")}>
              <CellInput mono value={item.id} invalid={!isIdentifier(item.id)} onCommit={(value) => update(index, {id: value.trim()})} />
            </LabeledCell>
            <LabeledCell label={t("game.unlockables.kind")}>
              <CellInput mono value={item.kind} invalid={!item.kind} onCommit={(value) => update(index, {kind: value.trim()})} />
            </LabeledCell>
            <LabeledCell label={t("game.unlockables.condition")}>
              <CellInput mono value={item.condition} invalid={!item.condition} placeholder="endingUnlocked == true" onCommit={(value) => update(index, {condition: value.trim()})} />
            </LabeledCell>
            <div className="pt-4 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => update(index, null)} />
            </div>
          </div>
          <details className="group/payload">
            <summary className="cursor-pointer px-1.5 text-xs text-faint-foreground hover:text-foreground">{t("game.unlockables.payload")}</summary>
            <div className="pt-1.5">
              <JsonValueEditor value={item.payload} height={110} onCommit={(payload) => update(index, {payload})} />
            </div>
          </details>
        </div>
      ))}
    </Group>
  );
}

function InputTab({catalog, write}: TabProps) {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const actions = catalog.inputActions ?? [];
  const bindings = catalog.inputBindings ?? [];
  const ids = new Map<string, number>();
  for (const action of actions) ids.set(action.id, (ids.get(action.id) ?? 0) + 1);
  const update = (index: number, change: Partial<InputAction> | null) => {
    const next = actions.flatMap((action, other) => {
      if (other !== index) return [action];
      if (change === null) return [];
      const merged = {...action, ...change};
      for (const key of Object.keys(merged) as (keyof InputAction)[]) if (merged[key] === undefined) delete merged[key];
      return [merged];
    });
    write({inputActions: next});
  };
  const updateBinding = (index: number, change: Partial<InputBinding> | null) => {
    write({inputBindings: bindings.flatMap((binding, other) => {
      if (other !== index) return [binding];
      if (change === null) return [];
      const merged = {...binding, ...change};
      if (!merged.argument) delete merged.argument;
      return [merged];
    })});
  };
  return (
    <>
      <Group
        title={t("game.input")}
        description={t("game.input.description")}
        actions={<TextButton icon={Plus} onClick={() => write({inputActions: [...actions, {id: "photo-mode", context: "game", keys: ["P"]}]})}>{t("game.input.add")}</TextButton>}
      >
        {actions.length === 0 && <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.input.empty")}</p>}
        {actions.map((action, index) => {
          const target = action.route !== undefined ? "route" : action.uiAction !== undefined ? "ui" : "none";
          const builtin = builtinInputActions.includes(action.id);
          return (
            <div key={index} className="group/row space-y-2 px-3 py-2.5">
              <div className="grid grid-cols-[minmax(0,1.1fr)_9.375rem_minmax(0,1.6fr)_1.75rem] items-start gap-2">
                <LabeledCell label={<span className="flex items-center gap-1">{t("game.input.id")}{builtin && <Pill>{t("game.input.builtin")}</Pill>}</span>}>
                  <Picker
                    value={action.id}
                    allowCustom
                    options={builtinInputActions.map((id) => ({value: id, label: id, detail: t("game.input.builtin")}))}
                    onCommit={(value) => value && update(index, {id: value})}
                    className={cn("font-mono", ((ids.get(action.id) ?? 0) > 1 || !isIdentifier(action.id)) && "text-danger")}
                  />
                </LabeledCell>
                <LabeledCell label={t("game.input.context")}>
                  <Picker value={action.context} allowCustom options={[{value: "game", label: "game", detail: t("game.input.context.game")}, {value: "ui", label: "ui", detail: t("game.input.context.ui")}]} onCommit={(value) => value && update(index, {context: value})} className="font-mono" />
                </LabeledCell>
                <LabeledCell label={t("game.input.keys")}>
                  <KeysField keys={action.keys} builtin={builtin} onChange={(keys) => update(index, {keys})} />
                </LabeledCell>
                <div className="pt-4 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                  <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => update(index, null)} />
                </div>
              </div>
              <div className="grid grid-cols-[minmax(0,1.1fr)_9.375rem_minmax(0,1.6fr)_1.75rem] items-start gap-2">
                <LabeledCell label={t("game.input.wheel")}>
                  <div className="flex items-center gap-1.5">
                    <Segmented
                      size="xs"
                      value={action.wheel?.direction ?? "unset"}
                      options={[
                        {value: "unset", label: "—"},
                        {value: "up", label: t("game.input.wheel.up")},
                        {value: "down", label: t("game.input.wheel.down")},
                        {value: "none", label: t("game.input.wheel.none")},
                      ]}
                      onChange={(direction) => update(index, {wheel: direction === "unset" ? undefined : direction === "none" ? {direction} : {...action.wheel, direction: direction as "up" | "down"}})}
                    />
                    {action.wheel && action.wheel.direction !== "none" && (
                      <NumberInput value={action.wheel.threshold} min={0} max={100} step={0.5} placeholder="0" onCommit={(threshold) => update(index, {wheel: {...action.wheel!, threshold}})} className="w-20" />
                    )}
                  </div>
                </LabeledCell>
                <LabeledCell label={t("game.input.does")}>
                  <Segmented
                    size="xs"
                    value={target}
                    options={[{value: "none", label: "—"}, {value: "route", label: t("game.input.route")}, {value: "ui", label: t("game.input.uiAction")}]}
                    onChange={(next) => update(index, {
                      route: next === "route" ? routes[0] ?? "gallery" : undefined,
                      uiAction: next === "ui" ? {command: "settings.page1"} : undefined,
                    })}
                  />
                </LabeledCell>
                <div className="min-w-0 pt-4">
                  {target === "route" && (
                    <>
                      <Picker value={action.route} allowCustom options={routes.map((route) => ({value: route, label: route}))} onCommit={(route) => route && update(index, {route})} className="font-mono" />
                      {action.context !== "game" && <IssueLine level="error">{t("game.input.routeContext")}</IssueLine>}
                    </>
                  )}
                  {target === "ui" && (
                    <div className="flex gap-1.5">
                      <CellInput mono value={action.uiAction?.command ?? ""} placeholder="settings.page7" onCommit={(command) => update(index, {uiAction: {...action.uiAction, command: command.trim()}})} />
                      <CellInput mono value={action.uiAction?.argument ?? ""} placeholder={t("game.input.argument")} onCommit={(argument) => {
                        const next = {...action.uiAction!, argument: argument || undefined};
                        if (!next.argument) delete next.argument;
                        update(index, {uiAction: next});
                      }} />
                    </div>
                  )}
                  {target === "none" && <p className="pt-1.5 text-xs text-faint-foreground">{t("game.input.noTarget")}</p>}
                </div>
              </div>
              {(ids.get(action.id) ?? 0) > 1 && <IssueLine level="error">{t("game.input.duplicate")}</IssueLine>}
            </div>
          );
        })}
      </Group>
      <Group
        title={t("game.bindings")}
        description={t("game.bindings.description")}
        actions={<TextButton icon={Plus} onClick={() => write({inputBindings: [...bindings, {key: "G", command: "screen.open", argument: routes[0] ?? "gallery"}]})}>{t("game.bindings.add")}</TextButton>}
      >
        {bindings.length === 0 && <p className="px-3 py-4 text-xs text-faint-foreground">{t("game.bindings.empty")}</p>}
        {bindings.map((binding, index) => (
          <div key={index} className="group/row grid grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_1.75rem] items-center gap-2 px-3 py-1.5">
            <KeyCapture value={binding.key} onCapture={(key) => updateBinding(index, {key})} />
            <CellInput mono value={binding.command} placeholder="screen.open" onCommit={(command) => updateBinding(index, {command: command.trim()})} />
            <CellInput mono value={binding.argument ?? ""} placeholder={t("game.input.argument")} onCommit={(argument) => updateBinding(index, {argument})} />
            <div className="opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
              <MiniButton icon={Trash2} tone="danger" label={t("ui.remove")} onClick={() => updateBinding(index, null)} />
            </div>
          </div>
        ))}
      </Group>
    </>
  );
}

/** The ordered keyboard keys of an action, with a "press a key" capture. */
function KeysField({keys, builtin, onChange}: {keys: string[] | undefined; builtin: boolean; onChange(keys: string[] | undefined): void}) {
  const t = useT(messages);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <Chips items={keys ?? []} placeholder={keys === undefined ? (builtin ? t("game.input.engineDefault") : t("game.input.unbound")) : t("game.input.noKeys")} onChange={(items) => onChange(items)} />
        </div>
        <KeyCapture onCapture={(key) => !(keys ?? []).includes(key) && onChange([...(keys ?? []), key])} compact />
      </div>
      {keys !== undefined && builtin && (
        <button type="button" onClick={() => onChange(undefined)} className="px-1 text-xs text-faint-foreground hover:text-foreground">{t("game.input.restoreDefault")}</button>
      )}
    </div>
  );
}

/** Click, then press a key: stores its SDL name. Escape cancels. */
function KeyCapture({value, onCapture, compact}: {value?: string; onCapture(key: string): void; compact?: boolean}) {
  const t = useT(messages);
  const [listening, setListening] = React.useState(false);
  return (
    <button
      type="button"
      onClick={() => setListening(true)}
      onBlur={() => setListening(false)}
      onKeyDown={(event) => {
        if (!listening) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") {
          setListening(false);
          return;
        }
        const name = sdlKeyName(event.nativeEvent);
        if (name) onCapture(name);
        setListening(false);
      }}
      className={cn(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border px-2 font-mono text-xs transition-colors",
        listening ? "border-blue/60 bg-blue/15 text-blue" : "border-white/[0.07] bg-white/[0.03] text-muted-foreground hover:text-foreground",
        !compact && "w-full",
      )}
    >
      <Keyboard className="size-3" strokeWidth={1.75} />
      {listening ? t("game.input.pressKey") : compact ? t("game.input.capture") : value || t("game.input.capture")}
    </button>
  );
}
