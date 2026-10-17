import * as React from "react";
import {Spline} from "lucide-react";
import {cn} from "@/lib/utils";
import {bezierPresets, curveAsBezier, motionCurve, type Bezier, type MotionCurve} from "@/lib/motion/easing";
import {isDiscrete, rate, type Tint} from "@/lib/motion/model";
import {ColorInput, NumberInput} from "@/components/studio/fields";
import {hexToTint, tintToHex} from "@/lib/motion/model";
import {Switch} from "@/components/ui/switch";
import {CurvePlot, useMotionT} from "../shared";
import {findKey, keyClipSeconds, moveKeys, nextKey, setCurve, setKeyValue} from "./ops";
import {useClip, type KeyRef} from "./store";

// Shapes the interval after the selected key: step, the named eases, or a
// cubic Bézier with draggable handles (time handles stay in [0, 1], value
// handles may overshoot to ±8, as the contract allows).

const presetCurves: Exclude<MotionCurve, "cubicBezier">[] = ["step", "linear", "easeIn", "easeOut", "easeInOut"];
const graphWidth = 232;
const graphHeight = 176;
const inset = 14;

function BezierGraph({curve, bezier, onChange}: {curve: MotionCurve; bezier: Bezier | undefined; onChange(bezier: Bezier): void}) {
  const svg = React.useRef<SVGSVGElement>(null);
  const shown = curve === "cubicBezier" && bezier ? bezier : curve !== "step" && curve !== "cubicBezier" ? curveAsBezier[curve] : undefined;
  const samples = Array.from({length: 65}, (_, index) => {
    const x = index / 64;
    return [x, curve === "step" ? (x < 1 ? 0 : 1) : motionCurve(curve, x, bezier)] as const;
  });
  const values = [...samples.map(([, y]) => y), ...(shown ? [shown.y1, shown.y2] : [])];
  const low = Math.max(-8, Math.min(-0.1, ...values) - 0.08);
  const high = Math.min(8, Math.max(1.1, ...values) + 0.08);
  const px = (x: number) => inset + x * (graphWidth - inset * 2);
  const py = (y: number) => inset + (1 - (y - low) / (high - low)) * (graphHeight - inset * 2);
  const path = samples.map(([x, y], index) => `${index === 0 ? "M" : "L"}${px(x)},${py(y)}`).join(" ");

  const drag = (handle: 1 | 2) => (event: React.PointerEvent) => {
    event.preventDefault();
    const element = svg.current;
    if (!element || !shown) return;
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const start = {...shown};
    // Freeze the vertical range during a drag so the handle tracks the pointer.
    const frozen = {low, high};
    const toValue = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * graphWidth;
      const y = ((clientY - rect.top) / rect.height) * graphHeight;
      const vx = Math.min(1, Math.max(0, (x - inset) / (graphWidth - inset * 2)));
      const vy = Math.min(8, Math.max(-8, frozen.low + (1 - (y - inset) / (graphHeight - inset * 2)) * (frozen.high - frozen.low)));
      return [Math.round(vx * 1000) / 1000, Math.round(vy * 1000) / 1000] as const;
    };
    const move = (moveEvent: PointerEvent) => {
      const [x, y] = toValue(moveEvent.clientX, moveEvent.clientY);
      onChange(handle === 1 ? {...start, x1: x, y1: y} : {...start, x2: x, y2: y});
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  return (
    <svg ref={svg} viewBox={`0 0 ${graphWidth} ${graphHeight}`} className="well w-full touch-none rounded-md" style={{aspectRatio: `${graphWidth} / ${graphHeight}`}}>
      <rect x={px(0)} y={py(1)} width={px(1) - px(0)} height={py(0) - py(1)} fill="oklch(1 0 0 / 0.025)" />
      <line x1={px(0)} x2={px(1)} y1={py(0)} y2={py(0)} stroke="oklch(1 0 0 / 0.12)" />
      <line x1={px(0)} x2={px(1)} y1={py(1)} y2={py(1)} stroke="oklch(1 0 0 / 0.12)" strokeDasharray="3 3" />
      <line x1={px(0)} x2={px(1)} y1={py(0)} y2={py(1)} stroke="oklch(1 0 0 / 0.06)" />
      {shown && (
        <>
          <line x1={px(0)} y1={py(0)} x2={px(shown.x1)} y2={py(shown.y1)} stroke="oklch(1 0 0 / 0.35)" />
          <line x1={px(1)} y1={py(1)} x2={px(shown.x2)} y2={py(shown.y2)} stroke="oklch(1 0 0 / 0.35)" />
        </>
      )}
      <path d={path} fill="none" stroke="var(--blue)" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={px(0)} cy={py(0)} r={3} fill="var(--foreground)" />
      <circle cx={px(1)} cy={py(1)} r={3} fill="var(--foreground)" />
      {shown && (
        <>
          <circle cx={px(shown.x1)} cy={py(shown.y1)} r={6} fill="var(--background)" stroke="var(--blue)" strokeWidth={1.5} className="cursor-grab" onPointerDown={drag(1)} />
          <circle cx={px(shown.x2)} cy={py(shown.y2)} r={6} fill="var(--background)" stroke="var(--blue)" strokeWidth={1.5} className="cursor-grab" onPointerDown={drag(2)} />
        </>
      )}
    </svg>
  );
}

function KeyFields({primary}: {primary: KeyRef}) {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const key = findKey(doc, primary);
  if (!key) return null;
  const seconds = keyClipSeconds(doc, primary.layer, primary.time);
  const commitValue = (value: number | boolean | Tint) => {
    const store = useClip.getState();
    store.commit(setKeyValue(store.doc!, primary, value), `key-value-${primary.layer}-${primary.property}-${primary.time}`);
  };
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <label className="space-y-1">
        <span className="text-2xs text-faint-foreground">{doc.tickRate ? t("key.timeTicks") : t("key.time")}</span>
        <NumberInput
          value={Math.round(seconds * rate(doc) * 1000) / 1000}
          step={doc.tickRate ? 1 : 0.01}
          min={0}
          onCommit={(next) => {
            if (next === undefined) return;
            const store = useClip.getState();
            const result = moveKeys(store.doc!, [primary], next / rate(doc) - seconds);
            store.commit(result.doc);
            store.setSelectedKeys(result.refs);
          }}
        />
      </label>
      <label className="space-y-1">
        <span className="text-2xs text-faint-foreground">{t("key.value")}</span>
        {typeof key.value === "boolean" ? (
          <div className="flex h-7 items-center"><Switch checked={key.value} onCheckedChange={commitValue} className="scale-90" /></div>
        ) : typeof key.value === "object" ? (
          <ColorInput value={tintToHex(key.value)} onCommit={(hex) => {
            const tint = hexToTint(hex);
            if (tint) commitValue(tint);
          }} />
        ) : (
          <NumberInput value={Math.round(key.value * 1000) / 1000} step={primary.property === "opacity" || primary.property.startsWith("scale") ? 0.01 : 1}
            onCommit={(next) => next !== undefined && commitValue(primary.property === "frame" ? Math.round(next) : next)} />
        )}
      </label>
    </div>
  );
}

