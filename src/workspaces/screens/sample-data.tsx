import {useEffect, useMemo} from "react";
import {Database, Languages, RotateCcw} from "lucide-react";
import {localeName, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useProject} from "@/lib/project/store";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {localeFilesIn, localePath} from "@/lib/project-settings/locales";
import {useScreenEditor, type SampleChoice} from "@/lib/screens/editor";
import type {SampleOptions} from "@/lib/screens/mock";
import {Segmented} from "@/components/studio/primitives";
import {NumberInput, SwitchInput} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {screenVariables} from "@/lib/screens/binding-checks";
import type {JsonValue, StudioDocument} from "@/lib/screens/model";
import {pickText} from "@/lib/variables/meta";
import {useStoryData} from "@/lib/variables/store";
import {useScannedVariables} from "./variable-data";
import {sampleOfKind} from "@/lib/variables/sample-values";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {cn} from "@/lib/utils";

// The sample data a screen is previewed with: the game's languages, short
// or long names, two to four options and save slots with the project's own
// pictures. The same choice feeds the canvas and the layout checks, so a
// name that does not fit in Japanese is seen and listed in the same place.

/** Picture kinds a save slot or gallery item could show. */
const pictureKinds = new Set(["background", "cg", "image"]);

export interface SampleData {
  /** The project's UI languages: its default first, then each locale file. */
  languages: string[];
  language: string;
  options: SampleOptions;
  /** The language's own strings (textKey and ui.<key>). */
  strings: Record<string, string>;
  /** Every language's own strings, for checking text in each. */
  stringsOf: Record<string, Record<string, string>>;
  /** The project's pictures the slots show (whether or not they are on). */
  pictures: string[];
}

