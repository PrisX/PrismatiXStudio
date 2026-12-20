// Places (engine UI slots) on the screens' home: each place a screen offers
// (the HUD's quick menu and top right corner, the title menu, the settings'
// spare column, and any place a screen marks itself) as a card with its
// name, the screen it is on (the place outlined), what is in it (the
// project's own controls and what extensions put there) and an Add menu for
// a button, text, meter or picture. No ids, paths or code.

import {useEffect, useMemo, useState} from "react";
import {Gauge, Image as ImageIcon, LayoutTemplate, Loader2, MousePointerClick, Plus, Puzzle, SquareDashed, Type, X} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {Button} from "@/components/ui/button";
import {Switch} from "@/components/ui/switch";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {InfoTip} from "@/components/studio/info-tip";
import {IconButton, IconTile} from "@/components/studio/primitives";
import {showError} from "@/components/studio/error-toast";
import {useLocale, useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useProject} from "@/lib/project/store";
import {useExtensionNames, useExtensions} from "@/lib/extensions/discover";
import {useScreenEditor} from "@/lib/screens/editor";
import type {ScreenEntry, ScreenStatus} from "@/lib/screens/files";
import type {StudioDocument} from "@/lib/screens/model";
import {addToPlace, removeFromPlace, type PlaceControl} from "@/lib/screens/project";
import {containerName, extensionSlots, placeDescription, placeLabel, placeNames, placesOf, projectSlots, slotSwitchedOff, stockUiSlots, withSlotSwitched, type SlotLocale, type SlotPlace} from "@/lib/screens/ui-slots";
import {ScreenThumbnail} from "./Thumbnail";
import {screensApi, useCompiledScreens} from "@/lib/screens/client";
import {importCanonical} from "@/lib/screens/import";
import {withPlaceLayout} from "./place-layout";
import {usePieceVariables} from "./variable-data";

const controls: {kind: PlaceControl; icon: typeof Type}[] = [
  {kind: "button", icon: MousePointerClick},
  {kind: "text", icon: Type},
  {kind: "meter", icon: Gauge},
  {kind: "picture", icon: ImageIcon},
];

import {slotLocale} from "@/lib/screens/ui-slots";
export {slotLocale};

interface PlaceCardData {
  place: SlotPlace;
  host: ScreenEntry | undefined;
  doc: StudioDocument | null;
  /** The host as the game shows it: its places with the project's controls in them. */
  shown: StudioDocument | null;
  own: ScreenEntry[];
  /** What extensions put here: each by its name, with its manifest id (what the switch writes) and whether the project switched it off. */
  extensions: {name: string; id: string; off: boolean}[];
}

export function PlacesSection({entries, status, layouts, onOpen}: {
  entries: ScreenEntry[];
  status(entry: ScreenEntry): ScreenStatus;
  layouts: Record<string, StudioDocument | null>;
  onOpen(key: string): void;
}) {
  const t = useT(screens);
  const locale = slotLocale(useLocale((state) => state.locale));
  const manifest = useProject((state) => state.manifest);
  const extensions = useExtensions();
  const extensionNames = useExtensionNames(extensions);
  const cards = useMemo((): PlaceCardData[] => {
    const routes = [...new Set([...stockUiSlots.map((item) => item.route),
      ...entries.filter((entry) => entry.route && !entry.pack && entry.hasStudio && layouts[entry.studioPath]).map((entry) => entry.route!)])];
    const own = projectSlots(manifest);
    const out: PlaceCardData[] = [];
    for (const route of routes) {
      const host = entries.find((entry) => entry.route === route && !entry.pack);
      const studio = host && status(host) === "studio" ? layouts[host.studioPath] ?? null : null;
      for (const place of placesOf(route, studio)) {
        out.push({
          place, host, doc: studio, shown: (withPlaceLayout(studio, route, entries, layouts) ?? null),
          own: own.filter((item) => item.slot === place.slot).map((item) => entries.find((entry) => entry.slot === item.slot && entry.source === item.screen)).filter((entry): entry is ScreenEntry => !!entry),
          extensions: extensions.filter((item) => item.registered && item.manifest).flatMap((item) => extensionSlots(item.manifest).filter((slot) => slot.slot === place.slot).slice(0, 1).map(() => {
            const id = item.manifest!.id;
            return {name: extensionNames.get(item.path) ?? id, id, off: slotSwitchedOff(manifest, place.slot, id)};
          })),
        });
      }
    }
    return out;
  }, [entries, layouts, manifest, extensions, extensionNames, status]);
  if (cards.length === 0) return null;
  return (
    <section className="space-y-3" data-testid="places">
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("home.places")}</h2>
        <InfoTip label={t("home.places")}>{t("home.places.hint")}</InfoTip>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">
        {cards.map((card) => <PlaceCard key={card.place.slot} card={card} locale={locale} entries={entries} layouts={layouts} status={status} onOpen={onOpen} />)}
      </div>
    </section>
  );
}

