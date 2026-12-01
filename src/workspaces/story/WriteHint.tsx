import {useState} from "react";
import {X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {usePromptTurn} from "@/lib/onboarding";
import {markOnboarding, onboardingDone} from "@/lib/prefs";
import {ShortcutKeys} from "@/components/studio/primitives";

// One line above the first scene a new author opens: the two keys that write a
// scene. Dismissed once, it stays away; the empty scene's key list and F1 still
// carry the rest.

function dismissed(): boolean {
  return onboardingDone("writeHint");
}

export function WriteHint() {
  const t = useT(story);
  const [hidden, setHidden] = useState(dismissed);
  // After the tour and tutorial offers have been answered (lib/onboarding.ts).
  const turn = usePromptTurn("writeHint", !hidden);
  if (!turn) return null;
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 border-b border-edge px-3 text-2xs text-muted-foreground">
      <span className="flex items-center gap-1.5"><ShortcutKeys shortcut="/" />{t("hint.insert")}</span>
      <span className="flex items-center gap-1.5"><ShortcutKeys shortcut="@" />{t("hint.speaker")}</span>
      <button
        type="button"
        aria-label={t("hint.dismiss")}
        onClick={() => {
          markOnboarding("writeHint", "dismissed");
          setHidden(true);
        }}
        className="ml-auto flex size-5 items-center justify-center rounded text-faint-foreground transition-colors hover:text-foreground"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
