import {AlertTriangle, CircleStop, CornerDownRight, Flag, Lock, Split} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import type {Step, Trace} from "@/lib/play/storyboard";
import {stripMarkup} from "@/components/stage/markup";
import {openInStory} from "./links";

/** The menu as the player sees it, over the stage. */
export function ChoiceOverlay({step, waiting, onChoose}: {step: Step; waiting: boolean; onChoose(option: number): void}) {
  const t = useT(messages);
  const choice = step.choice!;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/35 p-6">
      <div className="w-full max-w-md space-y-2">
        <p className="flex items-center justify-center gap-1.5 text-2xs font-medium tracking-wide text-white/70 uppercase">
          <Split className="size-3" strokeWidth={2} />
          {waiting ? t("choice.waiting") : t("choice.made")}
        </p>
        {choice.options.map((option, index) => {
          const chosen = choice.chosen === index;
          const target = [option.label ? `*${option.label}` : null, option.scene ? `scene=${option.scene}` : null].filter(Boolean).join(" ");
          return (
            <button
              key={index}
              type="button"
              onClick={() => onChoose(index)}
              className={cn(
                "group glass-strong flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left transition-all duration-150",
                chosen && choice.decided ? "ring-1 ring-iris/70" : "hover:-translate-y-px hover:ring-1 hover:ring-white/25",
                !option.available && "opacity-55",
              )}
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-white/10 font-mono text-[10px] text-white/70">{index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white">{stripMarkup(option.text)}</span>
                <span className="mt-0.5 flex items-center gap-1 truncate font-mono text-2xs text-white/45">
                  <CornerDownRight className="size-2.5 shrink-0" strokeWidth={2} />
                  {target || t("choice.continue")}
                  {option.condition && (
                    <span className={cn("ml-1 flex items-center gap-0.5", option.unknown ? "text-warning" : option.available ? "text-success/80" : "text-danger/90")}>
                      {!option.available && <Lock className="size-2.5" strokeWidth={2} />}
                      if {option.condition}
                    </span>
                  )}
                </span>
              </span>
              {chosen && !choice.decided && <span className="shrink-0 text-2xs text-white/45">{t("choice.assumed")}</span>}
              {chosen && choice.decided && <span className="shrink-0 text-2xs text-iris">{t("choice.chosen")}</span>}
            </button>
          );
        })}
        <p className="text-center text-2xs text-white/50">{t("choice.keys")}</p>
      </div>
    </div>
  );
}

/** Why the route stops where it does. */
export function EndingBanner({trace, inline}: {trace: Trace; inline?: boolean}) {
  const t = useT(messages);
  const ending = trace.ending;
  const problem = ending.kind === "missing" || ending.kind === "loop" || ending.kind === "return" || ending.kind === "limit";
  const text = t(`ending.${ending.kind}` as const, {detail: ending.detail ?? "", scene: ending.sceneId ?? ""});
  const Icon = problem ? AlertTriangle : ending.kind === "end" ? Flag : CircleStop;
  const content = (
    <>
      <Icon className={cn("size-3.5 shrink-0", problem ? "text-warning" : "text-muted-foreground")} strokeWidth={1.75} />
      <span className={cn("text-xs", problem ? "text-warning" : "text-foreground")}>{text}</span>
      {ending.sceneId && ending.line && (
        <button type="button" onClick={() => openInStory(ending.sceneId!, ending.line!)} className="pointer-events-auto font-mono text-2xs text-muted-foreground hover:text-foreground hover:underline">
          {ending.sceneId}:{ending.line}
        </button>
      )}
    </>
  );
  if (inline) return <span className="flex items-center gap-2">{content}</span>;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
      <div className="glass-strong flex items-center gap-2 rounded-full px-3.5 py-1.5">{content}</div>
    </div>
  );
}
