import {useMemo, useRef, useState} from "react";
import {Check, ChevronDown, FilePlus2} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {switchList, type SwitchScene} from "@/lib/story/scene-switch";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";

// The scene name in the Story editor's header is a switcher: click it for a
// searchable list of scenes, the recently opened first, and "New scene", so
// every scene is one click away without the scene list (lib/story/scene-switch.ts).

export interface SceneSwitch {
  scenes: SwitchScene[];
  recent: string[];
  onOpen(path: string): void;
  onNewScene(): void;
}

export function SceneSwitcher({title, tip, current, switcher}: {title: string; tip: string; current: string; switcher: SceneSwitch}) {
  const t = useT(story);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const items = useMemo(() => switchList(switcher.scenes, switcher.recent, query), [switcher.scenes, switcher.recent, query]);
  // Rows: the scenes, then "New scene".
  const count = items.length + 1;
  const choose = (at: number) => {
    setOpen(false);
    if (at >= items.length) switcher.onNewScene();
    else if (items[at]!.path.toLowerCase() !== current.toLowerCase()) switcher.onOpen(items[at]!.path);
  };
  const move = (delta: number) => {
    const next = (active + delta + count) % count;
    setActive(next);
    list.current?.querySelector(`[data-switch-row="${next}"]`)?.scrollIntoView({block: "nearest"});
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
        setActive(0);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title={tip}
          aria-label={t("switch.label", {scene: title})}
          className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-semibold tracking-[-0.01em] text-foreground transition-colors hover:bg-white/[0.06]"
        >
          <span className="truncate">{title}</span>
          <ChevronDown className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="glass-strong w-72 border-white/10 p-1" onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).querySelector("input")?.focus();
      }}>
        <input
          value={query}
          placeholder={t("nav.filter")}
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (isImeKey(event)) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              move(event.key === "ArrowDown" ? 1 : -1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(active);
            }
          }}
          className="mb-1 h-8 w-full rounded-md bg-white/[0.06] px-2 text-sm text-foreground outline-none placeholder:text-faint-foreground focus:ring-1 focus:ring-blue/50"
        />
        <div ref={list} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain">
          {items.length === 0 && <p className="px-2 py-2 text-sm text-muted-foreground">{t("nav.noMatch", {query})}</p>}
          {items.map((scene, at) => {
            const here = scene.path.toLowerCase() === current.toLowerCase();
            return (
              <button
                key={scene.path}
                type="button"
                role="option"
                aria-selected={at === active}
                data-switch-row={at}
                onMouseEnter={() => setActive(at)}
                onClick={() => choose(at)}
                className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground", at === active && "bg-white/[0.08]")}
              >
                <span className="min-w-0 flex-1 truncate">{scene.title}</span>
                {scene.reach && <span className="shrink-0 text-xs text-warning">{t(scene.reach === "notInGame" ? "reach.notInGame" : "reach.noWayIn")}</span>}
                {here && <Check className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />}
              </button>
            );
          })}
          <button
            type="button"
            role="option"
            aria-selected={active === items.length}
            data-switch-row={items.length}
            onMouseEnter={() => setActive(items.length)}
            onClick={() => choose(items.length)}
            className={cn("mt-1 flex h-8 w-full items-center gap-2 rounded-md border-t border-white/[0.06] px-2 text-left text-sm text-muted-foreground", active === items.length && "bg-white/[0.08] text-foreground")}
          >
            <FilePlus2 className="size-3.5 shrink-0" strokeWidth={1.75} />{t("nav.newScene")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
