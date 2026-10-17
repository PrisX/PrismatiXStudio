import {useMemo} from "react";
import {
  AlertTriangle, Copy, FolderSearch, Layers, PenLine, Star, Trash2, TriangleAlert, Users,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useNav} from "@/lib/nav";
import {join, useProject} from "@/lib/project/store";
import {useStoryAssetNames} from "@/lib/project/assets";
import type {CharacterDocument, CharacterInfo} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {ColorInput, Field, NumberInput, Picker, TextInput} from "@/components/studio/fields";
import {IconButton, Panel, Pill, Section, Segmented} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {
  defaultIndex, isIdentifier, isPortrait, lookupKeys, sharedImages, updateExpression, type CastIssue,
} from "@/lib/cast/character";
import {applyRename, characterFolder, deleteCharacter, duplicateCharacter, syncManifest, type CharacterHandle} from "@/lib/cast/edit";
import {countRenames, type CharacterUsage} from "@/lib/cast/usage";
import type {PortraitDocument} from "@/lib/cast/portrait";
import {CastStage} from "./CastStage";
import {StageSizeSection} from "./StageSize";
import {ImagePicker, ImportButton} from "./pickers";
import {AliasChips, ColorDot} from "./shared";
import {deleteExpressions, duplicateSelected, makeDefault} from "./actions";
import type {RenameRequest} from "./RenameDialog";
import {selectedIndexes, useCastUi} from "./state";

// The right-hand inspector: a mini Stage of the selected expression, the
// character's size on stage, the expression's fields, and the character's
// identity.

const nameSwatches = ["#F2E6C9", "#F4BFD0", "#F6C7A8", "#F3E3A1", "#BFE6C9", "#B8DDF2", "#C9C4F4", "#E3C2F0", "#FFFFFF", "#A9B4C8"];

export function Inspector({info, handle, usage, portraits, issues, stories, others, onRename}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  usage: CharacterUsage;
  portraits: Record<string, PortraitDocument | null>;
  issues: CastIssue[];
  stories: {path: string; sceneId: string; text: string | null}[];
  others: CharacterInfo[];
  onRename(request: RenameRequest): void;
}) {
  const t = useT(cast);
  const ui = useCastUi();
  const {doc} = handle;
  const path = info.path;
  const characters = useProject((state) => state.characters);
  const allBackgrounds = useStoryAssetNames("bg");
  // A bg root may also hold sprites; never offer a character's own images as the backdrop.
  const backgrounds = useMemo(() => {
    const sprites = new Set(characters.flatMap((character) => (character.doc?.expressions ?? []).map((item) => item.assetPath)).filter(Boolean));
    return allBackgrounds.filter((item) => !sprites.has(item.rel));
  }, [allBackgrounds, characters]);
  const background = ui.stageBackground ?? backgrounds[0]?.name;
  const selection = selectedIndexes(ui);
  const index = ui.expression !== null && doc.expressions[ui.expression] ? ui.expression : null;
  const shown = index ?? defaultIndex(doc);

  return (
    <Panel className="w-80 shrink-0">
      <div className="hairline-b shrink-0 p-2">
        <CastStage
          path={path}
          doc={doc}
          expression={doc.expressions[shown]}
          portraits={portraits}
          slot={ui.stageSlot}
          background={background}
          line={t("stage.sampleLine")}
          className="well aspect-video w-full rounded-md"
        />
        <div className="mt-2 flex items-center gap-1.5">
          <Segmented
            size="xs"
            value={String(ui.stageSlot) as "1" | "2" | "3"}
            onChange={(value) => ui.set({stageSlot: Number(value) as 1 | 2 | 3})}
            options={[{value: "1", label: t("stage.left")}, {value: "2", label: t("stage.center")}, {value: "3", label: t("stage.right")}]}
          />
          <Picker
            className="h-6 flex-1"
            value={background || undefined}
            placeholder={t("stage.background")}
            emptyLabel={t("stage.noBackground")}
            options={backgrounds.map((item) => ({value: item.name, label: item.name, detail: item.rel}))}
            onCommit={(value) => ui.set({stageBackground: value ?? ""})}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <StageSizeSection info={info} handle={handle} expression={doc.expressions[shown]} portraits={portraits} />
        {selection.length > 1 ? (
          <MultiSection count={selection.length} path={path} handle={handle} />
        ) : index !== null ? (
          <ExpressionSection
            key={`${path}#${index}`}
            info={info}
            handle={handle}
            index={index}
            usage={usage}
            issues={issues.filter((issue) => issue.expression === index)}
            stories={stories}
            onRename={onRename}
          />
        ) : null}
        <IdentitySection info={info} handle={handle} issues={issues.filter((issue) => issue.expression === undefined)} usage={usage} stories={stories} others={others} onRename={onRename} />
        <ProblemsSection doc={doc} issues={issues} />
      </div>
    </Panel>
  );
}

