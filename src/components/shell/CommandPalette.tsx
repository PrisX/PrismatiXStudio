import {useMemo} from "react";
import {FileText, UserRound} from "lucide-react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {runCommand, useCommands} from "@/lib/commands";
import {useProject} from "@/lib/project/store";
import {workspaces} from "@/workspaces/registry";
import {Dialog, DialogContent, DialogDescription, DialogTitle} from "@/components/ui/dialog";
import {ShortcutKeys} from "@/components/studio/primitives";
import {VirtualPalette, type PaletteItem} from "@/components/studio/virtual-palette";

// Commands, workspaces, scenes and characters in one searchable list. A ported
// game has hundreds of scenes, so only the rows on screen are drawn.

export function CommandPalette() {
  const t = useT(common);
  const open = useNav((state) => state.paletteOpen);
  const setOpen = useNav((state) => state.setPaletteOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="glass-strong max-w-[37.5rem] gap-0 overflow-hidden border-white/10 bg-popover p-0">
        <DialogTitle className="sr-only">{t("palette.open")}</DialogTitle>
        <DialogDescription className="sr-only">{t("palette.placeholder")}</DialogDescription>
        <PaletteList />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted while the palette is open, so the query starts empty each time. */
function PaletteList() {
  const t = useT(common);
  const setOpen = useNav((state) => state.setPaletteOpen);
  const go = useNav((state) => state.go);
  const show = useNav((state) => state.show);
  const commands = useCommands((state) => state.commands);
  const scenes = useProject((state) => state.scenes);
  const characters = useProject((state) => state.characters);

  const items = useMemo(() => {
    const run = (action: () => void) => () => {
      setOpen(false);
      // Let the dialog close before the action moves focus.
      requestAnimationFrame(action);
    };
    const list: PaletteItem[] = [];
    for (const command of commands.values()) {
      if (command.hidden || (command.enabled && !command.enabled())) continue;
      list.push({
        id: `command:${command.id}`,
        group: command.group ?? t("palette.group.general"),
        title: command.title,
        search: `${command.title} ${command.keywords ?? ""} ${command.id}`,
        icon: command.icon,
        end: command.shortcut ? <ShortcutKeys shortcut={command.shortcut} /> : undefined,
        onSelect: run(() => runCommand(command)),
      });
    }
    for (const entry of workspaces) {
      const name = t(`ws.${entry.id}` as const);
      list.push({
        id: `workspace:${entry.id}`,
        group: t("palette.group.navigate"),
        title: name,
        detail: t(`ws.${entry.id}.hint` as const),
        search: `go ${name} ${entry.id}`,
        icon: entry.icon,
        end: <ShortcutKeys shortcut={entry.shortcut} />,
        onSelect: run(() => go(entry.id)),
      });
    }
    for (const scene of scenes) {
      list.push({
        id: `scene:${scene.id}`,
        group: t("palette.group.scenes"),
        title: scene.title,
        search: `scene ${scene.id} ${scene.title}`,
        icon: FileText,
        end: <span className="font-mono text-xs text-faint-foreground">{scene.id}</span>,
        onSelect: run(() => show({workspace: "story", path: scene.path})),
      });
    }
    for (const character of characters) {
      list.push({
        id: `character:${character.path}`,
        group: t("palette.group.characters"),
        title: character.displayName,
        search: `character ${character.alias} ${character.displayName}`,
        icon: UserRound,
        end: <span className="font-mono text-xs text-faint-foreground">{character.alias}</span>,
        onSelect: run(() => show({workspace: "cast", item: character.alias})),
      });
    }
    return list;
  }, [commands, scenes, characters, t, setOpen, go, show]);

  return <VirtualPalette items={items} placeholder={t("palette.placeholder")} empty={t("palette.empty")} label={t("palette.open")} />;
}
