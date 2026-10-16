import {useEffect} from "react";
import {extensionCommandSpec, setExtensionCommands} from "@/lib/story/catalog";
import {useExtensions} from "./discover";

// Keeps the Story command catalog in step with the project's registered
// `.pxextension` manifests, so their commands get typed inspectors and a
// place in the insert menu like the built-in ones.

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
        })));
    setExtensionCommands(specs);
  }, [extensions]);
  useEffect(() => () => setExtensionCommands([]), []);
  return null;
}
