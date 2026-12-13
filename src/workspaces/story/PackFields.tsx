import {BookOpenText} from "lucide-react";
import {useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {Button} from "@/components/ui/button";
import type {CommandBlock} from "@/lib/story/model";
import {readParam} from "@/lib/story/edit";
import {usePackEditors} from "@/workspaces/packs/state";
import {PhoneOpenFields, phoneOpenCommand} from "./PhoneChat";

// The Story inspector's part for an official pack's commands: TIPS opens
// its editor at the entry or profile the command names; [phone.open] shows
// its conversation as a chat (PhoneChat.tsx).

const tipsCommands = new Set(["tips.unlock", "tips.open", "profile.reveal"]);

export function PackCommandFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(packMessages);
  if (block.name === phoneOpenCommand) return <PhoneOpenFields block={block} index={index} />;
  if (tipsCommands.has(block.name)) {
    const id = readParam(block, block.name === "profile.reveal" ? "character" : "entry");
    return (
      <Button size="sm" variant="secondary" className="w-full" data-testid="tips-edit" onClick={() => usePackEditors.getState().openTips(id?.replace(/^"|"$/gu, ""))}>
        <BookOpenText />{t("data.edit")}
      </Button>
    );
  }
  return null;
}
