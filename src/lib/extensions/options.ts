import * as React from "react";
import {useProject} from "@/lib/project/store";
import {useLocale} from "@/lib/i18n";
import type {OptionsFrom} from "./manifest";
import {optionsAt} from "./patterns";
import {resolveProjectPath} from "./studio/calls";
import {provideOptions, providerSide, splitQualified, useStudioHost} from "./studio/host";
import type {OptionItem} from "./studio/sandbox";
import {packOptions, type PackDataSource} from "@/lib/packs/declarations";

// The dropdown of a string/token parameter with `optionsFrom`: read from the
// JSON resource a sibling parameter names (at a JSON pointer), or asked of a
// Studio side's `parameterOptions` provider. When neither works the editor
// falls back to a plain text field and says why.

export type {OptionItem};

export type OptionsState =
  | {state: "idle"; options: []; waitingFor?: string}
  | {state: "loading"; options: OptionItem[]}
  | {state: "ready"; options: OptionItem[]}
  | {state: "failed"; options: []; message: string};

const idle: OptionsState = {state: "idle", options: []};

/** `parameters`: the other arguments by name, as plain values (a resource is its project-relative path). */
export function useParameterOptions(source: OptionsFrom | PackDataSource | null | undefined, parameters: Record<string, unknown>): OptionsState {
  const root = useProject((state) => state.root);
  const locale = useLocale((state) => state.locale);
  const pointer = source && "pointer" in source ? source : null;
  const provider = source && "provider" in source ? source.provider : null;
  // An official pack's data file (lib/packs/declarations.ts): its items, named in the interface language.
  const data = source && "data" in source ? source : null;
  const dataPath = data && root ? `${root}/${data.data.file}` : null;
  const dataText = useProject((state) => (dataPath ? state.documents[dataPath]?.text : undefined));
  const [dataMissing, setDataMissing] = React.useState(false);
  React.useEffect(() => {
    setDataMissing(false);
    if (!dataPath) return;
    void useProject.getState().loadText(dataPath).catch(() => setDataMissing(true));
  }, [dataPath]);
  const parametersText = JSON.stringify(parameters);
  const fromData = React.useMemo<OptionsState>(() => {
    if (!data) return idle;
    if (dataMissing) return {state: "ready", options: []};
    if (dataText === undefined) return {state: "loading", options: []};
    try {
      return {state: "ready", options: packOptions(data, JSON.parse(dataText), JSON.parse(parametersText) as Record<string, unknown>, locale)};
    } catch (error) {
      return {state: "failed", options: [], message: (error as Error).message};
    }
  }, [data, dataMissing, dataText, parametersText, locale]);

  // Pointer: the sibling's file, through the project store (it follows edits on disk).
  const resource = pointer ? parameters[pointer.parameter] : undefined;
  const resourcePath = React.useMemo(() => {
    if (!pointer || !root || typeof resource !== "string" || resource.trim() === "") return null;
    try {
      return resolveProjectPath(root, resource.trim());
    } catch {
      return undefined;
    }
  }, [pointer, root, resource]);
  const resourceText = useProject((state) => (resourcePath ? state.documents[resourcePath]?.text : undefined));
  const [readError, setReadError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setReadError(null);
    if (!resourcePath) return;
    void useProject.getState().loadText(resourcePath).catch((error: Error) => setReadError(error.message || resourcePath));
  }, [resourcePath]);
  const fromPointer = React.useMemo<OptionsState>(() => {
    if (!pointer) return idle;
    if (resourcePath === null) return {state: "idle", options: [], waitingFor: pointer.parameter};
    if (resourcePath === undefined) return {state: "failed", options: [], message: `${String(resource)} is not a project path`};
    if (readError) return {state: "failed", options: [], message: readError};
    if (resourceText === undefined) return {state: "loading", options: []};
    try {
      const values = optionsAt(JSON.parse(resourceText), pointer.pointer, pointer.take ?? "keys");
      return {state: "ready", options: values.map((value) => ({value}))};
    } catch (error) {
      return {state: "failed", options: [], message: (error as Error).message};
    }
  }, [pointer, resourcePath, resource, readError, resourceText]);

  // Provider: asked again when the other arguments change or its extension (re)loads.
  const extension = provider ? splitQualified(provider)?.extension : undefined;
  const status = useStudioHost((state) => (extension ? providerSide(extension, state.sides)?.status : undefined));
  const parametersKey = JSON.stringify(parameters);
  const [fromProvider, setFromProvider] = React.useState<OptionsState>(idle);
  React.useEffect(() => {
    if (!provider) return;
    let cancelled = false;
    setFromProvider((current) => ({state: "loading", options: current.options}));
    void provideOptions(provider, JSON.parse(parametersKey) as Record<string, unknown>).then((options) => {
      if (!cancelled) setFromProvider({state: "ready", options});
    }, (error: Error) => {
      if (!cancelled) setFromProvider({state: "failed", options: [], message: error.message});
    });
    return () => {
      cancelled = true;
    };
  }, [provider, parametersKey, status, locale]);

  if (data) return fromData;
  if (pointer) return fromPointer;
  if (provider) return fromProvider;
  return idle;
}
