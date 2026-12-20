import * as React from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import {Braces, FilePlus2, Languages, Plus, Trash2, Type} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import {addLanguageFonts} from "@/lib/project/language-fonts";
import {useNav} from "@/lib/nav";
import {fileUrl} from "@/lib/host/bridge";
import {emptyLocale, localeFilesIn, localePath, stringKeyPattern, type LocaleDocument} from "@/lib/project-settings/locales";
import {isSafePath} from "@/lib/project-settings/manifest";
import {Segmented, SearchInput, Pill, EmptyState} from "@/components/studio/primitives";
import {CellInput, Group, IssueLine, ListEditor, MiniButton, PageHeader, TextButton, useFileOptions} from "@/components/studio/form-bits";
import {localeName} from "./GeneralSection";
import {useUiScale} from "@/lib/ui-scale";

interface LocaleState {
  locale: string;
  path: string;
  exists: boolean;
  doc: LocaleDocument | null;
  error: string | null;
}

function useLocaleDocuments(): LocaleState[] {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const loadText = useProject((state) => state.loadText);
  const locales = React.useMemo(() => {
    if (!root) return [];
    const declared = [manifest?.defaultLocale, ...(manifest?.supportedLocales ?? [])].filter((value): value is string => !!value);
    return [...new Set([...declared, ...localeFilesIn(root, files)])];
  }, [root, manifest, files]);
  const states = React.useMemo(() => locales.map((locale) => {
    const path = localePath(root ?? "", locale);
    const exists = files.some((file) => file.path === path);
    return {locale, path, exists};
  }), [locales, root, files]);
  React.useEffect(() => {
    for (const state of states) if (state.exists) void loadText(state.path).catch(() => undefined);
  }, [states, loadText]);
  const paths = React.useMemo(() => states.map((state) => state.path), [states]);
  const texts = useDocumentTexts(paths);
  return React.useMemo(() => states.map((state, at) => {
    const text = texts[at];
    if (text === null || text === undefined) return {...state, doc: null, error: null};
    try {
      return {...state, doc: JSON.parse(text) as LocaleDocument, error: null};
    } catch (error) {
      return {...state, doc: null, error: (error as Error).message};
    }
  }), [states, texts]);
}

type Tab = "strings" | "fonts" | "resources";

export function LocalizationSection() {
  const t = useT(messages);
  const locales = useLocaleDocuments();
  const [tab, setTab] = React.useState<Tab>("strings");
  const writeLocale = (state: LocaleState, doc: LocaleDocument) => void useProject.getState().writeJson(state.path, doc);
  const create = async (state: LocaleState) => {
    // Its fonts start as the source language's, as `prismatix l10n add` does.
    const source = locales.find((item) => item.locale === useProject.getState().manifest?.defaultLocale);
    await useProject.getState().writeJson(state.path, emptyLocale(state.locale, source && source !== state ? source.doc?.fontChain ?? [] : []));
    await useProject.getState().refreshFiles();
    // Its own font first in its fontChain (prismatix add fonts).
    void addLanguageFonts({quietWhenNone: true});
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title={t("l10n.title")} description={t("l10n.description")} />
      <div data-help="l10n-locales" className="flex flex-wrap items-center gap-1.5 px-6 pb-3">
        {locales.map((state) => (
          <div key={state.locale} className={cn("flex h-8 items-center gap-2 rounded-md border px-2.5", state.exists ? "border-white/[0.07] bg-white/[0.03]" : "border-dashed border-white/15")}>
            <Languages className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
            <span className="font-mono text-xs text-foreground">{state.locale}</span>
            <span className="text-xs text-faint-foreground">{localeName(state.locale)}</span>
            {state.doc && <Pill>{Object.keys(state.doc.strings ?? {}).length}</Pill>}
            {state.error && <Pill tone="danger">JSON</Pill>}
            {state.exists ? (
              <MiniButton icon={Braces} label={t("l10n.openRaw")} onClick={() => useNav.getState().show({workspace: "project", path: state.path})} />
            ) : (
              <TextButton icon={FilePlus2} className="-mr-1 h-6" onClick={() => void create(state)}>{t("l10n.create")}</TextButton>
            )}
          </div>
        ))}
      </div>
      <div data-help="l10n-tabs" className="flex items-center gap-2 px-6 pb-3">
        <Segmented
          value={tab}
          onChange={(value) => setTab(value as Tab)}
          options={[
            {value: "strings", label: t("l10n.tab.strings")},
            {value: "fonts", label: t("l10n.tab.fonts"), icon: Type},
            {value: "resources", label: t("l10n.tab.resources")},
          ]}
        />
      </div>
      {locales.length === 0 ? (
        <EmptyState icon={Languages} title={t("l10n.none.title")} description={t("l10n.none.description")} />
      ) : tab === "strings" ? (
        <TableEditor field="strings" locales={locales} writeLocale={writeLocale} />
      ) : tab === "resources" ? (
        <TableEditor field="resources" locales={locales} writeLocale={writeLocale} />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto pb-10">
          <FontChains locales={locales} writeLocale={writeLocale} />
        </div>
      )}
    </div>
  );
}