function MultiSection({count, path, handle}: {count: number; path: string; handle: CharacterHandle & {doc: CharacterDocument}}) {
  const t = useT(cast);
  return (
    <Section title={t("inspector.selection", {count})}>
      <div className="flex flex-wrap gap-1.5">
        <Button size="xs" variant="secondary" onClick={() => duplicateSelected(handle.update)}><Copy strokeWidth={1.75} />{t("action.duplicate")}</Button>
        <Button size="xs" variant="secondary" className="hover:text-danger" onClick={() => deleteExpressions(path, handle.doc, handle.update)}>
          <Trash2 strokeWidth={1.75} />{t("action.delete")}
        </Button>
      </div>
    </Section>
  );
}

function ExpressionSection({info, handle, index, usage, issues, stories, onRename}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  index: number;
  usage: CharacterUsage;
  issues: CastIssue[];
  stories: {path: string; sceneId: string; text: string | null}[];
  onRename(request: RenameRequest): void;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const {doc, update} = handle;
  const expression = doc.expressions[index]!;
  const isDefault = defaultIndex(doc) === index;
  const shared = (expression.assetPath ? sharedImages(doc).get(expression.assetPath) ?? [] : []).filter((item) => item !== index);
  const folder = characterFolder(doc, doc.aliases[0] ?? info.alias);
  const keys = [expression.name, ...expression.aliases, ...(expression.id ? [expression.id] : [])];
  const uses = keys.reduce((sum, key) => sum + (usage.expressions.get(key) ?? 0), 0);
  const invalidAliases = new Set(issues.filter((issue) => issue.field === "alias").map((issue) => String(issue.values?.alias ?? issue.values?.key ?? "")));
  const known = new Set(Object.keys(expression));
  const extra = [...known].filter((key) => !["name", "aliases", "assetPath", "facePath", "thumbnailAssetId"].includes(key));

  const rename = (value: string) => {
    const next = value.trim();
    if (!next || next === expression.name) return;
    const old = expression.name;
    const keepAlias = expression.aliases.filter((alias) => alias !== "default").length === 0 && isIdentifier(old) && next !== old;
    update((current) => updateExpression(current, index, {
      name: next,
      ...(keepAlias && !current.expressions[index]!.aliases.includes(old) ? {aliases: [old, ...current.expressions[index]!.aliases]} : {}),
    }));
    if (keepAlias) toast(t("toast.keptAlias", {alias: old}));
  };

  const setAliases = (aliases: string[]) => {
    const removed = expression.aliases.filter((alias) => !aliases.includes(alias));
    update((current) => updateExpression(current, index, {aliases}));
    for (const alias of removed) {
      const count = usage.expressions.get(alias) ?? 0;
      if (count > 0) toast.warning(t("toast.aliasInUse", {alias, count}));
    }
  };

  const renameKey = () => {
    const key = expression.aliases.find((alias) => alias !== "default") ?? expression.name;
    const isAlias = expression.aliases.includes(key);
    const names = [...doc.aliases, doc.displayName];
    onRename({
      title: t("rename.expressionTitle"),
      description: t("rename.expressionHint"),
      from: key,
      references: countRenames(stories, {kind: "expression", names, from: key, to: `${key}\u0000`}),
      validate: (value) => {
        if (isAlias && !isIdentifier(value)) return t("issue.expressionAliasPattern", {alias: value});
        if (!value.trim()) return t("issue.nameMissing");
        if (lookupKeys(doc, index).has(value)) return t("issue.keyDuplicate", {key: value});
        return null;
      },
      confirm: async (to, updateStory) => {
        update((current) => updateExpression(current, index, isAlias
          ? {aliases: current.expressions[index]!.aliases.map((alias) => (alias === key ? to : alias))}
          : {name: to}), {immediate: true});
        if (updateStory) {
          const count = await applyRename({kind: "expression", names, from: key, to});
          toast(t("toast.storyUpdated", {count}));
        }
      },
    });
  };

  return (
    <Section title={t("inspector.expression")} actions={uses > 0 ? <Pill>{t("inspector.uses", {count: uses})}</Pill> : undefined}>
      <Field label={t("field.name")}>
        <TextInput value={expression.name} onCommit={rename} data-cast-focus="expression-name" />
      </Field>
      <Field label={t("field.aliases")} hint={t("hint.expressionAliases")}>
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <AliasChips value={expression.aliases} onCommit={setAliases} invalid={invalidAliases} placeholder={t("placeholder.alias")} />
          </div>
          <IconButton icon={PenLine} label={t("action.renameInStory")} onClick={renameKey} />
        </div>
      </Field>
      <Field label={t("field.image")}>
        <div className="flex items-center gap-0.5">
          <ImagePicker
            className="min-w-0 flex-1"
            portraits
            value={expression.assetPath}
            onCommit={(value) => value && update((current) => updateExpression(current, index, {assetPath: value}))}
          />
          <ImportButton folder={folder} multiple={false} onImported={(paths) => paths[0] && update((current) => updateExpression(current, index, {assetPath: paths[0]}))} />
        </div>
      </Field>
      {expression.assetPath && (
        <div className="-mt-1 flex items-center justify-end gap-0.5">
          {isPortrait(expression.assetPath) && (
            <Button size="xs" variant="ghost" onClick={() => useCastUi.getState().set({tab: "layers", portrait: join(root, expression.assetPath!), layer: null, hiddenLayers: []})}>
              <Layers strokeWidth={1.75} />{t("action.editLayers")}
            </Button>
          )}
          <IconButton
            icon={FolderSearch}
            label={t("action.showInAssets")}
            onClick={() => useNav.getState().show({workspace: "assets", path: join(root, expression.assetPath!), item: join(root, expression.assetPath!)})}
          />
          <OpenExternalButton path={join(root, expression.assetPath)} />
        </div>
      )}
      <Field label={t("field.face")} hint={t("hint.face")}>
        <div className="flex items-center gap-0.5">
          <ImagePicker
            className="min-w-0 flex-1"
            value={expression.facePath}
            emptyLabel={t("face.none")}
            onCommit={(value) => update((current) => updateExpression(current, index, {facePath: value}))}
          />
          <ImportButton folder={`${folder}/faces`} multiple={false} onImported={(paths) => paths[0] && update((current) => updateExpression(current, index, {facePath: paths[0]}))} />
        </div>
      </Field>
      <Field label={t("field.default")}>
        {isDefault ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-foreground"><Star className="size-3.5 fill-current text-warning" strokeWidth={1.75} />{t("default.isDefault")}</span>
        ) : (
          <Button size="xs" variant="secondary" onClick={() => makeDefault(update, index)}><Star strokeWidth={1.75} />{t("action.makeDefault")}</Button>
        )}
      </Field>
      {shared.length > 0 && (
        <div className="flex items-start gap-2 rounded-md bg-warning/8 px-2 py-1.5 text-2xs text-warning">
          <Users className="mt-0.5 size-3 shrink-0" strokeWidth={1.75} />
          <div className="min-w-0">
            <p>{t("shared.sameImage")}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {shared.map((other) => (
                <button key={other} type="button" onClick={() => useCastUi.getState().selectExpression(other)} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-muted-foreground hover:text-foreground">
                  {doc.expressions[other]?.name}
                </button>
              ))}
            </div>
            <p className="mt-1 text-faint-foreground">{t("shared.faceNote")}</p>
          </div>
        </div>
      )}
      {issues.map((issue, at) => (
        <p key={at} className={cn("flex items-start gap-1.5 text-2xs", issue.severity === "error" ? "text-danger" : "text-warning")}>
          <AlertTriangle className="mt-0.5 size-3 shrink-0" strokeWidth={1.75} />{t(issue.key, issue.values)}
        </p>
      ))}
      {extra.length > 0 && (
        <div className="space-y-0.5 pt-1">
          {extra.map((key) => (
            <p key={key} className="flex gap-2 text-2xs text-faint-foreground">
              <span className="shrink-0">{key}</span>
              <span className="truncate font-mono" title={JSON.stringify(expression[key])}>{JSON.stringify(expression[key])}</span>
            </p>
          ))}
        </div>
      )}
      <div className="flex gap-1.5 pt-1">
        <Button size="xs" variant="ghost" onClick={() => duplicateSelected(update)}><Copy strokeWidth={1.75} />{t("action.duplicate")}</Button>
        <Button size="xs" variant="ghost" className="hover:text-danger" onClick={() => deleteExpressions(info.path, doc, update, [index])}><Trash2 strokeWidth={1.75} />{t("action.delete")}</Button>
      </div>
    </Section>
  );
}

