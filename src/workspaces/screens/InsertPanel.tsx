import {useMemo, useState} from "react";
import {shownName} from "./layer-label";
import {createPortal} from "react-dom";
import {BellRing, Check, Gauge, Layers, Library, ListOrdered, MessageSquareWarning, Package, Sparkles, SquareDashed, TextCursorInput, Type, UserSquare, Variable, type LucideIcon} from "lucide-react";
import {variables} from "@/lib/i18n/messages/variables";
import {variablePieceIds, type VariablePieceId} from "@/lib/screens/variable-pieces";
import {cn} from "@/lib/utils";
import {pick, useLocale, useT} from "@/lib/i18n";
import {styleInfo} from "@/lib/library/styles";
import {existingHudLayer, hudLayerKinds, hudLayerRoles, screenStyle, type HudLayerKind} from "@/lib/screens/hud-layers";
import {RoleBadge} from "./layer-ui";
import {openLibrary} from "@/components/library/store";
import {screens} from "@/lib/i18n/messages/screens";
import {fileUrl} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {entryVersion} from "@/lib/project/file-versions";
import {useProject} from "@/lib/project/store";
import {nodeSpecs, type NodeCategory, type NodeType, type StudioDocument} from "@/lib/screens/model";
import {patternIds, type PatternId} from "@/lib/screens/library";
import {SearchInput} from "@/components/studio/primitives";
import {nodeIcons} from "./icons";
import {insertDragJustEnded, startInsertDrag, useInsertDrag} from "./drag";
import type {InsertPayload} from "./ScreenCanvas";

const categories: NodeCategory[] = ["layout", "text", "button", "media", "input", "data", "advanced"];
const order: NodeType[] = [
  "Group", "VBox", "HBox", "Grid", "Modal",
  "Text", "RichTextLabel",
  "Button", "TextureButton",
  "Image", "ColorRect", "Motion", "SpriteText",
  "Slider", "Toggle", "Radio", "TextField", "KeyBindingButton", "WheelBindingButton",
  "ItemsGrid", "ItemsList", "ItemsPlaced",
  "Control",
];

/** What follows the pointer while dragging from the panel. */
function DragChip() {
  const drag = useInsertDrag((state) => state.drag);
  if (!drag) return null;
  return createPortal(
    <div className="pointer-events-none fixed top-0 left-0 z-[100] flex items-center gap-1.5 rounded-md border border-glass-border bg-popover px-2 py-1 text-sm text-foreground shadow-lg backdrop-blur" style={{transform: `translate(${drag.x + 12}px, ${drag.y + 14}px)`}}>
      {drag.preview && <img src={drag.preview} alt="" className="checker size-8 rounded-[3px] object-contain" />}
      <span className="max-w-40 truncate">{drag.label}</span>
    </div>,
    document.body,
  );
}

const pieceIcons: Record<VariablePieceId, LucideIcon> = {meter: Gauge, varText: Type, inventory: Package, statusPanel: UserSquare};
const pieceKeys = {
  meter: {name: "screen.meter", hint: "screen.meter.hint"},
  varText: {name: "screen.varText", hint: "screen.varText.hint"},
  inventory: {name: "screen.inventory", hint: "screen.inventory.hint"},
  statusPanel: {name: "screen.status", hint: "screen.status.hint"},
} as const;

const hudLayerIcons: Record<HudLayerKind, LucideIcon> = {confirm: MessageSquareWarning, input: TextCursorInput, choices: ListOrdered, notice: BellRing};

/**
 * Ready-made HUD layers, wired as the Player drives them and placed in
 * their band; one the screen already has selects it instead.
 */