function FontChains({locales, writeLocale}: {locales: LocaleState[]; writeLocale(state: LocaleState, doc: LocaleDocument): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const fontOptions = useFileOptions((_path, kind) => kind === "font");
  return (
    <>
      <style>{locales.flatMap((state) => (state.doc?.fontChain ?? []).map((font, index) => `@font-face{font-family:"px-preview-${state.locale}-${index}";src:url("${fileUrl(`${root}/${font}`)}");}`)).join("\n")}</style>
      {locales.map((state) => (
        <Group key={state.locale} title={`${state.locale} · ${localeName(state.locale)}`} description={t("l10n.fonts.description")}>
          {!state.doc ? (
            <p className="px-3 py-3 text-xs text-faint-foreground">{state.exists ? t("l10n.invalid") : t("l10n.missing")}</p>
          ) : (
            <div className="space-y-3 p-3">
              <ListEditor
                items={state.doc.fontChain ?? []}
                addOptions={fontOptions}
                addPlaceholder={t("l10n.fonts.add")}
                max={16}
                empty={t("l10n.fonts.empty")}
                validate={(item) => (isSafePath(item) ? null : t("common.unsafePath"))}
                onChange={(items) => {
                  const next = {...state.doc!};
                  if (items.length === 0) delete next.fontChain;
                  else next.fontChain = items;
                  writeLocale(state, next);
                }}
              />
              {(state.doc.fontChain ?? []).length > 0 && (
                <p
                  className="well rounded-md px-3 py-2 text-lg text-foreground"
                  style={{fontFamily: (state.doc.fontChain ?? []).map((_, index) => `"px-preview-${state.locale}-${index}"`).join(", ")}}
                >
                  {t("l10n.fonts.sample")}
                </p>
              )}
            </div>
          )}
        </Group>
      ))}
    </>
  );
}

/** Keys × locales grid for `strings` or `resources`, virtualised for large tables. */
function TableEditor({field, locales, writeLocale}: {field: "strings" | "resources"; locales: LocaleState[]; writeLocale(state: LocaleState, doc: LocaleDocument): void}) {
  const t = useT(messages);
  const [query, setQuery] = React.useState("");
  const [missingOnly, setMissingOnly] = React.useState(false);
  const [newKey, setNewKey] = React.useState("");
  const scroller = React.useRef<HTMLDivElement>(null);
  const usable = locales.filter((state) => state.doc !== null);

  const keys = React.useMemo(() => {
    const all = new Set<string>();
    for (const state of usable) for (const key of Object.keys(state.doc![field] ?? {})) all.add(key);
    return [...all];
  }, [usable, field]);
  const missingCount = React.useMemo(() => keys.filter((key) => usable.some((state) => (state.doc![field] ?? {})[key] === undefined)).length, [keys, usable, field]);
  const rows = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return keys.filter((key) => {
      if (missingOnly && usable.every((state) => (state.doc![field] ?? {})[key] !== undefined)) return false;
      if (!needle) return true;
      return key.toLowerCase().includes(needle) || usable.some((state) => String((state.doc![field] ?? {})[key] ?? "").toLowerCase().includes(needle));
    });
  }, [keys, query, missingOnly, usable, field]);

  const scale = useUiScale((state) => state.scale);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 34 * scale,
    overscan: 12,
  });
  React.useEffect(() => virtualizer.measure(), [scale, virtualizer]);

  const setCell = (state: LocaleState, key: string, value: string | undefined) => {
    const table = {...(state.doc![field] ?? {})};
    if (value === undefined) delete table[key];
    else table[key] = value;
    writeLocale(state, {...state.doc!, [field]: table});
  };
  const removeKey = (key: string) => {
    for (const state of usable) if ((state.doc![field] ?? {})[key] !== undefined) setCell(state, key, undefined);
  };
  const keyValid = stringKeyPattern.test(newKey.trim());
  const addKey = () => {
    const key = newKey.trim();
    if (!keyValid || keys.includes(key) || usable.length === 0) return;
    // Every locale gets the key, the first one with a value to start from.
    usable.forEach((state, index) => setCell(state, key, index === 0 ? key : ""));
    setNewKey("");
    setQuery("");
  };

  const columns = `minmax(200px,1.1fr) repeat(${Math.max(usable.length, 1)}, minmax(220px,1fr)) 32px`;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-6 pb-6">
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <SearchInput value={query} onChange={setQuery} placeholder={t("l10n.search")} className="w-64" />
        <TextButton onClick={() => setMissingOnly((value) => !value)} className={cn(missingOnly && "bg-warning/12 text-warning")}>
          {t("l10n.missingOnly")} <Pill tone={missingCount > 0 ? "warning" : "neutral"}>{missingCount}</Pill>
        </TextButton>
        <span className="text-xs text-faint-foreground">{t("l10n.count", {shown: rows.length, total: keys.length})}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <input
            value={newKey}
            onChange={(event) => setNewKey(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && !isImeKey(event) && addKey()}
            placeholder={field === "strings" ? "ui.start" : "title.logo"}
            spellCheck={false}
            className={cn("field h-7 w-52 rounded-md px-2 font-mono text-sm text-foreground outline-none placeholder:text-faint-foreground", newKey && (!keyValid || keys.includes(newKey.trim())) && "text-danger")}
          />
          <TextButton icon={Plus} tone="primary" disabled={!keyValid || keys.includes(newKey.trim()) || usable.length === 0} onClick={addKey}>{t("l10n.addKey")}</TextButton>
        </div>
      </div>
      <p className="pb-2 text-xs text-faint-foreground">{field === "strings" ? t("l10n.strings.hint") : t("l10n.resources.hint")}</p>
      <div className="well flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg">
        <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
          <div className="sticky top-0 z-10 grid min-w-max gap-0 border-b border-white/[0.07] bg-[oklch(0.15_0_0)] text-xs text-faint-foreground" style={{gridTemplateColumns: columns}}>
            <div className="px-3 py-2 font-medium">{t("l10n.key")}</div>
            {usable.map((state) => <div key={state.locale} className="px-3 py-2 font-mono font-medium">{state.locale}</div>)}
            <div />
          </div>
          {rows.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-faint-foreground">{keys.length === 0 ? t("l10n.emptyTable") : t("l10n.noMatch")}</p>
          ) : (
            <div className="relative min-w-max" style={{height: virtualizer.getTotalSize()}}>
              {virtualizer.getVirtualItems().map((item) => {
                const key = rows[item.index]!;
                return (
                  <div
                    key={key}
                    className="group/row absolute left-0 grid w-full items-center border-b border-white/[0.035] hover:bg-white/[0.02]"
                    style={{top: item.start, height: item.size, gridTemplateColumns: columns}}
                  >
                    <span className={cn("truncate px-3 font-mono text-xs text-foreground", !stringKeyPattern.test(key) && "text-danger")} title={key}>{key}</span>
                    {usable.map((state) => {
                      const value = (state.doc![field] ?? {})[key];
                      const missing = value === undefined;
                      const empty = value === "";
                      return (
                        <div key={state.locale} className={cn("px-1", missing && "bg-warning/[0.06]")}>
                          <CellInput
                            value={value ?? ""}
                            mono={field === "resources"}
                            placeholder={missing ? t("l10n.missingCell") : ""}
                            className={cn(missing && "placeholder:text-warning/70", empty && "bg-warning/[0.04]")}
                            onCommit={(next) => setCell(state, key, next)}
                          />
                        </div>
                      );
                    })}
                    <div className="opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                      <MiniButton icon={Trash2} tone="danger" label={t("l10n.removeKey")} onClick={() => removeKey(key)} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {locales.some((state) => state.error) && (
        <div className="pt-2">{locales.filter((state) => state.error).map((state) => <IssueLine key={state.locale} level="error">{t("l10n.parseError", {locale: state.locale, error: state.error!})}</IssueLine>)}</div>
      )}
    </div>
  );
}
