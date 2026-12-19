import * as React from "react";
import {Hash, ImagePlus, List, Lock, MapPin, MapPinned, Plus, X} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {fileUrl, fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {errorText, showError} from "@/components/studio/error-toast";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {
  choiceAfter, choiceHeadOf, choiceOptions, defaultSpotRect, labelOfTarget, mapOpenBefore, mapSize, newMap, newMapLocation, parseMap,
  picturePath, serializeMap, spotFor, withSpot, withoutSpot, type MapDocument, type MapOption, type MapSpot,
} from "@/lib/story/map-choice";
import type {CommandBlock, StoryBlock} from "@/lib/story/model";
import {readParam} from "@/lib/story/edit";
import {doc, setParam} from "./controller";

// Map select (prisx/map-select) in the Story editor: the [map.open] row shows
// its map with the places, its Inspector places them by dragging, and each
// option of the choice it draws says whether it is a place on the map or is
// listed beside it. Everything is the map file (PrismatiXMap JSON); the
// Story only names it.

/** The map file a [map.open] names, read through the project (and written back, autosaved). */
export function useMapFile(rel: string | undefined): {map: MapDocument | null; missing: boolean; write(next: MapDocument): void} {
  const root = useProject((state) => state.root) ?? "";
  const path = rel ? `${root}/${rel.replace(/^\/+/u, "")}` : null;
  const text = useProject((state) => (path ? state.documents[path]?.text : undefined));
  const exists = useProject((state) => (path ? state.files.some((file) => file.path === path) : false));
  React.useEffect(() => {
    if (path && exists) void useProject.getState().loadText(path).catch(() => undefined);
  }, [path, exists]);
  const map = React.useMemo(() => parseMap(text), [text]);
  const write = React.useCallback((next: MapDocument) => {
    if (path) useProject.getState().setText(path, serializeMap(next));
  }, [path]);
  return {map, missing: !!path && (!exists || (text !== undefined && map === null)), write};
}

/** The map picture with its places drawn over it, at the picture's own proportions. */
export function MapPicture({rel, map, className, children, labels = true, captions, onPointerDownSpot, highlight}: {
  rel: string;
  map: MapDocument;
  /** What each place is called, by its label: the words of the option that goes there. */
  captions?: ReadonlyMap<string, string>;
  className?: string;
  children?: React.ReactNode;
  labels?: boolean;
  onPointerDownSpot?(spot: MapSpot, event: React.PointerEvent, part: "move" | "resize"): void;
  highlight?: string | null;
}) {
  const root = useProject((state) => state.root) ?? "";
  const {width, height} = mapSize(map);
  return (
    <div className={cn("relative w-full overflow-hidden rounded-md bg-black", className)} style={{aspectRatio: `${width} / ${height}`}}>
      <img src={fileUrl(`${root}/${picturePath(rel, map)}`)} alt="" draggable={false} className="absolute inset-0 size-full object-fill select-none" />
      {map.spots.map((spot) => {
        const label = labelOfTarget(spot.target);
        const active = highlight === label;
        return (
          <div key={spot.target} data-spot={label}
            className={cn("absolute rounded-[3px] border-2 bg-black/25", active ? "border-blue shadow-[0_0_0_1px_var(--blue)]" : "border-white/85",
              onPointerDownSpot && "cursor-move")}
            style={{left: `${(spot.x / width) * 100}%`, top: `${(spot.y / height) * 100}%`, width: `${(spot.width / width) * 100}%`, height: `${(spot.height / height) * 100}%`}}
            onPointerDown={onPointerDownSpot ? (event) => onPointerDownSpot(spot, event, "move") : undefined}>
            {labels && (
              <span className="absolute top-0.5 left-0.5 max-w-[calc(100%-4px)] truncate rounded-[2px] bg-black/70 px-1 text-xs leading-5 text-white">
                {typeof spot.name === "string" ? spot.name : captions?.get(label) || label}
              </span>
            )}
            {onPointerDownSpot && (
              <span className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-[2px] border border-black/60 bg-white"
                onPointerDown={(event) => {
                  event.stopPropagation();
                  onPointerDownSpot(spot, event, "resize");
                }} />
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}

/** The options a [map.open] row draws: those of the next choice. */
function useArmedOptions(index: number): MapOption[] {
  const blocks = doc?.model.blocks ?? [];
  const head = choiceAfter(blocks, index);
  return head < 0 ? [] : choiceOptions(blocks, head);
}

/** The Inspector's part for [map.open]: the map with its places, Place hotspots, and a new map from a picture. */
export function MapOpenFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const rel = readParam(block, "map");
  const {map, missing} = useMapFile(rel);
  const options = useArmedOptions(index);
  const [editing, setEditing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  return (
    <div className="space-y-2" data-testid="map-open-fields">
      {rel && map ? (
        <>
          <button type="button" onClick={() => setEditing(true)} className="block w-full rounded-md ring-offset-2 ring-offset-surface hover:ring-1 hover:ring-edge-hover" title={t("map.edit")}>
            <MapPicture rel={rel} map={map} labels={false} />
          </button>
          <Button size="sm" variant="secondary" className="w-full" onClick={() => setEditing(true)}><MapPinned />{t("map.edit")}</Button>
          {options.length === 0 && <p className="text-sm leading-snug text-muted-foreground">{t("map.noChoice")}</p>}
        </>
      ) : (
        <>
          {rel && missing && <p className="text-sm text-warning">{t("map.unreadable", {path: rel})}</p>}
          <Button size="sm" variant="secondary" className="w-full" onClick={() => setCreating(true)}><ImagePlus />{t("map.new")}</Button>
        </>
      )}
      {editing && rel && map && <MapEditorDialog rel={rel} options={options} onClose={() => setEditing(false)} />}
      {creating && <NewMapDialog onClose={() => setCreating(false)} onCreated={(file) => setParam(index, "map", file)} />}
    </div>
  );
}

const pictureFile = /\.(?:png|jpe?g|webp)$/iu;

/** Pick one of the project's pictures: it is copied into a new map folder with an empty map beside it. */
function NewMapDialog({onClose, onCreated}: {onClose(): void; onCreated(rel: string): void}) {
  const t = useT(story);
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const pictures = React.useMemo(() => files.filter((file) => file.kind === "file" && pictureFile.test(file.path) && file.path.startsWith(`${root}/`))
    .map((file) => file.path.slice(root.length + 1))
    // Pictures a map can be: not the screens' skins, a character's sprites or another map's own picture.
    .filter((rel) => !/^(?:node_modules|\.prismatix|Extensions|out|dist|build|Content\/UI|Content\/Library|Content\/Maps|Characters|Assets\/Characters)\//u.test(rel) && !rel.includes("/.")), [files, root]);
  const [busy, setBusy] = React.useState(false);
  const create = async (picture: string) => {
    setBusy(true);
    try {
      const size = await new Promise<{width: number; height: number}>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve({width: image.naturalWidth, height: image.naturalHeight});
        image.onerror = () => reject(new Error(picture));
        image.src = fileUrl(`${root}/${picture}`);
      });
      const present = new Set(useProject.getState().files.map((file) => file.path));
      const {folder, file} = newMapLocation(picture.split("/").pop() ?? picture, (rel) => present.has(`${root}/${rel}`));
      const name = picture.split("/").pop()!;
      await fs.mkdir(`${root}/${folder}`);
      await fs.copy(`${root}/${picture}`, `${root}/${folder}/${name}`);
      await fs.write(`${root}/${file}`, serializeMap(newMap(name, size.width, size.height)));
      await useProject.getState().refreshFiles();
      onCreated(file);
      toast.success(t("map.created", {path: file}));
      onClose();
    } catch (error) {
      showError(errorText(error), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="glass-strong max-h-[80vh] max-w-2xl grid-rows-[auto_minmax(0,1fr)] border-white/10 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-base">{t("map.pickPicture")}</DialogTitle>
          <DialogDescription className="text-sm">{t("map.pickHint")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 overflow-y-auto px-6 pb-1">
          {pictures.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{t("map.noPictures")}</p> : (
            <div className="grid grid-cols-3 gap-2">
              {pictures.map((picture) => (
                <button key={picture} type="button" disabled={busy} onClick={() => void create(picture)}
                  className="card overflow-hidden rounded-md text-left transition-colors hover:border-edge-hover disabled:opacity-60">
                  <img src={fileUrl(`${root}/${picture}`)} alt="" draggable={false} className="aspect-video w-full bg-black object-cover" />
                  <span className="block truncate px-2 py-1 font-mono text-xs text-muted-foreground" title={picture}>{picture.split("/").pop()}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Drag = {label: string; part: "move" | "resize"; startX: number; startY: number; spot: MapSpot; scale: number};

/** The map at a working size: drag options onto it, move and resize places, take them off. */
export function MapEditorDialog({rel, options, onClose}: {rel: string; options: MapOption[]; onClose(): void}) {
  const t = useT(story);
  const {map, write} = useMapFile(rel);
  const canvas = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [draft, setDraft] = React.useState<MapDocument | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const shown = draft ?? map;
  if (!shown) return null;
  const {width} = mapSize(shown);
  const scale = () => width / Math.max(1, canvas.current?.getBoundingClientRect().width ?? width);
  const pointAt = (clientX: number, clientY: number) => {
    const box = canvas.current!.getBoundingClientRect();
    return {x: (clientX - box.left) * scale(), y: (clientY - box.top) * scale()};
  };
  const labels = new Set(options.map((option) => option.label).filter(Boolean));
  const captions = new Map(options.filter((option) => option.label && option.text).map((option) => [option.label, option.text] as const));
  const unused = shown.spots.filter((spot) => !labels.has(labelOfTarget(spot.target)));
  const place = (label: string, cx?: number, cy?: number) => {
    const size = mapSize(shown);
    write(withSpot(shown, label, defaultSpotRect(shown, cx ?? size.width / 2, cy ?? size.height / 2)));
    setSelected(label);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="glass-strong max-h-[92vh] max-w-[min(72rem,94vw)] border-white/10 sm:max-w-[min(72rem,94vw)]" data-testid="map-editor">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><MapPinned className="size-4 text-muted-foreground" strokeWidth={1.75} />{t("map.places")}</DialogTitle>
          <DialogDescription className="flex items-center gap-2 text-sm">
            <span title={rel}>{(rel.split("/").pop() ?? rel).replace(/\.map\.json$/iu, "")}</span>
            <span className="text-faint-foreground">·</span>
            <span>{t("map.dragHint")}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_16rem] gap-4">
          <div ref={canvas} className="self-start"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("application/x-prismatix-map-option")) event.preventDefault();
            }}
            onDrop={(event) => {
              const label = event.dataTransfer.getData("application/x-prismatix-map-option");
              if (!label) return;
              event.preventDefault();
              const point = pointAt(event.clientX, event.clientY);
              place(label, point.x, point.y);
            }}
            onPointerMove={(event) => {
              if (!drag) return;
              const dx = (event.clientX - drag.startX) * drag.scale;
              const dy = (event.clientY - drag.startY) * drag.scale;
              const rect = drag.part === "move"
                ? {x: drag.spot.x + dx, y: drag.spot.y + dy, width: drag.spot.width, height: drag.spot.height}
                : {x: drag.spot.x, y: drag.spot.y, width: drag.spot.width + dx, height: drag.spot.height + dy};
              setDraft(withSpot(map ?? shown, drag.label, rect));
            }}
            onPointerUp={() => {
              if (!drag) return;
              if (draft) write(draft);
              setDraft(null);
              setDrag(null);
            }}>
            <MapPicture rel={rel} map={shown} highlight={selected} captions={captions}
              onPointerDownSpot={(spot, event, part) => {
                event.preventDefault();
                (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
                const label = labelOfTarget(spot.target);
                setSelected(label);
                setDrag({label, part, startX: event.clientX, startY: event.clientY, spot, scale: scale()});
              }} />
          </div>
          <div className="min-h-0 space-y-3 overflow-y-auto">
            {options.length === 0 && <p className="text-sm leading-snug text-muted-foreground">{t("map.noChoice")}</p>}
            <ul className="space-y-1">
              {options.map((option) => {
                const spot = spotFor(shown, option.label);
                return (
                  <li key={option.index} draggable={!!option.label}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("application/x-prismatix-map-option", option.label);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => setSelected(option.label)}
                    className={cn("flex items-center gap-2 rounded-md border px-2 py-1.5", selected === option.label ? "border-blue bg-blue-soft" : "border-edge bg-surface",
                      option.label && "cursor-grab")}>
                    {spot ? <MapPin className="size-3.5 shrink-0 text-foreground" strokeWidth={1.75} /> : <List className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 truncate text-sm text-foreground">
                        {option.text}
                        {option.disabled && <span title={t("map.locked", {reason: option.reason ?? ""})}><Lock className="size-3 text-faint-foreground" strokeWidth={1.75} /></span>}
                      </span>
                      <span className="flex items-center gap-1 truncate text-xs text-faint-foreground" title={option.conditional ? t("map.conditional") : undefined}>
                        {option.label && <><Hash className="size-3 shrink-0" strokeWidth={1.75} /><span className="truncate font-mono">{option.label}</span><span>·</span></>}
                        <span className="shrink-0">{spot ? t("map.onMap") : t("map.beside")}</span>
                      </span>
                    </span>
                    {option.label && (spot ? (
                      <button type="button" title={t("map.remove")} aria-label={t("map.remove")} onClick={(event) => {
                        event.stopPropagation();
                        write(withoutSpot(shown, option.label));
                      }} className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.06] hover:text-foreground">
                        <X className="size-3.5" />
                      </button>
                    ) : (
                      <button type="button" title={t("map.place")} aria-label={t("map.place")} onClick={(event) => {
                        event.stopPropagation();
                        place(option.label);
                      }} className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.06] hover:text-foreground">
                        <Plus className="size-3.5" />
                      </button>
                    ))}
                  </li>
                );
              })}
            </ul>
            {unused.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">{t("map.unused")}</p>
                {unused.map((spot) => (
                  <div key={spot.target} className="flex items-center gap-2 rounded-md border border-dashed border-edge-strong px-2 py-1">
                    <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-sm text-muted-foreground">
                      {typeof spot.name === "string" && <span className="truncate">{spot.name}</span>}
                      <Hash className="size-3 shrink-0" strokeWidth={1.75} /><span className="truncate font-mono text-xs">{labelOfTarget(spot.target) || spot.target}</span>
                    </span>
                    <button type="button" title={t("map.remove")} aria-label={t("map.remove")} onClick={() => write(withoutSpot(shown, labelOfTarget(spot.target)))}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.06] hover:text-foreground"><X className="size-3.5" /></button>
                  </div>
                ))}
              </div>
            )}
            <Button size="sm" className="w-full" onClick={onClose}>{t("map.done")}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Whether an option row is drawn on a map (its choice follows a [map.open]): placed there, or listed beside it. */
export function useMapPlace(blocks: readonly StoryBlock[], index: number): "on" | "beside" | null {
  const head = React.useMemo(() => choiceHeadOf(blocks, index), [blocks, index]);
  const armed = React.useMemo(() => (head < 0 ? null : mapOpenBefore(blocks, head)), [blocks, head]);
  const {map} = useMapFile(armed?.map);
  if (!armed) return null;
  const block = blocks[index];
  const label = block?.kind === "option" && block.option ? labelOfTarget(block.option.target) : "";
  return spotFor(map, label) ? "on" : "beside";
}

/** The option row's mark: a pin for a place on the map, a list for one beside it. */
export function MapPlaceMark({place}: {place: "on" | "beside"}) {
  const t = useT(story);
  return place === "on"
    ? <span title={t("map.pinOn")} className="flex size-5 items-center justify-center"><MapPin className="size-3.5 text-cat-flow" strokeWidth={2} /></span>
    : <span title={t("map.pinBeside")} className="flex size-5 items-center justify-center"><List className="size-3.5 text-faint-foreground" strokeWidth={1.75} /></span>;
}

/** The [map.open] row's result: the map's picture with its places, small. */
export function MapOpenSummary({block}: {block: CommandBlock}) {
  const rel = readParam(block, "map");
  const {map} = useMapFile(rel);
  if (!rel || !map) return null;
  return <MapPicture rel={rel} map={map} labels={false} className="h-10 w-auto shrink-0 rounded-[4px]" />;
}

