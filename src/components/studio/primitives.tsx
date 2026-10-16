import * as React from "react";
import {ChevronRight, Plus, Search, X, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {shortcutKeys} from "@/lib/commands";
import {Button} from "@/components/ui/button";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";

// Building blocks shared by every workspace. A workspace is a row or column
// of Panels (frosted layers) separated by an 8px gutter on the black ground.

export function Panel({className, children, ...props}: React.ComponentProps<"section">) {
  return (
    <section className={cn("glass flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg", className)} {...props}>
      {children}
    </section>
  );
}

export function PanelHeader({title, icon: Icon, children, className, subtitle}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("hairline-b flex h-10 shrink-0 items-center gap-2 px-3", className)}>
      {Icon && <Icon className="size-3.5 text-muted-foreground" strokeWidth={1.75} />}
      {title !== undefined && (
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="truncate text-xs font-medium text-foreground">{title}</h2>
          {subtitle !== undefined && <span className="truncate text-2xs text-faint-foreground">{subtitle}</span>}
        </div>
      )}
      <div className="ml-auto flex items-center gap-0.5">{children}</div>
    </header>
  );
}

export function PanelBody({className, children, ...props}: React.ComponentProps<"div">) {
  return (
    <div className={cn("min-h-0 flex-1 overflow-auto", className)} {...props}>
      {children}
    </div>
  );
}

export function ShortcutKeys({shortcut, className}: {shortcut: string; className?: string}) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {shortcutKeys(shortcut).map((key, index) => (
        <kbd
          key={index}
          className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-white/10 bg-white/[0.06] px-1 font-mono text-[10px] leading-none text-muted-foreground"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

export const IconButton = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> & {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  active?: boolean;
  size?: "sm" | "md";
  tone?: "default" | "danger";
  side?: "top" | "bottom" | "left" | "right";
}>(function IconButton({icon: Icon, label, shortcut, active, size = "sm", tone = "default", side = "bottom", className, ...props}, ref) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          aria-label={label}
          aria-pressed={active}
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150",
            "hover:bg-white/[0.07] hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
            active && "bg-white/[0.09] text-foreground",
            tone === "danger" && "hover:bg-danger/15 hover:text-danger",
            size === "sm" ? "size-7" : "size-8",
            className,
          )}
          {...props}
        >
          <Icon className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut && <ShortcutKeys shortcut={shortcut} />}
      </TooltipContent>
    </Tooltip>
  );
});

/**
 * The one treatment for a workspace's "new X" / import action in a header or
 * list: the white primary button, 28px tall, icon + label. `tooltip` (with an
 * optional shortcut) names the action in full when the label is short.
 */
export const NewButton = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> & {
  icon?: LucideIcon;
  tooltip?: string;
  shortcut?: string;
}>(function NewButton({icon: Icon = Plus, tooltip, shortcut, className, children, ...props}, ref) {
  const button = (
    <Button ref={ref} size="xs" className={cn("h-7 gap-1.5 px-2.5 has-[>svg]:px-2.5", className)} aria-label={tooltip} {...props}>
      <Icon className="size-3.5" strokeWidth={1.75} />
      {children}
    </Button>
  );
  if (!tooltip) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-2">
        <span>{tooltip}</span>
        {shortcut && <ShortcutKeys shortcut={shortcut} />}
      </TooltipContent>
    </Tooltip>
  );
});

export function EmptyState({icon: Icon, title, description, children, className}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center", className)}>
      {Icon && (
        <div className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
          <Icon className="size-4.5 text-muted-foreground" strokeWidth={1.5} />
        </div>
      )}
      <div className="max-w-sm space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

export function Section({title, children, defaultOpen = true, actions, className}: {
  title: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  actions?: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <div className={cn("hairline-b", className)}>
      <div className="flex h-8 items-center gap-1 pr-2 pl-1.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex flex-1 items-center gap-1 rounded px-1 py-1 text-left text-2xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground"
        >
          <ChevronRight className={cn("size-3 transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
          {title}
        </button>
        {actions}
      </div>
      {open && <div className="space-y-2.5 px-3 pt-0.5 pb-3">{children}</div>}
    </div>
  );
}

export function SearchInput({value, onChange, placeholder, className, autoFocus, onKeyDown}: {
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}) {
  return (
    <label className={cn("well flex h-7 items-center gap-1.5 rounded-md px-2 focus-within:border-ring/60", className)}>
      <Search className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-faint-foreground"
      />
      {value && (
        <button type="button" aria-label="Clear" onClick={() => onChange("")} className="text-faint-foreground hover:text-foreground">
          <X className="size-3" />
        </button>
      )}
    </label>
  );
}

/** A two-to-five option switch, for short enumerations. */
export function Segmented<T extends string>({value, options, onChange, className, size = "sm"}: {
  value: T | undefined;
  options: {value: T; label: React.ReactNode; icon?: LucideIcon; title?: string}[];
  onChange(value: T): void;
  className?: string;
  size?: "xs" | "sm";
}) {
  return (
    <div role="radiogroup" className={cn("well inline-flex rounded-md p-0.5", className)}>
      {options.map((option) => {
        const selected = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-1 rounded-[5px] px-2 whitespace-nowrap text-muted-foreground transition-colors duration-150",
              size === "xs" ? "h-5 text-2xs" : "h-6 text-xs",
              selected ? "bg-white/[0.12] text-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.08)]" : "hover:text-foreground",
            )}
          >
            {Icon && <Icon className="size-3.5" strokeWidth={1.75} />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** A small pill for counts and states. */
export function Pill({children, tone = "neutral", className}: {
  children: React.ReactNode;
  tone?: "neutral" | "iris" | "success" | "warning" | "danger";
  className?: string;
}) {
  const tones = {
    neutral: "bg-white/[0.07] text-muted-foreground",
    iris: "bg-iris/15 text-iris",
    success: "bg-success/12 text-success",
    warning: "bg-warning/12 text-warning",
    danger: "bg-danger/14 text-danger",
  };
  return <span className={cn("inline-flex h-[18px] items-center gap-1 rounded-full px-1.5 text-2xs font-medium tabular-nums", tones[tone], className)}>{children}</span>;
}

/** A thin vertical separator for toolbars. */
export function ToolbarDivider() {
  return <span className="mx-1 h-4 w-px bg-white/10" aria-hidden />;
}