/** The stock Player's own screens, read once per route (the card of a place on a screen the project has not made its own). */
const builtinScreens = new Map<string, Promise<StudioDocument | null>>();

/**
 * The host screen as the game shows it, for a place's card: the Studio layout
 * with the project's controls in its places; else the hand-written screen as
 * it compiles; else the Player's own screen.
 */
function useHostPicture(card: PlaceCardData, entries: ScreenEntry[], layouts: Record<string, StudioDocument | null>, status: (entry: ScreenEntry) => ScreenStatus): StudioDocument | null {
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const host = card.host;
  const code = !card.shown && host && host.exists && status(host) !== "studio" && status(host) !== "missing" ? host.path : null;
  const compiled = useCompiledScreens((state) => (code ? state.entries[code] : undefined));
  const compile = useCompiledScreens((state) => state.compile);
  useEffect(() => {
    if (code && root) void compile(root, code, revision);
  }, [code, root, revision, compile]);
  const [builtin, setBuiltin] = useState<StudioDocument | null>(null);
  const stock = !card.shown && !code && (!host || !host.exists) ? card.place.route : null;
  useEffect(() => {
    if (!stock || !root) return;
    let live = true;
    const key = `${root}|${stock}`;
    if (!builtinScreens.has(key)) builtinScreens.set(key, screensApi.builtin(root, stock).then((document) => (document ? importCanonical(document as never).document : null)));
    void builtinScreens.get(key)!.then((document) => live && setBuiltin(document));
    return () => {
      live = false;
    };
  }, [stock, root]);
  return useMemo(() => {
    if (card.shown) return card.shown;
    const document = code ? compiled?.result?.document : null;
    const base = document ? importCanonical(document).document : stock ? builtin : null;
    return base ? withPlaceLayout(base, card.place.route, entries, layouts) ?? base : null;
  }, [card.shown, card.place.route, code, compiled, stock, builtin, entries, layouts]);
}