export function CurveEditor() {
  const t = useMotionT();
  const doc = useClip((state) => state.doc)!;
  const selected = useClip((state) => state.selectedKeys);
  const primary = selected[0];
  const shaped = selected.filter((ref) => !isDiscrete(ref.property) && nextKey(doc, ref));
  const target = shaped[0];
  const key = target ? findKey(doc, target) : undefined;
  const after = target ? nextKey(doc, target) : undefined;
  const apply = (curve: MotionCurve, bezier?: Bezier, group?: string) => {
    const store = useClip.getState();
    store.commit(setCurve(store.doc!, shaped, curve, bezier), group);
  };
  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-l border-white/[0.06]">
      <div className="hairline-b flex h-[26px] shrink-0 items-center gap-1.5 px-3">
        <Spline className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
        <span className="text-xs font-semibold text-foreground">{t("curve.title")}</span>
        {shaped.length > 1 && <span className="ml-auto text-2xs text-faint-foreground">{t("curve.applyingTo", {count: shaped.length})}</span>}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {primary && <KeyFields primary={primary} />}
        {!target || !key || !after ? (
          <p className="text-xs leading-relaxed text-faint-foreground">{primary ? t("curve.needNext") : t("curve.empty")}</p>
        ) : (
          <>
            <div className="flex items-baseline justify-between text-2xs text-faint-foreground">
              <span className="font-mono tabular-nums">{t(`prop.${target.property}`)}</span>
              <span className="font-mono tabular-nums">
                {formatShort(key.value)} → {formatShort(after.value)}
              </span>
            </div>
            <BezierGraph curve={key.curve} bezier={key.bezier} onChange={(bezier) => apply("cubicBezier", bezier, `curve-drag-${target.layer}-${target.property}`)} />
            <div className="grid grid-cols-5 gap-1">
              {presetCurves.map((curve) => (
                <button
                  key={curve}
                  type="button"
                  title={t(`curve.${curve}`)}
                  onClick={() => apply(curve)}
                  className={cn("flex flex-col items-center gap-0.5 rounded-md p-1 text-[10px] text-muted-foreground hover:bg-white/[0.06]", key.curve === curve && "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong")}
                >
                  <CurvePlot fn={(x) => (curve === "step" ? (x < 0.999 ? 0 : 1) : motionCurve(curve, x))} className="h-5 w-7" samples={20} stroke="currentColor" />
                  <span className="truncate">{t(`curve.short.${curve}`)}</span>
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-2xs text-faint-foreground">{t("curve.presets")}</p>
              <div className="grid grid-cols-3 gap-1">
                {bezierPresets.map((preset) => {
                  const active = key.curve === "cubicBezier" && key.bezier &&
                    Object.entries(preset.bezier).every(([name, value]) => Math.abs((key.bezier as unknown as Record<string, number>)[name]! - value) < 1e-3);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => apply("cubicBezier", preset.bezier)}
                      className={cn("flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground hover:bg-white/[0.06]", active && "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong")}
                    >
                      <CurvePlot fn={(x) => motionCurve("cubicBezier", x, preset.bezier)} className="h-4 w-5 shrink-0" samples={20} stroke="currentColor" />
                      <span className="truncate">{t(`curve.preset.${preset.id}` as "curve.preset.ease")}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {key.curve === "cubicBezier" && key.bezier && (
              <div className="grid grid-cols-4 gap-1">
                {(["x1", "y1", "x2", "y2"] as const).map((name) => (
                  <label key={name} className="space-y-0.5">
                    <span className="font-mono text-[10px] text-faint-foreground">{name}</span>
                    <NumberInput
                      value={key.bezier![name]}
                      step={0.01}
                      min={name.startsWith("x") ? 0 : -8}
                      max={name.startsWith("x") ? 1 : 8}
                      onCommit={(value) => value !== undefined && apply("cubicBezier", {...key.bezier!, [name]: value})}
                      className="h-6"
                    />
                  </label>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function formatShort(value: unknown): string {
  if (typeof value === "number") return String(Math.round(value * 100) / 100);
  if (typeof value === "boolean") return value ? "on" : "off";
  if (value && typeof value === "object") return tintToHex(value as Tint);
  return "—";
}
