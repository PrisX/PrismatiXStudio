import * as React from "react";
import {Info} from "lucide-react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {cn} from "@/lib/utils";
import {Popover, PopoverAnchor, PopoverContent, PopoverTrigger} from "@/components/ui/popover";

// The one way the Studio keeps an explanation out of the default view yet one
// step away (.claude/ux-rules.md): a small info mark beside a label. It opens
// on hover (mouse), on keyboard focus, and on click or tap, and screen readers
// get the same text through aria-describedby on the control (see
// FieldA11yContext): the text is always in the page, hidden.

/** What a labelled control reads its label and description ids from (Row, Field). */
export const FieldA11yContext = React.createContext<{labelId?: string; descriptionId?: string} | null>(null);

/**
 * aria-labelledby / aria-describedby for a control inside a Row or Field.
 * Props the caller passes win, so a control with its own label keeps it.
 */
export function useFieldA11y(own?: {"aria-label"?: string; "aria-labelledby"?: string; "aria-describedby"?: string}): {"aria-labelledby"?: string; "aria-describedby"?: string} {
  const context = React.useContext(FieldA11yContext);
  if (!context) return {};
  return {
    "aria-labelledby": own?.["aria-label"] || own?.["aria-labelledby"] ? own?.["aria-labelledby"] : context.labelId,
    "aria-describedby": [own?.["aria-describedby"], context.descriptionId].filter(Boolean).join(" ") || undefined,
  };
}

/** The ids a field pattern hands to its control and its info mark. */
export function fieldIds(base: string, parts: {description: boolean}): {labelId: string; descriptionId?: string} {
  return {labelId: `${base}-label`, descriptionId: parts.description ? `${base}-description` : undefined};
}

export function InfoTip({children, settingKey, docs, label, descriptionId, className, side = "top", text}: {
  /** The explanation: one or two short sentences. */
  children?: React.ReactNode;
  /** The JSON key, for people who search the files or the docs. */
  settingKey?: string;
  /** A docs link or button shown under the text. */
  docs?: React.ReactNode;
  /** What the mark explains (its accessible name is "About {label}"). */
  label?: string;
  /** The id of the visually hidden copy of the text, for aria-describedby; made here when not given. */
  descriptionId?: string;
  className?: string;
  side?: "top" | "right" | "bottom" | "left";
  /** A word beside the mark ("About this"), for a mark that stands alone rather than beside a label. */
  text?: React.ReactNode;
}) {
  const t = useT(common);
  const [open, setOpen] = React.useState(false);
  const generated = React.useId();
  const id = descriptionId ?? `${generated}-tip`;
  const hoverTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinned = React.useRef(false);
  const clear = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  React.useEffect(() => clear, []);
  const hoverOpen = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clear();
    hoverTimer.current = setTimeout(() => setOpen(true), 250);
  };
  const hoverClose = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse" || pinned.current) return;
    clear();
    hoverTimer.current = setTimeout(() => setOpen(false), 150);
  };
  if (!children && !settingKey) return null;
  return (
    <Popover open={open} onOpenChange={(next) => {
      if (!next) pinned.current = false;
      setOpen(next);
    }}>
      <PopoverAnchor asChild>
        <span className={cn("-my-1.5 inline-flex shrink-0", className)}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={label ? t("info.about", {label}) : t("info.more")}
              aria-describedby={id}
              data-info-tip=""
              onPointerEnter={hoverOpen}
              onPointerLeave={hoverClose}
              onClick={(event) => {
                // A click pins it open (a tap on touch opens it); a second click closes it.
                event.preventDefault();
                clear();
                pinned.current = !open || !pinned.current;
                setOpen(pinned.current);
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) setOpen(true);
              }}
              onBlur={(event) => {
                if (!pinned.current && !event.relatedTarget?.closest?.("[data-info-tip-content]")) setOpen(false);
              }}
              className={cn(
                "inline-flex h-7 items-center justify-center gap-1.5 rounded-md text-faint-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground data-[state=open]:text-foreground",
                text ? "px-1.5 text-sm" : "w-7",
              )}
            >
              <Info className="size-3.5 shrink-0" strokeWidth={1.75} />
              {text}
            </button>
          </PopoverTrigger>
        </span>
      </PopoverAnchor>
      {/* Hidden, yet read as the description: aria-describedby uses the text of hidden elements it names. */}
      <span id={id} hidden>{children}{settingKey ? ` (${settingKey})` : null}</span>
      <PopoverContent
        side={side}
        align="start"
        data-info-tip-content=""
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={(event) => event.pointerType === "mouse" && clear()}
        onPointerLeave={hoverClose}
        className="w-auto max-w-[min(22rem,calc(100vw-2rem))] space-y-2 px-3 py-2.5 text-sm leading-relaxed text-foreground"
      >
        {children && <div className="selectable">{children}</div>}
        {settingKey && (
          <p className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
            {t("info.settingKey")}
            <code className="selectable font-mono text-xs text-foreground/90">{settingKey}</code>
          </p>
        )}
        {docs}
      </PopoverContent>
    </Popover>
  );
}