function HudLayers({doc, editable, matches, onInsert, onSelect}: {
  doc: StudioDocument;
  editable: boolean;
  matches(kind: HudLayerKind): boolean;
  onInsert(payload: InsertPayload): void;
  onSelect(id: string): void;
}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const style = useMemo(() => screenStyle(doc), [doc]);
  const shown = hudLayerKinds.filter(matches);
  if (shown.length === 0) return null;
  return (
    <section>
      <h3 className="mb-0.5 flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground">
        <Layers className="size-3" strokeWidth={1.75} /> {t("insert.hudLayers")}
      </h3>
      <p className="mb-1.5 px-1 text-xs leading-snug text-faint-foreground">
        {style ? t("insert.hudLayersStyled", {style: pick(styleInfo[style].name, locale)}) : t("insert.hudLayersPlain")}
      </p>
      <div className="space-y-1">
        {shown.map((kind) => {
          const existing = existingHudLayer(doc, kind);
          const Icon = hudLayerIcons[kind];
          return (
            <button
              key={kind}
              type="button"
              disabled={!editable}
              data-testid={`hud-layer-${kind}`}
              title={existing ? t("hudLayer.existsHint", {name: shownName(existing)}) : undefined}
              onClick={() => (existing ? onSelect(existing.id) : onInsert({kind: "hudLayer", id: kind}))}
              className="flex w-full items-start gap-2.5 card rounded-lg px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
            >
              <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-sm text-foreground">{t(`hudLayer.${kind}`)}</span>
                  <RoleBadge role={hudLayerRoles[kind]} explicit={false} />
                  {existing && <span className="ml-auto flex items-center gap-0.5 text-xs text-faint-foreground"><Check className="size-3" strokeWidth={2} />{t("hudLayer.exists")}</span>}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-faint-foreground">{t(`hudLayer.${kind}.hint`)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function InsertPanel({onInsert, editable, hudDoc, onSelect}: {
  onInsert(payload: InsertPayload): void;
  editable: boolean;
  /** A HUD screen: offer its ready-made layers. */
  hudDoc?: StudioDocument | null;
  onSelect?(id: string): void;
}) {
  const t = useT(screens);
  const [query, setQuery] = useState("");
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const lowered = query.trim().toLowerCase();
  const images = useMemo(() => files.filter((file) => file.kind === "file" && fileKind(file.path) === "image" && !file.path.includes("/.prismatix")), [files]);
  const shownImages = images.filter((file) => !lowered || file.path.toLowerCase().includes(lowered)).slice(0, 120);
  const typeMatches = (type: NodeType) => !lowered || `${type} ${t(`type.${type}`)} ${t(`type.${type}.hint`)}`.toLowerCase().includes(lowered);
  const relative = (path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  const tv = useT(variables);
  const pieceMatches = (id: VariablePieceId) => !lowered || `${tv(pieceKeys[id].name)} ${tv(pieceKeys[id].hint)}`.toLowerCase().includes(lowered);
  const patternMatches = (id: PatternId) => !lowered || `${t(`pattern.${id}`)} ${t(`pattern.${id}.hint`)}`.toLowerCase().includes(lowered);

  const tile = (payload: InsertPayload, key: string, icon: React.ReactNode, label: string, hint?: string) => (
    <button
      key={key}
      type="button"
      disabled={!editable}
      onPointerDown={(event) => editable && startInsertDrag(event, payload, {label})}
      onClick={() => !insertDragJustEnded() && onInsert(payload)}
      title={hint}
      className="group flex flex-col items-center gap-1.5 card rounded-lg px-1 pt-2.5 pb-2 text-center transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
    >
      {icon}
      <span className="w-full truncate text-sm text-muted-foreground group-hover:text-foreground">{label}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DragChip />
      <div className="space-y-1.5 px-2 pt-2 pb-1.5">
        <SearchInput value={query} onChange={setQuery} placeholder={t("insert.search")} />
        {/* Ready-made buttons, panels, name plates and dialogs in the library's styles. */}
        <button
          type="button"
          onClick={() => openLibrary({category: "pieces"})}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <Library className="size-3.5" strokeWidth={1.75} />
          <span className="flex-1 text-left">{t("library.pieces")}</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-3">
        {!editable && <p className="rounded-md bg-white/[0.04] px-2.5 py-2 text-sm leading-relaxed text-muted-foreground">{t("insert.readOnly")}</p>}
        {hudDoc && (
          <HudLayers
            doc={hudDoc}
            editable={editable}
            matches={(kind) => !lowered || `${t(`hudLayer.${kind}`)} ${t(`hudLayer.${kind}.hint`)}`.toLowerCase().includes(lowered)}
            onInsert={onInsert}
            onSelect={(id) => onSelect?.(id)}
          />
        )}
        {variablePieceIds.some(pieceMatches) && (
          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground">
              <Variable className="size-3" strokeWidth={1.75} /> {tv("screen.pieces")}
            </h3>
            <div className="space-y-1">
              {variablePieceIds.filter(pieceMatches).map((id) => {
                const Icon = pieceIcons[id];
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={!editable}
                    data-testid={`variable-piece-${id}`}
                    onPointerDown={(event) => editable && startInsertDrag(event, {kind: "pattern", id}, {label: tv(pieceKeys[id].name)})}
                    onClick={() => !insertDragJustEnded() && onInsert({kind: "pattern", id})}
                    className="flex w-full items-start gap-2.5 card rounded-lg px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-foreground">{tv(pieceKeys[id].name)}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-faint-foreground">{tv(pieceKeys[id].hint)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
        {(!lowered || `${t("insert.place")} ${t("insert.place.hint")}`.toLowerCase().includes(lowered)) && (
          <section>
            <button
              type="button"
              disabled={!editable}
              data-testid="insert-place"
              onPointerDown={(event) => editable && startInsertDrag(event, {kind: "pattern", id: "place"}, {label: t("insert.place")})}
              onClick={() => !insertDragJustEnded() && onInsert({kind: "pattern", id: "place"})}
              className="flex w-full items-start gap-2.5 card rounded-lg px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
            >
              <SquareDashed className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-foreground">{t("insert.place")}</span>
                <span className="mt-0.5 block text-xs leading-snug text-faint-foreground">{t("insert.place.hint")}</span>
              </span>
            </button>
          </section>
        )}
        {patternIds.some(patternMatches) && (
          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground">
              <Sparkles className="size-3" strokeWidth={1.75} /> {t("insert.patterns")}
            </h3>
            <div className="space-y-1">
              {patternIds.filter(patternMatches).map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={!editable}
                  onPointerDown={(event) => editable && startInsertDrag(event, {kind: "pattern", id}, {label: t(`pattern.${id}`)})}
                  onClick={() => !insertDragJustEnded() && onInsert({kind: "pattern", id})}
                  className="flex w-full flex-col items-start gap-0.5 card rounded-lg px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
                >
                  <span className="text-sm text-foreground">{t(`pattern.${id}`)}</span>
                  <span className="text-xs leading-snug text-faint-foreground">{t(`pattern.${id}.hint`)}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {categories.map((category) => {
          const types = order.filter((type) => nodeSpecs[type].category === category && typeMatches(type));
          if (types.length === 0) return null;
          return (
            <section key={category}>
              <h3 className="mb-1.5 px-1 text-sm font-medium text-muted-foreground">{t(`category.${category}`)}</h3>
              <div className="grid grid-cols-3 gap-1">
                {types.map((type) => {
                  const Icon = nodeIcons[type];
                  return tile({kind: "node", type}, type, <Icon className="size-4 text-muted-foreground group-hover:text-foreground" strokeWidth={1.75} />, t(`type.${type}`), t(`type.${type}.hint`));
                })}
              </div>
            </section>
          );
        })}
        {shownImages.length > 0 && (
          <section>
            <h3 className="mb-1.5 px-1 text-sm font-medium text-muted-foreground">{t("insert.images")}</h3>
            <div className="grid grid-cols-3 gap-1">
              {shownImages.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  disabled={!editable}
                  onPointerDown={(event) => editable && startInsertDrag(event, {kind: "image", path: relative(file.path)}, {label: file.name, preview: fileUrl(file.path, entryVersion(file))})}
                  onClick={() => !insertDragJustEnded() && onInsert({kind: "image", path: relative(file.path)})}
                  title={file.path.slice(root.length + 1)}
                  className={cn("checker group relative aspect-square overflow-hidden rounded-md border border-white/[0.06] transition-colors hover:border-white/25 disabled:pointer-events-none disabled:opacity-40")}
                >
                  <img src={fileUrl(file.path, entryVersion(file))} alt="" loading="lazy" draggable={false} className="size-full object-contain" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 py-px text-sm text-muted-foreground opacity-0 group-hover:opacity-100">{file.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="px-1 text-xs leading-relaxed text-faint-foreground">{t("insert.tip")}</p>
      </div>
    </div>
  );
}
