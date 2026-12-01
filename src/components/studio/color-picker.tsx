import * as React from "react";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {t as translateNow} from "@/lib/i18n";
import {Pipette} from "lucide-react";
import {cn} from "@/lib/utils";

// A compact HSV picker: saturation/value square, hue and alpha rails and a hex
// field. Values are #RRGGBB or #RRGGBBAA strings, the form Story and TSX use.

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseHex(value: string | undefined): Rgba | null {
  if (!value) return null;
  const hex = value.trim().replace(/^#/u, "");
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(hex)) return null;
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
}

const hex2 = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0").toUpperCase();

export function toHex(color: Rgba, withAlpha: boolean): string {
  return `#${hex2(color.r)}${hex2(color.g)}${hex2(color.b)}${withAlpha && color.a < 1 ? hex2(color.a * 255) : withAlpha ? "FF" : ""}`;
}

function rgbToHsv({r, g, b}: Rgba): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let hue = 0;
  if (delta !== 0) {
    if (max === rn) hue = ((gn - bn) / delta) % 6;
    else if (max === gn) hue = (bn - rn) / delta + 2;
    else hue = (rn - gn) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return [hue, max === 0 ? 0 : delta / max, max];
}

function hsvToRgb(hue: number, saturation: number, value: number): [number, number, number] {
  const chroma = value * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = value - chroma;
  const [r, g, b] =
    hue < 60 ? [chroma, x, 0] : hue < 120 ? [x, chroma, 0] : hue < 180 ? [0, chroma, x]
      : hue < 240 ? [0, x, chroma] : hue < 300 ? [x, 0, chroma] : [chroma, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function useDrag(onMove: (x: number, y: number) => void) {
  const ref = React.useRef<HTMLDivElement>(null);
  const handle = React.useCallback((event: React.PointerEvent) => {
    const element = ref.current;
    if (!element) return;
    element.setPointerCapture(event.pointerId);
    const update = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect();
      onMove(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)));
    };
    update(event.clientX, event.clientY);
    const move = (moveEvent: PointerEvent) => update(moveEvent.clientX, moveEvent.clientY);
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
  }, [onMove]);
  return {ref, onPointerDown: handle};
}

export function ColorPicker({value, onChange, alpha = false, swatches = []}: {
  value: string | undefined;
  onChange(value: string): void;
  alpha?: boolean;
  swatches?: string[];
}) {
  const parsed = parseHex(value) ?? {r: 255, g: 255, b: 255, a: 1};
  const [hsv, setHsv] = React.useState(() => rgbToHsv(parsed));
  const [a, setA] = React.useState(parsed.a);
  const [draft, setDraft] = React.useState(value ?? "");
  const lastEmitted = React.useRef(value);

  React.useEffect(() => {
    if (value === lastEmitted.current) return;
    const next = parseHex(value);
    if (next) {
      setHsv(rgbToHsv(next));
      setA(next.a);
    }
    setDraft(value ?? "");
  }, [value]);

  const emit = React.useCallback((h: number, s: number, v: number, alphaValue: number) => {
    const [r, g, b] = hsvToRgb(h, s, v);
    const hex = toHex({r, g, b, a: alphaValue}, alpha);
    lastEmitted.current = hex;
    setDraft(hex);
    onChange(hex);
  }, [alpha, onChange]);

  const square = useDrag(React.useCallback((x: number, y: number) => {
    setHsv((current) => {
      const next: [number, number, number] = [current[0], x, 1 - y];
      emit(next[0], next[1], next[2], a);
      return next;
    });
  }, [a, emit]));
  const hueRail = useDrag(React.useCallback((x: number) => {
    setHsv((current) => {
      const next: [number, number, number] = [x * 359.9, current[1], current[2]];
      emit(next[0], next[1], next[2], a);
      return next;
    });
  }, [a, emit]));
  const alphaRail = useDrag(React.useCallback((x: number) => {
    setA(x);
    emit(hsv[0], hsv[1], hsv[2], x);
  }, [emit, hsv]));

  const [hr, hg, hb] = hsvToRgb(hsv[0], 1, 1);
  const [cr, cg, cb] = hsvToRgb(hsv[0], hsv[1], hsv[2]);
  const eyeDropper = typeof window !== "undefined" && "EyeDropper" in window;

  return (
    <div className="w-56 space-y-2.5">
      <div
        {...square}
        className="relative h-36 cursor-crosshair touch-none rounded-md"
        style={{background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, rgb(${hr},${hg},${hb}))`}}
      >
        <span
          className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_oklch(0_0_0/0.4)]"
          style={{left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: `rgb(${cr},${cg},${cb})`}}
        />
      </div>
      <div
        {...hueRail}
        className="relative h-3 cursor-pointer touch-none rounded-full"
        style={{background: "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)"}}
      >
        <span className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{left: `${(hsv[0] / 360) * 100}%`}} />
      </div>
      {alpha && (
        <div {...alphaRail} className="checker relative h-3 cursor-pointer touch-none rounded-full">
          <div className="absolute inset-0 rounded-full" style={{background: `linear-gradient(to right, transparent, rgb(${cr},${cg},${cb}))`}} />
          <span className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{left: `${a * 100}%`}} />
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <input
          value={draft}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            const next = parseHex(draft);
            if (next) {
              setHsv(rgbToHsv(next));
              setA(next.a);
              const hex = toHex(next, alpha);
              lastEmitted.current = hex;
              onChange(hex);
            } else setDraft(value ?? "");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          }}
          className="field h-7 min-w-0 flex-1 rounded-md px-2 font-mono text-xs uppercase outline-none"
        />
        {eyeDropper && (
          <button
            type="button"
            aria-label={translateNow(commonMessages, "a11y.pickFromScreen")}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
            onClick={async () => {
              try {
                const result = await new (window as unknown as {EyeDropper: new () => {open(): Promise<{sRGBHex: string}>}}).EyeDropper().open();
                const next = parseHex(result.sRGBHex);
                if (next) {
                  next.a = a;
                  setHsv(rgbToHsv(next));
                  const hex = toHex(next, alpha);
                  lastEmitted.current = hex;
                  setDraft(hex);
                  onChange(hex);
                }
              } catch {
                // The user dismissed the eyedropper.
              }
            }}
          >
            <Pipette className="size-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {swatches.slice(0, 16).map((swatch) => (
            <button
              key={swatch}
              type="button"
              title={swatch}
              onClick={() => {
                const next = parseHex(swatch);
                if (!next) return;
                setHsv(rgbToHsv(next));
                setA(next.a);
                lastEmitted.current = swatch;
                setDraft(swatch);
                onChange(swatch);
              }}
              className={cn("checker size-5 overflow-hidden rounded-[4px] ring-1 ring-white/10", swatch === value && "ring-2 ring-blue")}
            >
              <span className="block size-full" style={{background: swatch}} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
