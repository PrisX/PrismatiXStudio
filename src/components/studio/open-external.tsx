import {useEffect, useState} from "react";
import {AppWindow, Code2, ExternalLink, FolderSearch} from "lucide-react";
import {create} from "zustand";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {app, shell} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {IconButton} from "./primitives";

// Opening project files in other tools: code editors (at a line), the
// application the user chose for images or audio, the system default, or the
// file manager.

const editorNames: Record<string, string> = {
  vscode: "VS Code", cursor: "Cursor", windsurf: "Windsurf", zed: "Zed", sublime: "Sublime Text", webstorm: "WebStorm",
};

interface ExternalTools {
  editors: {id: string; command: string; path: string}[];
  preferredEditor: string | null;
  imageApp: string | null;
  audioApp: string | null;
  loaded: boolean;
  load(): Promise<void>;
}

export const useExternalTools = create<ExternalTools>((set, get) => ({
  editors: [],
  preferredEditor: null,
  imageApp: null,
  audioApp: null,
  loaded: false,
  async load() {
    if (get().loaded) return;
    const [editors, settings] = await Promise.all([shell.editors().catch(() => []), app.readSettings().catch(() => ({}))]);
    const prefs = settings as {preferredEditor?: string; imageApp?: string; audioApp?: string};
    set({
      editors,
      preferredEditor: prefs.preferredEditor ?? editors[0]?.id ?? null,
      imageApp: prefs.imageApp ?? null,
      audioApp: prefs.audioApp ?? null,
      loaded: true,
    });
  },
}));

/** Opens `path` the way its kind suggests: code at a line, media in the chosen app. */
export async function openExternally(path: string, line?: number) {
  const tools = useExternalTools.getState();
  await tools.load();
  const kind = fileKind(path);
  if (kind === "image" && tools.imageApp) return shell.edit(path, {application: tools.imageApp});
  if (kind === "audio" && tools.audioApp) return shell.edit(path, {application: tools.audioApp});
  if (["image", "audio", "video", "font"].includes(kind)) return shell.open(path);
  if (tools.preferredEditor) return shell.edit(path, {editor: tools.preferredEditor, line});
  // Code and text without a code editor: shown in its folder, never handed to the system's default program.
  return shell.reveal(path);
}

export function OpenExternalButton({path, line, label}: {path: string; line?: number; label?: string}) {
  const t = useT(common);
  const {editors, preferredEditor, load} = useExternalTools();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  const kind = fileKind(path);
  const code = !["image", "audio", "video", "font"].includes(kind);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <IconButton icon={ExternalLink} label={label ?? t("action.openExternal")} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {code && editors.map((editor) => (
          <DropdownMenuItem key={editor.id} onSelect={() => void shell.edit(path, {editor: editor.id, line})}>
            <Code2 />
            {t("action.openInEditor", {editor: editorNames[editor.id] ?? editor.command})}
            {editor.id === preferredEditor && <span className="ml-auto text-2xs text-faint-foreground">↵</span>}
          </DropdownMenuItem>
        ))}
        {!code && (
          <DropdownMenuItem onSelect={() => void openExternally(path)}>
            <AppWindow /> {t("action.openExternal")}
          </DropdownMenuItem>
        )}
        {/* Code goes to a code editor only: the system's default program might run it. */}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void shell.reveal(path)}>
          <FolderSearch /> {t("action.reveal")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