function PlaceCard({card, locale, entries, layouts, status, onOpen}: {card: PlaceCardData; locale: SlotLocale; entries: ScreenEntry[]; layouts: Record<string, StudioDocument | null>;
  status(entry: ScreenEntry): ScreenStatus; onOpen(key: string): void}) {
  const t = useT(screens);
  const shown = useHostPicture(card, entries, layouts, status);
  const manifest = useProject((state) => state.manifest);
  const variables = usePieceVariables();
  const [busy, setBusy] = useState(false);
  const label = placeLabel(card.place.slot, locale, placeNames(manifest));
  const description = placeDescription(card.place.slot, locale);
  const hostName = t(`stock.${card.place.route}` as "stock.title") === `stock.${card.place.route}` ? card.host?.label ?? card.place.route : t(`stock.${card.place.route}` as "stock.title");
  const add = async (kind: PlaceControl) => {
    setBusy(true);
    try {
      const added = await addToPlace(card.place.slot, kind, useLocale.getState().locale, variables);
      useScreenEditor.getState().selectOnOpen(added.tsxPath, [added.nodeId]);
      const state = useProject.getState();
      const index = (state.manifest?.uiSlots ?? []).findIndex((item) => item.slot === card.place.slot && "screen" in item && `${state.root}/${item.screen}` === added.tsxPath);
      toast.success(t("place.added", {place: label}));
      onOpen(`slot:${card.place.slot}:${Math.max(0, index)}`);
    } catch (error) {
      showError(t("place.add"), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flex flex-col overflow-hidden rounded-lg" data-testid={`place-${card.place.slot}`}>
      <div className="flex h-12 w-full items-center gap-2.5 border-b border-edge px-3">
        <IconTile icon={SquareDashed} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{label}</span>
            {description && <InfoTip label={label} className="my-0">{description}</InfoTip>}
          </span>
          <span className="flex items-center gap-1 truncate text-xs leading-[0.875rem] text-faint-foreground">
            <LayoutTemplate className="size-3 shrink-0" strokeWidth={1.75} />{card.host ? hostName : `${hostName} · ${t("place.builtin")}`}
          </span>
        </span>
      </div>
      <div className="w-full overflow-hidden bg-black">
        {shown ? <ScreenThumbnail doc={shown} highlight={containerName(card.place.place)} /> : (
          <div className="checker flex aspect-video w-full items-center justify-center"><SquareDashed className="size-5 text-faint-foreground" strokeWidth={1.5} /></div>
        )}
      </div>
      <div className="space-y-1 border-t border-edge p-2">
        {card.own.map((entry) => {
          const count = layouts[entry.studioPath]?.nodes.length ?? 0;
          return (
            <div key={entry.key} className="flex items-center gap-1">
              <button type="button" onClick={() => onOpen(entry.key)}
                className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors duration-150 hover:bg-white/[0.05]">
                <span className="size-1.5 shrink-0 rounded-full bg-blue" />
                <span className="truncate">{count > 0 ? t("place.count", {count}) : t("place.empty")}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t("place.edit")}</span>
              </button>
              <IconButton icon={X} label={t("place.remove")} onClick={() => void removeFromPlace({slot: card.place.slot, screen: entry.source}).catch((error) => showError(t("place.remove"), error))} />
            </div>
          );
        })}
        {card.extensions.map(({name, id, off}) => (
          <div key={id} className={cn("flex h-8 items-center gap-2 px-2 text-sm", off ? "text-faint-foreground" : "text-muted-foreground")}>
            <Puzzle className="size-3.5 shrink-0" strokeWidth={1.75} />
            <span className={cn("min-w-0 flex-1 truncate", off && "line-through")}>{t("place.fromExtension", {name})}</span>
            <InfoTip label={t("place.fromExtension", {name})} className="my-0">{t("place.fromExtension.hint")}</InfoTip>
            {/* On: the extension's controls show here; off: a uiSlots {slot, extension, off} entry keeps them out of this project's game. */}
            <Switch size="sm" checked={!off} aria-label={t(off ? "place.extensionOn" : "place.extensionOff", {name})} title={t(off ? "place.extensionOn" : "place.extensionOff", {name})}
              onCheckedChange={(on) => void useProject.getState().updateManifest((current) => withSlotSwitched(current, card.place.slot, id, on)).catch((error) => showError(t("place.extensionSwitch"), error))} />
          </div>
        ))}
        {card.own.length === 0 && card.extensions.length === 0 && <div className="flex h-8 items-center px-2 text-sm text-faint-foreground">{t("place.empty")}</div>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="secondary" className="w-full" disabled={busy} data-testid={`place-add-${card.place.slot}`}>
              {busy ? <Loader2 className="animate-spin" /> : <Plus />}{t("place.add")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
            {controls.map(({kind, icon: Icon}) => (
              <DropdownMenuItem key={kind} onSelect={() => void add(kind)}>
                <Icon className="size-4" strokeWidth={1.75} />{t(`place.kind.${kind}`)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
