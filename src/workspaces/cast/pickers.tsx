import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {FolderInput} from "lucide-react";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {fileUrl} from "@/lib/host/bridge";
import {isTauri, pickFiles} from "@/lib/host/native";
import {fileKind} from "@/lib/project/assets";
import {dirname, join, useProject} from "@/lib/project/store";
import {Picker, type PickerOption} from "@/components/studio/fields";
import {IconButton} from "@/components/studio/primitives";
import {bringIntoProject, imageExtensions, type IncomingFile} from "@/lib/cast/host";
import {useFileInput} from "./shared";

// Choosing project images (sprites, faces, layers) and bringing new ones in.

/** Project-relative paths of every image (and, optionally, layered portrait). */
export function useProjectImages(withPortraits = false): string[] {
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  return React.useMemo(() => files
    .filter((file) => file.kind === "file" && (fileKind(file.path) === "image" || (withPortraits && fileKind(file.path) === "portrait")))
    .map((file) => file.path.slice(root.length + 1))
    .filter((path) => !path.startsWith(".prismatix") && !path.startsWith("node_modules/") && !path.startsWith("dist/"))
    .sort((a, b) => a.localeCompare(b)), [files, root, withPortraits]);
}

export function ImagePicker({value, onCommit, portraits, emptyLabel, placeholder, className}: {
  value: string | undefined;
  onCommit(value: string | undefined): void;
  portraits?: boolean;
  emptyLabel?: string;
  placeholder?: string;
  className?: string;
}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const images = useProjectImages(portraits);
  const options = React.useMemo<PickerOption[]>(() => images.map((path) => ({
    value: path,
    label: path.split("/").pop() ?? path,
    detail: dirname(path),
    keywords: path,
    icon: (
      <span className="checker size-5 shrink-0 overflow-hidden rounded-[3px]">
        {fileKind(path) === "image" && <img src={fileUrl(join(root, path))} alt="" loading="lazy" className="size-full object-contain" />}
      </span>
    ),
  })), [images, root]);
  return (
    <Picker
      value={value}
      options={options}
      onCommit={onCommit}
      emptyLabel={emptyLabel}
      placeholder={placeholder ?? t("picker.searchImages")}
      className={className}
      renderValue={(option, current) => (
        <span className={current ? "min-w-0 flex-1 truncate font-mono text-2xs" : "min-w-0 flex-1 truncate text-faint-foreground"} title={current}>
          {option ? String(current) : current ?? emptyLabel ?? "—"}
        </span>
      )}
    />
  );
}

/**
 * Lets the author pick files from disk: the native dialog in the desktop app,
 * a file input in the browser. Files are copied into `folder` (project-relative).
 */
export function useImportFiles(folder: string, onImported: (relPaths: string[]) => void, options: {multiple?: boolean} = {}) {
  const t = useT(cast);
  const root = useProject((state) => state.root) ?? "";
  const handle = React.useCallback(async (items: IncomingFile[]) => {
    try {
      const chosen = options.multiple === false ? items.slice(0, 1) : items;
      const results = await bringIntoProject(chosen, join(root, folder));
      await useProject.getState().refreshFiles();
      onImported(results.map((result) => result.path.slice(root.length + 1)));
    } catch (error) {
      showError(t("error.import", {message: errorText(error)}), error);
    }
  }, [root, folder, onImported, options.multiple, t]);
  const input = useFileInput((items) => void handle(items));
  const open = React.useCallback(async () => {
    if (isTauri()) {
      const paths = await pickFiles({title: t("picker.importTitle"), extensions: imageExtensions, name: t("picker.images")});
      if (paths.length > 0) await handle(paths.map((path) => ({kind: "path", path})));
    } else input.open();
  }, [handle, input, t]);
  return {open, element: input.element};
}

export function ImportButton({folder, onImported, label, multiple}: {folder: string; onImported(relPaths: string[]): void; label?: string; multiple?: boolean}) {
  const t = useT(cast);
  const importer = useImportFiles(folder, onImported, {multiple});
  return (
    <>
      <IconButton icon={FolderInput} label={label ?? t("action.importImage")} onClick={() => void importer.open()} />
      {importer.element}
    </>
  );
}
