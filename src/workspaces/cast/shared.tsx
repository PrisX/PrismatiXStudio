import * as React from "react";
import {ImageOff, Plus, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl, fs} from "@/lib/host/bridge";
import {isTauri, onFileDrop} from "@/lib/host/native";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {join, useProject} from "@/lib/project/store";
import {isIdentifier, isPortrait} from "@/lib/cast/character";
import {parsePortrait, type PortraitDocument} from "@/lib/cast/portrait";
import {isImageName, type IncomingFile} from "@/lib/cast/host";

// Pieces every Cast view shares: image thumbnails over the checkerboard,
// layered portraits drawn as SVG, alias chips and file drop zones.

/** Absolute path -> mtime, so thumbnails refresh when a file changes. */
export function useFileVersions(): Map<string, number> {
  const files = useProject((state) => state.files);
  return React.useMemo(() => new Map(files.map((file) => [file.path, file.mtime])), [files]);
}

export function useFileExists(): (rel: string) => boolean {
  const versions = useFileVersions();
  const root = useProject((state) => state.root) ?? "";
  return React.useCallback((rel: string) => versions.has(join(root, rel)), [versions, root]);
}

/** Reads `.pxportrait` files (open editor text wins over the file on disk). */
export function usePortraitDocs(paths: readonly string[]): Record<string, PortraitDocument | null> {
  const revision = useProject((state) => state.revision);
  const [disk, setDisk] = React.useState<Record<string, string | null>>({});
  const key = [...new Set(paths)].sort().join("\n");
  const wanted = React.useMemo(() => (key ? key.split("\n") : []), [key]);
  const open = useDocumentTexts(wanted);
  React.useEffect(() => {
    const wanted = key ? key.split("\n") : [];
    if (wanted.length === 0) return;
    let cancelled = false;
    void fs.readMany(wanted).then((texts) => {
      if (!cancelled) setDisk((current) => ({...current, ...texts}));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [key, revision]);
  return React.useMemo(() => {
    const result: Record<string, PortraitDocument | null> = {};
    wanted.forEach((path, at) => {
      const text = open[at] ?? disk[path];
      result[path] = text == null ? null : parsePortrait(text).doc;
    });
    return result;
  }, [wanted, open, disk]);
}

export interface FrameState {
  /** Index of the blink frame shown, or undefined for open eyes. */
  blink?: number;
  mouth?: number;
}

/**
 * A layered portrait drawn on its own canvas. The SVG viewBox is the portrait
 * canvas, so it scales to any box without measuring.
 */
export function PortraitSvg({doc, hidden, frames, className, align = "bottom", children, svgRef, onPointerDown, version}: {
  doc: PortraitDocument;
  hidden?: readonly number[];
  frames?: Record<number, FrameState>;
  className?: string;
  align?: "bottom" | "center";
  children?: React.ReactNode;
  svgRef?: React.Ref<SVGSVGElement>;
  onPointerDown?: React.PointerEventHandler<SVGSVGElement>;
  version?: Map<string, number>;
}) {
  const root = useProject((state) => state.root) ?? "";
  const width = doc.width > 0 ? doc.width : 1;
  const height = doc.height > 0 ? doc.height : 1;
  const src = (path: string) => fileUrl(join(root, path), version?.get(join(root, path)));
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={align === "bottom" ? "xMidYMax meet" : "xMidYMid meet"}
      className={className}
      onPointerDown={onPointerDown}
    >
      {doc.layers.map((layer, index) => {
        if (hidden?.includes(index) || !layer.path || !(layer.width > 0) || !(layer.height > 0)) return null;
        const state = frames?.[index];
        const blink = state?.blink !== undefined ? layer.blink?.[state.blink] : undefined;
        const mouth = state?.mouth !== undefined ? layer.mouth?.[state.mouth] : undefined;
        const x = layer.x ?? 0;
        const y = layer.y ?? 0;
        return (
          <g key={index} opacity={(layer.opacity ?? 255) / 255}>
            <image href={src(layer.path)} x={x} y={y} width={layer.width} height={layer.height} preserveAspectRatio="none" />
            {blink && blink.width > 0 && blink.height > 0 && (
              <image href={src(blink.path)} x={blink.x ?? x} y={blink.y ?? y} width={blink.width} height={blink.height} preserveAspectRatio="none" />
            )}
            {mouth && mouth.width > 0 && mouth.height > 0 && (
              <image href={src(mouth.path)} x={mouth.x ?? x} y={mouth.y ?? y} width={mouth.width} height={mouth.height} preserveAspectRatio="none" />
            )}
          </g>
        );
      })}
      {children}
    </svg>
  );
}

/** An expression's picture: an image file or a layered portrait. */
export function ExpressionPicture({assetPath, portraits, className, align = "bottom", fallback}: {
  assetPath: string | undefined;
  portraits: Record<string, PortraitDocument | null>;
  className?: string;
  align?: "bottom" | "center";
  fallback?: React.ReactNode;
}) {
  const root = useProject((state) => state.root) ?? "";
  const versions = useFileVersions();
  if (!assetPath) return <>{fallback ?? <MissingPicture />}</>;
  const absolute = join(root, assetPath);
  if (isPortrait(assetPath)) {
    const doc = portraits[absolute];
    if (!doc) return <>{fallback ?? <MissingPicture />}</>;
    return <PortraitSvg doc={doc} className={cn("size-full", className)} align={align} version={versions} />;
  }
  if (!versions.has(absolute)) return <>{fallback ?? <MissingPicture />}</>;
  return (
    <img
      src={fileUrl(absolute, versions.get(absolute))}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn("size-full object-contain", align === "bottom" ? "object-bottom" : "object-center", className)}
    />
  );
}

export function MissingPicture({className}: {className?: string}) {
  return (
    <div className={cn("flex size-full items-center justify-center text-faint-foreground", className)}>
      <ImageOff className="size-4" strokeWidth={1.75} />
    </div>
  );
}

/** Editable list of identifiers shown as chips; Enter or comma adds one. */
export function AliasChips({value, onCommit, placeholder, invalid, locked}: {
  value: readonly string[];
  onCommit(next: string[]): void;
  placeholder?: string;
  /** Aliases to mark as problems. */
  invalid?: ReadonlySet<string>;
  /** Aliases that cannot be removed here (shown dimmed). */
  locked?: ReadonlySet<string>;
}) {
  const [draft, setDraft] = React.useState("");
  const commitDraft = () => {
    const parts = draft.split(/[,\s]+/u).map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) return;
    onCommit([...value, ...parts.filter((part) => !value.includes(part))]);
    setDraft("");
  };
  return (
    <div className="field flex min-h-7 flex-wrap items-center gap-1 rounded-md px-1 py-1">
      {value.map((alias, index) => {
        const bad = invalid?.has(alias) || !isIdentifier(alias);
        return (
          <span
            key={`${alias}-${index}`}
            className={cn(
              "inline-flex h-5 items-center gap-0.5 rounded-[5px] pr-0.5 pl-1.5 font-mono text-2xs",
              bad ? "bg-danger/15 text-danger" : index === 0 ? "bg-white/[0.1] text-foreground" : "bg-white/[0.06] text-muted-foreground",
            )}
          >
            {alias}
            {!locked?.has(alias) && (
              <button
                type="button"
                aria-label={`× ${alias}`}
                onClick={() => onCommit(value.filter((_, at) => at !== index))}
                className="rounded p-0.5 text-faint-foreground hover:bg-white/10 hover:text-foreground"
              >
                <X className="size-2.5" strokeWidth={2} />
              </button>
            )}
          </span>
        );
      })}
      <input
        value={draft}
        spellCheck={false}
        placeholder={value.length === 0 ? placeholder : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === "," || event.key === " ") && !event.nativeEvent.isComposing) {
            event.preventDefault();
            commitDraft();
          } else if (event.key === "Backspace" && draft === "" && value.length > 0 && !locked?.has(value[value.length - 1]!)) {
            onCommit(value.slice(0, -1));
          }
        }}
        className="h-5 min-w-12 flex-1 bg-transparent px-1 font-mono text-2xs text-foreground outline-none placeholder:font-sans placeholder:text-faint-foreground"
      />
      {draft && (
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={commitDraft} className="text-faint-foreground hover:text-foreground">
          <Plus className="size-3" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}

/**
 * Files dropped on an element: browser drag and drop, or (in the desktop app)
 * the window's native drop when it lands inside the element.
 */
export function useFileDrop(onFiles: (files: IncomingFile[]) => void, options: {enabled?: boolean; images?: boolean} = {}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState(false);
  const handler = React.useRef(onFiles);
  handler.current = onFiles;
  const enabled = options.enabled ?? true;
  const imagesOnly = options.images ?? true;

  React.useEffect(() => {
    if (!enabled || !isTauri()) return;
    let dispose: (() => void) | undefined;
    let disposed = false;
    void onFileDrop((paths, position) => {
      const element = ref.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const x = position.x / ratio;
      const y = position.y / ratio;
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
      const files = paths.filter((path) => !imagesOnly || isImageName(path) || path.toLowerCase().endsWith(".pxportrait"));
      if (files.length > 0) handler.current(files.map((path) => ({kind: "path", path})));
    }, (hovering) => setActive(hovering)).then((unlisten) => {
      if (disposed) unlisten();
      else dispose = unlisten;
    });
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [enabled, imagesOnly]);

  const props = enabled && !isTauri() ? {
    onDragEnter: (event: React.DragEvent) => {
      if (event.dataTransfer.types.includes("Files")) setActive(true);
    },
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActive(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setActive(false);
      const files = [...event.dataTransfer.files].filter((file) => !imagesOnly || isImageName(file.name) || file.name.toLowerCase().endsWith(".pxportrait"));
      if (files.length > 0) handler.current(files.map((file) => ({kind: "file", file})));
    },
  } : {};
  return {ref, active, props};
}

/** A hidden multi-file input for the browser; `open()` shows the picker. */
export function useFileInput(onFiles: (files: IncomingFile[]) => void, accept = "image/*,.pxportrait") {
  const input = React.useRef<HTMLInputElement>(null);
  const element = (
    <input
      ref={input}
      type="file"
      multiple
      accept={accept}
      className="hidden"
      onChange={(event) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        if (files.length > 0) onFiles(files.map((file) => ({kind: "file", file})));
      }}
    />
  );
  return {element, open: () => input.current?.click()};
}

export function DropHint({active, label}: {active: boolean; label: string}) {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border border-dashed border-blue/60 bg-blue/10 text-xs font-medium text-blue backdrop-blur-[2px]">
      {label}
    </div>
  );
}

export function ColorDot({color, className}: {color: string | undefined; className?: string}) {
  return (
    <span
      className={cn("inline-block size-2.5 shrink-0 rounded-full ring-1 ring-white/20", !color && "bg-white/10", className)}
      style={color ? {background: color} : undefined}
    />
  );
}

/** Size of an element, following it when the element itself is replaced. */
export function useMeasure<T extends HTMLElement>() {
  const [element, setElement] = React.useState<T | null>(null);
  const [size, setSize] = React.useState({width: 0, height: 0});
  React.useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({width: entry.contentRect.width, height: entry.contentRect.height});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, size] as const;
}
