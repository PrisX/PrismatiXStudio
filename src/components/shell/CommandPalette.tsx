import {useMemo} from "react";
import {FileText, UserRound} from "lucide-react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {runCommand, useCommands} from "@/lib/commands";
import {useProject} from "@/lib/project/store";
import {workspaces} from "@/workspaces/registry";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import {ShortcutKeys} from "@/components/studio/primitives";

export function CommandPalette() {
  const t = useT(common);
  const open = useNav((state) => state.paletteOpen);
  const setOpen = useNav((state) => state.setPaletteOpen);
  const go = useNav((state) => state.go);
  const show = useNav((state) => state.show);
  const commands = useCommands((state) => state.commands);
  const scenes = useProject((state) => state.scenes);
  const characters = useProject((state) => state.characters);

  const grouped = useMemo(() => {
    const groups = new Map<string, typeof list>();
    const list = [...commands.values()].filter((command) => !command.hidden && (!command.enabled || command.enabled()));
    for (const command of list) {
      const group = command.group ?? t("palette.group.general");
      groups.set(group, [...(groups.get(group) ?? []), command]);
    }
    return [...groups.entries()];
  }, [commands, t]);

  const run = (action: () => void) => {
    setOpen(false);
    // Let the dialog close before the action moves focus.
    requestAnimationFrame(action);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title={t("palette.open")} description={t("palette.placeholder")} className="glass-strong max-w-[600px] border-white/10 bg-popover">
      <CommandInput placeholder={t("palette.placeholder")} />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>{t("palette.empty")}</CommandEmpty>
        {grouped.map(([group, items]) => (
          <CommandGroup key={group} heading={group}>
            {items.map((command) => {
              const Icon = command.icon;
              return (
                <CommandItem key={command.id} value={`${command.title} ${command.keywords ?? ""} ${command.id}`} onSelect={() => run(() => runCommand(command))}>
                  {Icon && <Icon strokeWidth={1.75} />}
                  <span>{command.title}</span>
                  {command.shortcut && <ShortcutKeys shortcut={command.shortcut} className="ml-auto" />}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
        <CommandGroup heading={t("palette.group.navigate")}>
          {workspaces.map((entry) => {
            const Icon = entry.icon;
            return (
              <CommandItem key={entry.id} value={`go ${t(`ws.${entry.id}` as const)} ${entry.id}`} onSelect={() => run(() => go(entry.id))}>
                <Icon strokeWidth={1.75} />
                <span>{t(`ws.${entry.id}` as const)}</span>
                <span className="text-xs text-faint-foreground">{t(`ws.${entry.id}.hint` as const)}</span>
                <ShortcutKeys shortcut={entry.shortcut} className="ml-auto" />
              </CommandItem>
            );
          })}
        </CommandGroup>
        {scenes.length > 0 && (
          <CommandGroup heading={t("palette.group.scenes")}>
            {scenes.map((scene) => (
              <CommandItem key={scene.id} value={`scene ${scene.id} ${scene.title}`} onSelect={() => run(() => show({workspace: "story", path: scene.path}))}>
                <FileText strokeWidth={1.75} />
                <span>{scene.title}</span>
                <span className="ml-auto font-mono text-2xs text-faint-foreground">{scene.id}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {characters.length > 0 && (
          <CommandGroup heading={t("palette.group.characters")}>
            {characters.map((character) => (
              <CommandItem key={character.path} value={`character ${character.alias} ${character.displayName}`} onSelect={() => run(() => show({workspace: "cast", item: character.alias}))}>
                <UserRound strokeWidth={1.75} />
                <span>{character.displayName}</span>
                <span className="ml-auto font-mono text-2xs text-faint-foreground">{character.alias}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
