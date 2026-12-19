import {useEffect, useMemo} from "react";
import {extensionCommandSpec, setExtensionCommands, setMacroCommands} from "@/lib/story/catalog";
import {previewSkipOf} from "./manifest";
import {setExtensionTextEffects} from "@/lib/story/markup";
import {macroCommandSpecOf, macrosOfText} from "@/lib/story/macros";
import {useExtensions} from "./discover";
import {packDeclaration, packageIdOf} from "@/lib/packs/declarations";
import {reservedStoryNames, useProjectStories} from "./stories";

// Keeps the Story command catalog in step with the project's registered
// `.pxextension` manifests and its macros, so their commands get typed
// inspectors, Tab-walkable parameters and a place in the insert menu like the
// built-in ones.

export function ExtensionCatalogSync() {
  const extensions = useExtensions();
  useEffect(() => {
    const specs = extensions
      .filter((entry) => entry.registered && entry.manifest)
      .flatMap((entry) => (entry.manifest!.commands ?? []).map((command) =>
        extensionCommandSpec(command.id, command.parameters ?? [], {
          label: command.displayName,
          description: command.description,
          extension: entry.rel,
          // The words per editor language the manifest gives (engine 502af7c0): names, hints, fields.
          ...(command.labels ? {labels: command.labels} : {}),
          ...(command.descriptions ? {descriptions: command.descriptions} : {}),
          ...(command.result ? {result: command.result} : {}),
          ...(previewSkipOf(command, entry.manifest!) ? {previewSkipped: previewSkipOf(command, entry.manifest!)} : {}),
        }, packDeclaration(packageIdOf(entry.rel))?.parameters)));
    setExtensionCommands(specs);
    // Their text tags ([bounce]…[/bounce]): marks in the text, and a choice in Text style.
    setExtensionTextEffects(extensions.filter((entry) => entry.registered && entry.manifest).flatMap((entry) => (entry.manifest!.textTags ?? [])
      .filter((tag) => typeof tag?.name === "string")
      .map((tag) => ({name: tag.name, ...(tag.displayName ? {label: tag.displayName} : {}), extension: entry.rel,
        ...(tag.parameters ? {parameters: tag.parameters} : {})}))));
  }, [extensions]);
  useEffect(() => () => {
    setExtensionCommands([]);
    setExtensionTextEffects([]);
  }, []);
  return <MacroCatalogSync />;
}

/**
 * Every macro the project defines, shared ones first. A scene's own macro is
 * listed for every scene (the build only lets its own file call it; the
 * editor's problems say so where it is called from elsewhere).
 */
function MacroCatalogSync() {
  const stories = useProjectStories();
  const macros = useMemo(() => {
    const seen = new Set<string>();
    const ordered = [...stories].sort((a, b) => Number(b.shared) - Number(a.shared));
    // Typed parameters and the comment above [macro] (engine b873de50): each is a command with pickers.
    return ordered.flatMap((story) => (story.text === null ? [] : macrosOfText(story.text, story.rel, story.shared))).filter((macro) => {
      if (!macro.name || reservedStoryNames.has(macro.name) || seen.has(macro.name)) return false;
      seen.add(macro.name);
      return true;
    });
  }, [stories]);
  useEffect(() => {
    setMacroCommands(macros.map(macroCommandSpecOf));
  }, [macros]);
  useEffect(() => () => setMacroCommands([]), []);
  return null;
}
