import {useMemo, useState} from "react";
import {Sparkles} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {fileUrl} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import {nodeSpecs, type NodeCategory, type NodeType} from "@/lib/screens/model";
import {patternIds, type PatternId} from "@/lib/screens/library";
import {SearchInput} from "@/components/studio/primitives";
import {nodeIcons} from "./icons";
import {insertMime, type InsertPayload} from "./ScreenCanvas";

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

function startDrag(event: React.DragEvent, payload: InsertPayload) {
  event.dataTransfer.setData(insertMime, JSON.stringify(payload));
  event.dataTransfer.effectAllowed = "copy";
}

export function InsertPanel({onInsert, editable}: {onInsert(payload: InsertPayload): void; editable: boolean}) {
  const t = useT(screens);
  const [query, setQuery] = useState("");
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const revision = useProject((state) => state.revision);
  const lowered = query.trim().toLowerCase();
  const images = useMemo(() => files.filter((file) => file.kind === "file" && fileKind(file.path) === "image" && !file.path.includes("/.prismatix")), [files]);
  const shownImages = images.filter((file) => !lowered || file.path.toLowerCase().includes(lowered)).slice(0, 120);
  const typeMatches = (type: NodeType) => !lowered || `${type} ${t(`type.${type}`)} ${t(`type.${type}.hint`)}`.toLowerCase().includes(lowered);
  const patternMatches = (id: PatternId) => !lowered || `${t(`pattern.${id}`)} ${t(`pattern.${id}.hint`)}`.toLowerCase().includes(lowered);

  const tile = (payload: InsertPayload, key: string, icon: React.ReactNode, label: string, hint?: string) => (
    <button
      key={key}
      type="button"
      disabled={!editable}
      draggable={editable}
      onDragStart={(event) => startDrag(event, payload)}
      onClick={() => onInsert(payload)}
      title={hint}
      className="group flex flex-col items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-1 pt-2.5 pb-2 text-center transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
    >
      {icon}
      <span className="w-full truncate text-2xs text-muted-foreground group-hover:text-foreground">{label}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 pt-2 pb-1.5">
        <SearchInput value={query} onChange={setQuery} placeholder={t("insert.search")} />
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-3">
        {!editable && <p className="rounded-md bg-white/[0.04] px-2.5 py-2 text-2xs leading-relaxed text-muted-foreground">{t("insert.readOnly")}</p>}
        {patternIds.some(patternMatches) && (
          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-2xs font-medium tracking-wide text-faint-foreground uppercase">
              <Sparkles className="size-3" strokeWidth={1.75} /> {t("insert.patterns")}
            </h3>
            <div className="space-y-1">
              {patternIds.filter(patternMatches).map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={!editable}
                  draggable={editable}
                  onDragStart={(event) => startDrag(event, {kind: "pattern", id})}
                              onClick={() => onInsert({kind: "pattern", id})}
                  className="flex w-full flex-col items-start gap-0.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40"
                >
                  <span className="text-xs text-foreground">{t(`pattern.${id}`)}</span>
                  <span className="text-2xs leading-snug text-faint-foreground">{t(`pattern.${id}.hint`)}</span>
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
              <h3 className="mb-1.5 px-1 text-2xs font-medium tracking-wide text-faint-foreground uppercase">{t(`category.${category}`)}</h3>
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
            <h3 className="mb-1.5 px-1 text-2xs font-medium tracking-wide text-faint-foreground uppercase">{t("insert.images")}</h3>
            <div className="grid grid-cols-3 gap-1">
              {shownImages.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  disabled={!editable}
                  draggable={editable}
                  onDragStart={(event) => startDrag(event, {kind: "image", path: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path})}
                              onClick={() => onInsert({kind: "image", path: file.path.startsWith(`${root}/`) ? file.path.slice(root.length + 1) : file.path})}
                  title={file.path.slice(root.length + 1)}
                  className={cn("checker group relative aspect-square overflow-hidden rounded-md border border-white/[0.06] transition-colors hover:border-white/25 disabled:pointer-events-none disabled:opacity-40")}
                >
                  <img src={fileUrl(file.path, revision)} alt="" loading="lazy" draggable={false} className="size-full object-contain" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 py-px text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100">{file.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="px-1 text-2xs leading-relaxed text-faint-foreground">{t("insert.tip")}</p>
      </div>
    </div>
  );
}
