import {X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {usePromptTurn} from "@/lib/onboarding";
import {getPref, markOnboarding, prefsLoaded, setPrefEntry, usePref} from "@/lib/prefs";
import {triggerShortcuts, type LineTrigger} from "@/lib/story/line-triggers";
import {afterUse, writeHintMode} from "@/lib/story/write-hint";
import {ShortcutKeys} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {newLineBelow, useEditor} from "./controller";

// One line above the Story editor: the two keys that write a scene, each a
// button that opens its list (for input methods that type something else for
// "/" or "@"), with the shortcut that works with any input method in its
// tooltip. Closed, or once each list has been used a few times, it folds into
// two toolbar buttons (lib/story/write-hint.ts); Preferences brings it back.

/** Whether the hint line is folded into the toolbar's buttons (prefs read and line closed or learned). */
export function useHintFolded(): boolean {
  const flags = usePref("onboarding");
  return prefsLoaded() && writeHintMode(flags) === "buttons";
}

// Each time the command list or the speaker list opens (by key, button or shortcut), one use counts.
useEditor.subscribe((state, previous) => {
  if (state.menuOpen && !previous.menuOpen) recordTriggerUse("/");
  if (state.speakerMenu && !previous.speakerMenu) recordTriggerUse("@");
});

/** Counts a use of a list toward folding the hint line away. */
function recordTriggerUse(trigger: LineTrigger) {
  if (!prefsLoaded()) return;
  const entries = afterUse(getPref("onboarding"), trigger);
  if (!entries) return;
  for (const [key, value] of Object.entries(entries)) void setPrefEntry("onboarding", key, value);
}

export function WriteHint() {
  const t = useT(story);
  const flags = usePref("onboarding");
  const shown = prefsLoaded() && writeHintMode(flags) === "line";
  // After the tour and tutorial offers have been answered (lib/onboarding.ts).
  const turn = usePromptTurn("writeHint", shown, true);
  if (!turn) return null;
  const hint = (trigger: LineTrigger, label: string) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => newLineBelow({text: trigger})}
          className="flex h-6 items-center gap-1.5 rounded-md px-1.5 transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <ShortcutKeys shortcut={trigger} />{label}
        </button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2 text-sm">
        {t("hint.anyInput")} <ShortcutKeys shortcut={triggerShortcuts[trigger]} />
      </TooltipContent>
    </Tooltip>
  );
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-edge px-2 text-sm text-muted-foreground">
      {hint("/", t("hint.insert"))}
      {hint("@", t("hint.speaker"))}
      <button
        type="button"
        aria-label={t("hint.dismiss")}
        title={t("hint.dismiss")}
        onClick={() => markOnboarding("writeHint", "dismissed")}
        className="ml-auto flex size-6 items-center justify-center rounded text-faint-foreground transition-colors hover:text-foreground"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