function stringsIn(text: string | null): Record<string, string> {
  try {
    const parsed = text ? JSON.parse(text) as {strings?: Record<string, unknown>} : null;
    return Object.fromEntries(Object.entries(parsed?.strings ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

export function useSampleData(): SampleData {
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const choice = useScreenEditor((state) => state.sample);
  const fallback = manifest?.defaultLocale ?? "zh-TW";
  const present = useMemo(() => (root ? localeFilesIn(root, files) : []), [root, files]);
  const languages = useMemo(() => [...new Set([fallback, ...present])], [fallback, present]);
  const language = choice.language && languages.includes(choice.language) ? choice.language : languages[0]!;
  // Each language's locale file, read through the project store (edits elsewhere show at once).
  const paths = useMemo(() => languages.filter((item) => present.includes(item)).map((item) => localePath(root, item)), [languages, present, root]);
  const texts = useDocumentTexts(paths);
  useEffect(() => {
    paths.forEach((path, index) => {
      if (texts[index] === null) void useProject.getState().loadText(path).catch(() => undefined);
    });
  }, [paths, texts]);
  const stringsOf = useMemo(() => {
    const result: Record<string, Record<string, string>> = {};
    for (const item of languages) {
      const index = paths.indexOf(localePath(root, item));
      result[item] = index < 0 ? {} : stringsIn(texts[index] ?? null);
    }
    return result;
  }, [languages, paths, texts, root]);
  const strings = stringsOf[language] ?? {};
  const pictures = useMemo(() => (manifest?.assets ?? [])
    .filter((asset) => pictureKinds.has(String(asset.kind)) && typeof asset.source === "string" && /\.(?:png|jpe?g|webp)$/iu.test(asset.source))
    .map((asset) => asset.source as string).slice(0, 6), [manifest?.assets]);
  const options = useMemo<SampleOptions>(() => ({
    language, names: choice.names, choices: choice.choices, strings,
    pictures: choice.pictures ? pictures : [],
  }), [language, choice.names, choice.choices, choice.pictures, strings, pictures]);
  return {languages, language, options, strings, stringsOf, pictures};
}

/** The sample-data picker beside 範例資料: language, names, options, pictures; raw paths behind 進階. */
export function SamplePopover({languages, language, advanced, doc}: {languages: string[]; language: string; advanced: React.ReactNode; doc?: StudioDocument}) {
  const t = useT(screens);
  const choice = useScreenEditor((state) => state.sample);
  const set = useScreenEditor((state) => state.setSample);
  const summary = [
    languages.length > 1 ? localeName(language) : null,
    choice.names === "long" ? t("sample.namesLong") : null,
  ].filter(Boolean).join(" · ");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="sample-data" className="flex h-7 max-w-[14rem] items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue">
          {languages.length > 1 ? <Languages className="size-3.5 shrink-0" strokeWidth={1.75} /> : <Database className="size-3.5 shrink-0" strokeWidth={1.75} />}
          <span className="truncate">{summary || t("preview.edit")}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-3 p-3" align="start">
        <Row label={t("sample.language")}>
          {languages.length > 1 ? (
            <select
              aria-label={t("sample.language")}
              value={language}
              onChange={(event) => set({language: event.target.value})}
              className="field h-7 w-full rounded-md px-2 text-sm text-foreground outline-none"
            >
              {languages.map((item) => <option key={item} value={item}>{localeName(item)} · {item}</option>)}
            </select>
          ) : <span className="text-sm text-muted-foreground">{localeName(language)}</span>}
        </Row>
        <Row label={t("sample.names")}>
          <Segmented size="xs" value={choice.names} options={[{value: "short", label: t("sample.namesShort")}, {value: "long", label: t("sample.namesLong")}]}
            onChange={(value) => set({names: value as SampleChoice["names"]})} />
        </Row>
        <Row label={t("sample.choices")}>
          <Segmented size="xs" value={String(choice.choices)} options={["2", "3", "4"].map((value) => ({value, label: value}))}
            onChange={(value) => set({choices: Number(value) as SampleChoice["choices"]})} />
        </Row>
        <Row label={t("sample.pictures")}>
          <SwitchInput value={choice.pictures} onCommit={(value) => set({pictures: value})} />
        </Row>
        {doc && <VariableSamples doc={doc} language={language} />}
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue">
            <span className="inline-block transition-transform group-open:rotate-90">›</span>{t("sample.advanced")}
          </summary>
          <div className="mt-2 space-y-3">{advanced}</div>
        </details>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The Story variables the open screen shows, each at a value of the author's
 * for the preview (the sketch and the engine view), else its starting value.
 */
function VariableSamples({doc, language}: {doc: StudioDocument; language: string}) {
  const t = useT(screens);
  const scanned = useScannedVariables();
  const {catalogues} = useStoryData();
  const chosen = useScreenEditor((state) => state.sample.variables);
  const set = useScreenEditor((state) => state.setSample);
  const used = useMemo(() => screenVariables(doc), [doc]);
  const shown = useMemo(() => used.map((name) => scanned.find((item) => item.name === name)).filter((item) => item !== undefined)
    .filter((item) => item.type !== "table"), [used, scanned]);
  if (shown.length === 0) return null;
  const write = (name: string, value: JsonValue | undefined) => {
    const next = {...chosen};
    if (value === undefined) delete next[name];
    else next[name] = value;
    set({variables: next});
  };
  const own = (name: string) => (chosen && name in chosen ? chosen[name] : undefined);
  return (
    <div className="space-y-2 border-t border-white/[0.06] pt-3">
      <div className="flex items-center gap-1">
        <span className="text-sm font-medium text-foreground">{t("sample.variables")}</span>
        <InfoTip label={t("sample.variables")}>{t("sample.variablesHint")}</InfoTip>
        <span className="ml-auto" />
        {chosen && Object.keys(chosen).length > 0 && (
          <button type="button" onClick={() => set({variables: {}})} className="text-sm text-blue hover:underline">{t("sample.reset")}</button>
        )}
      </div>
      {shown.map((variable) => {
        const value = own(variable.name);
        const set = value !== undefined;
        const ranged = variable.meta?.min !== undefined && variable.meta?.max !== undefined;
        let control: React.ReactNode;
        if (variable.type === "integer" || variable.type === "number") {
          const start = Number(variable.value) || 0;
          const current = typeof value === "number" ? value : start;
          const step = variable.type === "integer" ? 1 : 0.1;
          control = (
            <div className="flex items-center gap-2">
              {ranged && (
                <input type="range" aria-label={variable.name} min={variable.meta!.min} max={variable.meta!.max} step={step} value={current}
                  onChange={(event) => write(variable.name, sampleOfKind(variable, Number(event.target.value)))} className="min-w-0 flex-1 accent-blue" />
              )}
              <NumberInput value={current} step={step} min={ranged ? variable.meta!.min : undefined} max={ranged ? variable.meta!.max : undefined}
                onCommit={(next) => write(variable.name, next === undefined ? undefined : sampleOfKind(variable, next))} className={ranged ? "w-16" : "w-full"} />
            </div>
          );
        } else if (variable.type === "boolean") {
          control = <SwitchInput value={typeof value === "boolean" ? value : variable.value.trim() === "true"} label={variable.name} onCommit={(next) => write(variable.name, next)} />;
        } else if (variable.type === "list") {
          const records = variable.meta?.catalog ? catalogues[variable.meta.catalog] ?? [] : [];
          let start: unknown = [];
          try {
            start = JSON.parse(variable.value) as unknown;
          } catch {
            start = [];
          }
          const current = (Array.isArray(value) ? value : Array.isArray(start) ? start : []).map(String);
          control = records.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {records.map((item) => {
                const on = current.includes(item.id);
                return (
                  <button key={item.id} type="button" aria-pressed={on}
                    onClick={() => write(variable.name, on ? current.filter((entry) => entry !== item.id) : [...current, item.id])}
                    className={cn("h-7 rounded-md px-2 text-sm", on ? "bg-blue/20 text-foreground ring-1 ring-blue/50" : "bg-white/[0.04] text-muted-foreground hover:text-foreground")}>
                    {pickText(item.name, language, item.id)}
                  </button>
                );
              })}
            </div>
          ) : (
            <input key={current.join(",")} defaultValue={current.join(", ")} aria-label={variable.name}
              onBlur={(event) => write(variable.name, event.target.value.split(/[,、，]/u).map((entry) => entry.trim()).filter(Boolean))}
              className="field h-7 w-full rounded-md px-2 text-sm text-foreground outline-none" />
          );
        } else {
          const current = typeof value === "string" ? value : undefined;
          control = (
            <input key={current ?? ""} defaultValue={current ?? ""} placeholder={variable.value.replace(/^"|"$/gu, "")} aria-label={variable.name}
              onBlur={(event) => write(variable.name, event.target.value === "" ? undefined : event.target.value)}
              className="field h-7 w-full rounded-md px-2 text-sm text-foreground outline-none" />
          );
        }
        return (
          <Row key={variable.name} label={variable.name}>
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">{control}</div>
              <button type="button" title={t("sample.start")} aria-label={t("sample.start")} disabled={!set} onClick={() => write(variable.name, undefined)}
                className={cn("grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-white/[0.07] hover:text-foreground", !set && "invisible")}>
                <RotateCcw className="size-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </Row>
        );
      })}
    </div>
  );
}

function Row({label, children, className}: {label: string; children: React.ReactNode; className?: string}) {
  return (
    <div className={cn("grid grid-cols-[5.5rem_1fr] items-center gap-2", className)}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
