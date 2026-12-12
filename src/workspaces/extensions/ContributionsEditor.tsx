import * as React from "react";
import {Plus, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {studioExtensions as studioMessages} from "@/lib/i18n/messages/studio-extensions";
import type {ManifestIssue, StudioContributions} from "@/lib/extensions/manifest";
import {Picker, TextInput} from "@/components/studio/fields";
import {IssueLine} from "@/components/studio/form-bits";
import {Segmented} from "@/components/studio/primitives";
import {issueText} from "./issues";

// A Studio side's `contributes` as lists of fields (docs/studio-extensions.md
// in the engine): asset types (files sorted by name, no code), inspectors,
// parameter options and importers. Each list holds at most 64 items
// (importers 16); ids are unique within the extension. Every change writes
// the manifest; the local and the engine's checks show beside the field.

type ListKey = keyof StudioContributions;
const builtinKinds = ["image", "audio", "video", "font", "text"];
const limits: Record<ListKey, number> = {assetTypes: 64, inspectors: 64, parameterOptions: 64, importers: 16};

const splitList = (text: string) => text.split(",").map((item) => item.trim()).filter(Boolean);

function freeId(taken: readonly (string | undefined)[], stem: string): string {
  for (let index = 1; ; index += 1) {
    const candidate = index === 1 ? stem : `${stem}${index}`;
    if (!taken.includes(candidate)) return candidate;
  }
}

export function ContributionsEditor({value, onChange, fieldIssues}: {
  value: StudioContributions | undefined;
  onChange(next: StudioContributions | undefined): void;
  fieldIssues(key: string): ManifestIssue[];
}) {
  const t = useT(messages);
  const ts = useT(studioMessages);
  const contributes = value ?? {};
  const set = <K extends ListKey>(key: K, list: NonNullable<StudioContributions[K]>) => {
    const next: StudioContributions = {...contributes, [key]: list};
    if (list.length === 0) delete next[key];
    onChange(Object.keys(next).length === 0 ? undefined : next);
  };
  const assetTypes = contributes.assetTypes ?? [];
  const inspectors = contributes.inspectors ?? [];
  const parameterOptions = contributes.parameterOptions ?? [];
  const importers = contributes.importers ?? [];
  const at = (key: ListKey, index: number) => `studio.contributes.${key}[${index}]`;
  const issuesOf = (key: ListKey, index: number) => fieldIssues(at(key, index));
  const kindOptions = [...assetTypes.map((item) => ({value: item.id, label: item.displayName ? `${item.displayName} · ${item.id}` : item.id})),
    ...builtinKinds.map((kind) => ({value: kind, label: kind}))];

  return (
    <div className="space-y-3">
      <List title={ts("contrib.assetTypes")} hint={t("contrib.assetTypes.hint")} count={assetTypes.length} limit={limits.assetTypes}
        onAdd={() => set("assetTypes", [...assetTypes, {id: freeId(assetTypes.map((item) => item.id), "model"), displayName: "Model", patterns: ["*.model3.json"]}])}>
        {assetTypes.map((item, index) => (
          <Item key={index} onRemove={() => set("assetTypes", assetTypes.filter((_, other) => other !== index))} issues={issuesOf("assetTypes", index)}>
            <Cell label={t("contrib.id")}><TextInput mono value={item.id} onCommit={(id) => set("assetTypes", assetTypes.map((entry, other) => (other === index ? {...entry, id: id.trim()} : entry)))} /></Cell>
            <Cell label={t("contrib.name")}><TextInput value={item.displayName} onCommit={(displayName) => set("assetTypes", assetTypes.map((entry, other) => (other === index ? {...entry, displayName} : entry)))} /></Cell>
            <Cell label={t("contrib.patterns")} wide>
              <TextInput mono value={(item.patterns ?? []).join(", ")} placeholder={t("contrib.patterns.hint")}
                onCommit={(text) => set("assetTypes", assetTypes.map((entry, other) => (other === index ? {...entry, patterns: splitList(text)} : entry)))} />
            </Cell>
          </Item>
        ))}
      </List>
      <List title={ts("contrib.inspectors")} hint={t("contrib.inspectors.hint")} count={inspectors.length} limit={limits.inspectors}
        onAdd={() => {
          const used = new Set(inspectors.map((item) => item.assetType));
          const assetType = kindOptions.find((option) => !used.has(option.value))?.value ?? "text";
          set("inspectors", [...inspectors, {assetType}]);
        }}>
        {inspectors.map((item, index) => (
          <Item key={index} onRemove={() => set("inspectors", inspectors.filter((_, other) => other !== index))} issues={issuesOf("inspectors", index)}>
            <Cell label={t("contrib.assetType")}>
              <Picker value={item.assetType} options={kindOptions} allowCustom className="font-mono"
                onCommit={(assetType) => assetType && set("inspectors", inspectors.map((entry, other) => (other === index ? {...entry, assetType} : entry)))} />
            </Cell>
            <Cell label={t("contrib.name")}>
              <TextInput value={item.displayName ?? ""} onCommit={(name) => set("inspectors", inspectors.map((entry, other) => {
                if (other !== index) return entry;
                const {displayName: _drop, ...rest} = entry;
                return name.trim() ? {...rest, displayName: name} : rest;
              }))} />
            </Cell>
          </Item>
        ))}
      </List>
      <List title={ts("contrib.parameterOptions")} hint={t("contrib.parameterOptions.hint")} count={parameterOptions.length} limit={limits.parameterOptions}
        onAdd={() => set("parameterOptions", [...parameterOptions, {id: freeId(parameterOptions.map((item) => item.id), "choices")}])}>
        {parameterOptions.map((item, index) => (
          <Item key={index} onRemove={() => set("parameterOptions", parameterOptions.filter((_, other) => other !== index))} issues={issuesOf("parameterOptions", index)}>
            <Cell label={t("contrib.id")}><TextInput mono value={item.id} onCommit={(id) => set("parameterOptions", parameterOptions.map((entry, other) => (other === index ? {...entry, id: id.trim()} : entry)))} /></Cell>
            <Cell label={t("contrib.name")}>
              <TextInput value={item.displayName ?? ""} onCommit={(name) => set("parameterOptions", parameterOptions.map((entry, other) => {
                if (other !== index) return entry;
                const {displayName: _drop, ...rest} = entry;
                return name.trim() ? {...rest, displayName: name} : rest;
              }))} />
            </Cell>
          </Item>
        ))}
      </List>
      <List title={ts("contrib.importers")} hint={t("contrib.importers.hint")} count={importers.length} limit={limits.importers}
        onAdd={() => set("importers", [...importers, {id: freeId(importers.map((item) => item.id), "import"), displayName: "Import", pick: "directory"}])}>
        {importers.map((item, index) => (
          <Item key={index} onRemove={() => set("importers", importers.filter((_, other) => other !== index))} issues={issuesOf("importers", index)}>
            <Cell label={t("contrib.id")}><TextInput mono value={item.id} onCommit={(id) => set("importers", importers.map((entry, other) => (other === index ? {...entry, id: id.trim()} : entry)))} /></Cell>
            <Cell label={t("contrib.name")}><TextInput value={item.displayName} onCommit={(displayName) => set("importers", importers.map((entry, other) => (other === index ? {...entry, displayName} : entry)))} /></Cell>
            <Cell label={t("contrib.pick")}>
              <Segmented<"directory" | "files">
                value={item.pick === "files" ? "files" : "directory"}
                onChange={(pick) => set("importers", importers.map((entry, other) => {
                  if (other !== index) return entry;
                  // A folder is picked whole: no accept list (PXSDKSEM1141).
                  const {accept: _accept, ...rest} = entry;
                  return pick === "files" ? {...rest, pick, accept: entry.accept ?? ["*.*"]} : {...rest, pick};
                }))}
                options={[{value: "directory", label: t("contrib.pick.directory")}, {value: "files", label: t("contrib.pick.files")}]}
              />
            </Cell>
            {item.pick === "files" && (
              <Cell label={t("contrib.accept")}>
                <TextInput mono value={(item.accept ?? []).join(", ")} placeholder={t("contrib.patterns.hint")}
                  onCommit={(text) => set("importers", importers.map((entry, other) => (other === index ? {...entry, accept: splitList(text)} : entry)))} />
              </Cell>
            )}
          </Item>
        ))}
      </List>
    </div>
  );
}

function List({title, hint, count, limit, onAdd, children}: {title: string; hint: string; count: number; limit: number; onAdd(): void; children: React.ReactNode}) {
  const t = useT(messages);
  return (
    <section className="rounded-lg border border-edge bg-surface">
      <header className="flex items-center gap-2 px-3 py-2">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium text-foreground">{title} <span className="font-mono text-xs text-faint-foreground tabular-nums">{count}</span></h4>
          <p className="truncate text-xs text-faint-foreground" title={hint}>{hint}</p>
        </div>
        <button type="button" disabled={count >= limit} onClick={onAdd}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-edge-strong px-2 text-sm text-foreground transition-colors hover:border-edge-hover hover:bg-surface-3 disabled:opacity-50">
          <Plus className="size-3.5" strokeWidth={1.75} />{t("contrib.add")}
        </button>
      </header>
      {count === 0 ? <p className="border-t border-edge px-3 py-2 text-sm text-faint-foreground">{t("contrib.none")}</p> : <div className="divide-y divide-edge border-t border-edge">{children}</div>}
    </section>
  );
}

function Item({children, onRemove, issues}: {children: React.ReactNode; onRemove(): void; issues: ManifestIssue[]}) {
  const t = useT(messages);
  return (
    <div className="px-3 py-2.5">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2">{children}</div>
        <button type="button" aria-label={t("contrib.remove")} title={t("contrib.remove")} onClick={onRemove}
          className="mt-5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-faint-foreground transition-colors hover:bg-danger/15 hover:text-danger">
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      {issues.map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
    </div>
  );
}

function Cell({label, children, wide}: {label: string; children: React.ReactNode; wide?: boolean}) {
  return (
    <label className={wide ? "col-span-2 block min-w-0 space-y-1" : "block min-w-0 space-y-1"}>
      <span className="block text-xs text-faint-foreground">{label}</span>
      {children}
    </label>
  );
}