function IdentitySection({info, handle, issues, usage, stories, others, onRename}: {
  info: CharacterInfo;
  handle: CharacterHandle & {doc: CharacterDocument};
  issues: CastIssue[];
  usage: CharacterUsage;
  stories: {path: string; sceneId: string; text: string | null}[];
  others: CharacterInfo[];
  onRename(request: RenameRequest): void;
}) {
  const t = useT(cast);
  const locales = useProject((state) => state.locales);
  const defaultLocale = useProject((state) => state.manifest?.defaultLocale) ?? locales[0];
  const {doc, update} = handle;
  const path = info.path;
  const invalidAliases = new Set(issues.filter((issue) => issue.field === "alias").map((issue) => String(issue.values?.alias ?? "")));

  const commit = (change: (current: CharacterDocument) => CharacterDocument) => {
    let next: CharacterDocument | null = null;
    update((current) => (next = change(current)), {immediate: true});
    if (next) void syncManifest(path, next);
  };

  const renameCharacter = () => {
    const from = doc.aliases[0] ?? info.alias;
    const taken = new Set(others.flatMap((other) => [...(other.doc?.aliases ?? [other.alias]), other.displayName]));
    onRename({
      title: t("rename.characterTitle"),
      description: t("rename.characterHint"),
      from,
      references: countRenames(stories, {kind: "character", from, to: `${from}\u0000`}),
      validate: (value) => {
        if (!isIdentifier(value)) return t("issue.aliasPattern", {alias: value});
        if (taken.has(value) || doc.aliases.slice(1).includes(value)) return t("issue.aliasTaken", {alias: value, owner: "—"});
        return null;
      },
      confirm: async (to, updateStory) => {
        commit((current) => ({...current, aliases: [to, ...current.aliases.slice(1)]}));
        if (updateStory) {
          const count = await applyRename({kind: "character", from, to});
          toast(t("toast.storyUpdated", {count}));
        }
      },
    });
  };

  const setAliases = (aliases: string[]) => {
    const removed = doc.aliases.filter((alias) => !aliases.includes(alias));
    commit((current) => ({...current, aliases}));
    if (removed.length > 0 && usage.refs.length > 0) toast.warning(t("toast.characterAliasRemoved", {alias: removed.join(", ")}));
  };

  return (
    <Section title={t("inspector.character")}>
      <Field label={t("field.displayName")}>
        <TextInput value={doc.displayName} onCommit={(value) => value.trim() && commit((current) => ({...current, displayName: value.trim()}))} />
      </Field>
      {[...new Set([...locales, ...Object.keys(doc.displayNames ?? {})])].filter((locale) => locale !== defaultLocale || doc.displayNames?.[locale] !== undefined).map((locale) => (
        <Field key={locale} label={<span className="font-mono">{locale}</span>}>
          <TextInput
            value={doc.displayNames?.[locale]}
            placeholder={doc.displayName}
            onCommit={(value) => commit((current) => {
              const names = {...(current.displayNames ?? {})};
              if (value.trim()) names[locale] = value.trim();
              else delete names[locale];
              const next = {...current, displayNames: names};
              if (Object.keys(names).length === 0) delete (next as Partial<CharacterDocument>).displayNames;
              return next;
            })}
          />
        </Field>
      ))}
      <Field label={t("field.aliases")} hint={t("hint.characterAliases")}>
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <AliasChips value={doc.aliases} onCommit={setAliases} invalid={invalidAliases} placeholder={t("placeholder.alias")} />
          </div>
          <IconButton icon={PenLine} label={t("action.renameAlias")} onClick={renameCharacter} />
        </div>
      </Field>
      <Field label={t("field.nameColor")} onReset={doc.nameColor !== undefined ? () => commit((current) => {
        const next = {...current};
        delete next.nameColor;
        return next;
      }) : undefined}>
        <ColorInput
          value={doc.nameColor}
          alpha
          placeholder="#F2E6C9"
          swatches={nameSwatches}
          onCommit={(value) => {
            const normalized = value ? `#${value.replace(/^#/u, "").toUpperCase()}` : undefined;
            update((current) => {
              const next = {...current};
              if (normalized && /^#(?:[0-9A-F]{6}|[0-9A-F]{8})$/u.test(normalized)) next.nameColor = normalized.length === 9 && normalized.endsWith("FF") ? normalized.slice(0, 7) : normalized;
              else delete next.nameColor;
              return next;
            }, {coalesce: "nameColor"});
          }}
        />
      </Field>
      <Field label={t("field.revision")} hint={t("hint.revision")}>
        <NumberInput value={typeof doc.revision === "number" ? doc.revision : undefined} min={0} step={1} onCommit={(value) => update((current) => {
          const next = {...current};
          if (value === undefined) delete next.revision;
          else next.revision = Math.max(0, Math.round(value));
          return next;
        }, {coalesce: "revision"})} />
      </Field>
      <Field label={t("field.file")}>
        <div className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground" title={info.path}>{useProject.getState().rel(info.path)}</span>
          <OpenExternalButton path={info.path} />
        </div>
      </Field>
      <div className="flex items-center gap-2 pt-1">
        <ColorDot color={doc.nameColor} />
        <span className="text-xs font-semibold" style={{color: doc.nameColor ?? "#F2E6C9"}}>{doc.displayName}</span>
        <span className="ml-auto text-2xs text-faint-foreground">{t("overview.lines", {count: usage.lines})}</span>
      </div>
      <div className="flex gap-1.5 pt-1">
        <Button size="xs" variant="ghost" onClick={() => void duplicateCharacter(info).then((created) => created && useCastUi.getState().open(created))}>
          <Copy strokeWidth={1.75} />{t("action.duplicateCharacter")}
        </Button>
        <Button size="xs" variant="ghost" className="hover:text-danger" onClick={() => void deleteCharacter(info, (restored) => useCastUi.getState().open(restored)).then(() => useCastUi.getState().open(null))}>
          <Trash2 strokeWidth={1.75} />{t("action.deleteCharacter")}
        </Button>
      </div>
    </Section>
  );
}

function ProblemsSection({doc, issues}: {doc: CharacterDocument; issues: CastIssue[]}) {
  const t = useT(cast);
  if (issues.length === 0) return null;
  const errors = issues.filter((issue) => issue.severity === "error").length;
  return (
    <Section title={t("inspector.problems")} actions={<Pill tone={errors > 0 ? "danger" : "warning"}>{issues.length}</Pill>}>
      <ul className="space-y-1">
        {issues.map((issue, index) => (
          <li key={index}>
            <button
              type="button"
              disabled={issue.expression === undefined}
              onClick={() => issue.expression !== undefined && useCastUi.getState().selectExpression(issue.expression)}
              className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-2xs text-muted-foreground enabled:hover:bg-white/[0.05] enabled:hover:text-foreground"
            >
              <TriangleAlert className={cn("mt-0.5 size-3 shrink-0", issue.severity === "error" ? "text-danger" : "text-warning")} strokeWidth={1.75} />
              <span className="min-w-0">
                {issue.expression !== undefined && <span className="mr-1 text-foreground">{doc.expressions[issue.expression]?.name}</span>}
                {t(issue.key, issue.values)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

