import {useEffect, useMemo, useRef, useState} from "react";
import {ArrowRight, CornerDownRight, Info, IterationCw, ListChecks, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {useProject} from "@/lib/project/store";
import {inputClass} from "@/components/studio/fields";
import {planConnection, type ConnectionKind, type ConnectionPlan} from "@/lib/flow/story-edit";
import {ConditionInput, type VariableOption} from "../panels/ConditionInput";

// Asked after a drag from one scene (or label) to another: what kind of
// connection to write, with a preview of where it goes in the Story.

export interface PendingConnection {
  sourceScene: string;
  /** Section label to leave from; undefined = the scene's last section. */
  section?: string | null;
  targetScene: string;
  targetLabel: string | null;
  from: string;
  to: string;
  /** Canvas-relative position of the drop. */
  x: number;
  y: number;
  /** The kind to start with (Add a choice to… from the menu). */
  kind?: ConnectionKind;
}

const kinds: {kind: ConnectionKind; icon: typeof ArrowRight}[] = [
  {kind: "jump", icon: ArrowRight},
  {kind: "choice", icon: ListChecks},
  {kind: "call", icon: IterationCw},
];

export function ConnectPopover({pending, variables, bounds, onCancel, onConfirm}: {
  pending: PendingConnection;
  variables: readonly VariableOption[];
  bounds: {width: number; height: number};
  onCancel(): void;
  onConfirm(choice: {kind: ConnectionKind; text: string; condition: string}): void;
}) {
  const t = useT(flowMessages);
  const sourcePath = useProject((state) => state.scenes.find((scene) => scene.id === pending.sourceScene)?.path);
  const text = useProject((state) => (sourcePath ? state.documents[sourcePath]?.text : undefined));
  const plans = useMemo(() => {
    const result = new Map<ConnectionKind, ConnectionPlan>();
    if (text === undefined) return result;
    for (const {kind} of kinds) {
      try {
        result.set(kind, planConnection(text, kind, pending.section));
      } catch {
        // An unreadable Story still connects; the preview is just missing.
      }
    }
    return result;
  }, [text, pending.section]);
  const [kind, setKind] = useState<ConnectionKind>(() => pending.kind ?? (plans.get("jump")?.afterChoice ? "choice" : "jump"));
  const [choiceText, setChoiceText] = useState("");
  const [condition, setCondition] = useState("");
  const [showRule, setShowRule] = useState(false);
  const textInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (kind === "choice") textInput.current?.focus();
    else root.current?.focus();
  }, [kind]);

  const plan = plans.get(kind);
  const note = !plan ? null
    : plan.replaces ? {tone: "warning", text: t("connect.replaces", {line: plan.replaces.line, source: plan.replaces.source})}
    : plan.afterChoice ? {tone: "warning", text: t("connect.afterChoice")}
    : plan.joinsChoice ? {tone: "neutral", text: t("connect.joins", {line: plan.joinsChoice.line})}
    : plan.createsChoice ? {tone: "neutral", text: t("connect.creates")}
    : kind === "call" ? {tone: "neutral", text: t("connect.callBefore")}
    : {tone: "neutral", text: t("connect.append")};

  const canConfirm = kind !== "choice" || choiceText.trim().length > 0;
  const confirm = () => {
    if (canConfirm) onConfirm({kind, text: choiceText.trim(), condition: condition.trim()});
  };

  const width = 300;
  const left = Math.max(8, Math.min(pending.x + 12, bounds.width - width - 8));
  const top = Math.max(8, Math.min(pending.y - 20, bounds.height - (kind === "choice" ? 330 : 230)));

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-label={t("connect.title")}
      className="glass-strong absolute z-30 rounded-xl p-3 outline-none animate-in fade-in-0 zoom-in-95 duration-150"
      style={{left, top, width}}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onCancel();
        if (event.key === "Enter" && !event.nativeEvent.isComposing && (event.target as HTMLElement).tagName !== "INPUT") confirm();
        if (event.key === "Enter" && (event.target as HTMLElement) === textInput.current) confirm();
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mb-2.5 flex items-center gap-1.5">
        <span className="min-w-0 truncate text-xs font-medium text-foreground">{pending.from}</span>
        <ArrowRight className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} />
        <span className="min-w-0 truncate text-xs font-medium text-foreground">{pending.to}</span>
        <button type="button" aria-label={t("dialog.cancel")} onClick={onCancel} className="ml-auto rounded p-0.5 text-faint-foreground hover:bg-white/10 hover:text-foreground">
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      <div role="radiogroup" className="grid grid-cols-3 gap-1">
        {kinds.map(({kind: option, icon: Icon}) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={kind === option}
            onClick={() => setKind(option)}
            className={cn(
              "flex flex-col items-start gap-0.5 rounded-lg border px-2 py-1.5 text-left transition-colors duration-150",
              kind === option ? "border-blue/50 bg-blue/12" : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]",
            )}
          >
            <span className={cn("flex items-center gap-1 text-xs font-medium", kind === option ? "text-foreground" : "text-muted-foreground")}>
              <Icon className={cn("size-3.5", option === "choice" ? "text-cat-flow" : "")} strokeWidth={1.75} />
              {t(`connect.${option}` as const)}
            </span>
            <span className="text-[10px] leading-tight text-faint-foreground">{t(`connect.${option}.hint` as const)}</span>
          </button>
        ))}
      </div>
      {kind === "choice" && (
        <div className="mt-2.5 space-y-2">
          <label className="block space-y-1">
            <span className="text-2xs text-muted-foreground">{t("connect.text")}</span>
            <input
              ref={textInput}
              value={choiceText}
              onChange={(event) => setChoiceText(event.target.value)}
              placeholder={t("connect.text.placeholder")}
              className={inputClass}
            />
          </label>
          <div className="space-y-1">
            <span className="text-2xs text-muted-foreground">{t("connect.condition")}</span>
            <ConditionInput value={condition} live onCommit={setCondition} variables={variables} placeholder={t("connect.condition.placeholder")} onEnter={confirm} />
          </div>
        </div>
      )}
      {note && (
        <p className={cn("mt-2.5 flex items-start gap-1.5 text-2xs leading-snug", note.tone === "warning" ? "text-warning" : "text-muted-foreground")}>
          <CornerDownRight className="mt-px size-3 shrink-0" strokeWidth={1.75} />
          <span>{note.text}</span>
        </p>
      )}
      {pending.section !== undefined && pending.section !== null && (
        <p className="mt-1 pl-[18px] font-mono text-[10px] text-faint-foreground">{t("connect.fromSection", {label: pending.section})}</p>
      )}
      {showRule && <p className="mt-2 rounded-md bg-white/[0.04] p-2 text-[11px] leading-relaxed text-muted-foreground">{t("connect.rule.body")}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={() => setShowRule((value) => !value)} className="flex items-center gap-1 text-2xs text-faint-foreground hover:text-foreground">
          <Info className="size-3" strokeWidth={1.75} />{t("connect.rule")}
        </button>
        <button type="button" onClick={onCancel} className="ml-auto h-7 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-white/[0.07] hover:text-foreground">
          {t("dialog.cancel")}
        </button>
        <button
          type="button"
          disabled={!canConfirm}
          onClick={confirm}
          title={canConfirm ? undefined : t("connect.needText")}
          className="h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {t("connect.confirm")}
        </button>
      </div>
    </div>
  );
}
