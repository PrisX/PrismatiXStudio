import * as React from "react";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {t as translateNow} from "@/lib/i18n";
import {ChevronRight, Plus, Search, X, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {shortcutKeys} from "@/lib/commands";
import {Button} from "@/components/ui/button";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {InfoTip, useFieldA11y} from "./info-tip";

// Building blocks shared by every workspace. A workspace is a row or column
// of Panels (opaque #0a0a0a surfaces with a crisp 1px edge) separated by an
// 8px gutter on the black ground. Glass is reserved for floating layers.

export function Panel({className, children, ...props}: React.ComponentProps<"section">) {
  return (
    <section className={cn("surface flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg", className)} {...props}>
      {children}
    </section>
  );
}

/**
 * The square icon tile that opens a card header: 24px, 6px corners, a subtle
 * fill. `tint` (a CSS colour) tints it for a family hue or a character colour.
 */
export function IconTile({icon: Icon, tint, className, size = "md", children}: {
  icon?: LucideIcon;
  tint?: string;
  className?: string;
  size?: "sm" | "md" | "lg";
  children?: React.ReactNode;
}) {
  const box = size === "sm" ? "size-5 rounded-[5px]" : size === "lg" ? "size-8 rounded-md" : "size-6 rounded-md";
  return (
    <span
      className={cn("icon-tile", box, className)}
      style={tint ? {color: tint, background: `color-mix(in oklab, ${tint} 12%, transparent)`, borderColor: `color-mix(in oklab, ${tint} 26%, transparent)`} : undefined}
    >
      {Icon ? <Icon className={size === "lg" ? "size-4" : size === "sm" ? "size-3" : "size-3.5"} strokeWidth={1.75} /> : children}
    </span>
  );
}

/**
 * A card: a header row (icon tile, title, meta and actions on the right), a
 * 1px divider, then the body; an optional footer bar. Interactive cards lift
 * their border on hover; a selected card takes the blue ring.
 */
export function Card({className, selected, interactive, children, ...props}: React.ComponentProps<"div"> & {
  selected?: boolean;
  interactive?: boolean;
}) {
  return (
    <div
      className={cn(
        "card flex min-w-0 flex-col overflow-hidden rounded-lg transition-[border-color,box-shadow,background-color] duration-150",
        interactive && "hover:border-edge-hover",
        selected && "border-blue! shadow-[0_0_0_1px_var(--blue)]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({icon, tint, tile, title, subtitle, meta, children, className, titleClassName, titleStyle}: {
  icon?: LucideIcon;
  tint?: string;
  /** A custom tile (face, swatch) instead of an icon. */
  tile?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Right-aligned meta (ids, counts, badges). */
  meta?: React.ReactNode;
  /** Right-aligned actions, after the meta. */
  children?: React.ReactNode;
  className?: string;
  titleClassName?: string;
  titleStyle?: React.CSSProperties;
}) {
  return (
    <div className={cn("flex min-h-10 shrink-0 items-center gap-2.5 border-b border-edge px-3 py-2", className)}>
      {tile ?? (icon && (() => {
        const Icon = icon;
        return <Icon className="size-4 shrink-0 text-muted-foreground" style={tint ? {color: tint} : undefined} strokeWidth={1.75} />;
      })())}
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-sm leading-5 font-semibold tracking-[-0.01em] text-foreground", titleClassName)} style={titleStyle}>{title}</div>
        {subtitle !== undefined && <div className="truncate text-xs text-faint-foreground">{subtitle}</div>}
      </div>
      {meta !== undefined && <div className="flex shrink-0 items-center gap-1.5">{meta}</div>}
      {children && <div className="-mr-1 flex shrink-0 items-center gap-0.5">{children}</div>}
    </div>
  );
}

/** A card's footer bar: darker strip, divider above, meta left and actions right. */
export function CardFooter({className, children}: {className?: string; children: React.ReactNode}) {
  return (
    <div className={cn("flex min-h-9 shrink-0 items-center gap-2 border-t border-edge bg-surface px-3 py-1.5 text-xs text-faint-foreground", className)}>
      {children}
    </div>
  );
}

export function PanelHeader({title, icon: Icon, children, className, subtitle, ref}: {
  /** The header element (a toolbar measuring whether it fits: components/studio/toolbar-overflow.tsx). */
  ref?: React.Ref<HTMLElement>;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header ref={ref} className={cn("hairline-b flex h-11 shrink-0 items-center gap-2 px-3", className)}>
      {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
      {title !== undefined && (
        // Narrow: the title and subtitle give way (truncated), never the actions.
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="min-w-[2rem] truncate text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
          {subtitle !== undefined && <span className="min-w-0 truncate text-sm text-muted-foreground">{subtitle}</span>}
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">{children}</div>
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
          className="inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-[4px] border border-edge-strong bg-surface-3 px-1 font-mono text-meta leading-none text-muted-foreground"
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
            "hover:bg-white/[0.06] hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
            active && "bg-surface-3 text-foreground ring-1 ring-edge-strong ring-inset",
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
 * list: the white primary button, 32px tall, icon + label. `tooltip` (with an
 * optional shortcut) names the action in full when the label is short.
 */
export const NewButton = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> & {
  icon?: LucideIcon;
  tooltip?: string;
  shortcut?: string;
}>(function NewButton({icon: Icon = Plus, tooltip, shortcut, className, children, ...props}, ref) {
  const button = (
    <Button ref={ref} size="xs" className={cn("h-8 gap-1.5 px-3 text-sm has-[>svg]:px-2.5", className)} aria-label={tooltip} {...props}>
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
      {Icon && <Icon className="size-5 text-faint-foreground" strokeWidth={1.5} />}
      {/* One line and the action; the longer explanation is one step away (.claude/ux-rules.md). */}
      <div className="flex max-w-sm items-center justify-center gap-1">
        <p className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</p>
        {description && <InfoTip label={typeof title === "string" ? title : undefined} side="bottom">{description}</InfoTip>}
      </div>
      {children && <div className="mt-1 flex max-w-full flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

export function Section({title, children, defaultOpen = true, open: controlled, onOpenChange, actions, className}: {
  title: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled: whether it is open (with onOpenChange). */
  open?: boolean;
  onOpenChange?(open: boolean): void;
  actions?: React.ReactNode;
  className?: string;
}) {
  const [own, setOwn] = React.useState(defaultOpen);
  const open = controlled ?? own;
  return (
    <div className={cn("hairline-b", className)}>
      <div className="flex h-9 items-center gap-1 pr-2 pl-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOwn(!open);
            onOpenChange?.(!open);
          }}
          className="flex flex-1 items-center gap-1.5 rounded px-1 py-1 text-left text-sm font-semibold text-foreground"
        >
          <ChevronRight className={cn("size-3.5 text-faint-foreground transition-transform duration-150", open && "rotate-90")} strokeWidth={1.75} />
          {title}
        </button>
        {actions}
      </div>
      {open && <div className="space-y-2.5 px-3 pt-0.5 pb-3.5">{children}</div>}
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
    <label className={cn("field flex h-7 items-center gap-1.5 rounded-md px-2", className)}>
      <Search className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint-foreground"
      />
      {value && (
        <button type="button" aria-label={translateNow(commonMessages, "a11y.clear")} onClick={() => onChange("")} className="text-faint-foreground hover:text-foreground">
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
  const a11y = useFieldA11y();
  return (
    // Squeezed into a narrow column (a small window, a large interface size), the options wrap onto a second row instead of spilling out.
    <div role="radiogroup" {...a11y} className={cn("inline-flex max-w-full flex-wrap rounded-md border border-edge-strong bg-surface p-0.5", className)}>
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
              "inline-flex flex-1 items-center justify-center gap-1 rounded-[4px] px-2 whitespace-nowrap text-muted-foreground transition-colors duration-150",
              size === "xs" ? "h-6 text-sm" : "h-6 text-sm",
              selected ? "bg-[#262626] font-medium text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.5)]" : "hover:text-foreground",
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
  tone?: "neutral" | "blue" | "success" | "warning" | "danger";
  className?: string;
}) {
  const tones = {
    neutral: "border-edge-strong bg-surface-3 text-muted-foreground",
    blue: "border-blue/25 bg-blue/12 text-blue",
    success: "border-success/25 bg-success/10 text-success",
    warning: "border-warning/25 bg-warning/10 text-warning",
    danger: "border-danger/25 bg-danger/10 text-danger",
  };
  return <span className={cn("inline-flex h-[1.125rem] shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs font-medium whitespace-nowrap tabular-nums", tones[tone], className)}>{children}</span>;
}

/** A thin vertical separator for toolbars. */
export function ToolbarDivider() {
  return <span className="mx-1 h-4 w-px bg-edge-strong" aria-hidden />;
}
