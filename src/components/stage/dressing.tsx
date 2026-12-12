import {useEffect, useRef, type CSSProperties} from "react";
import {fileUrl} from "@/lib/host/bridge";
import type {StageDressing, StageParticles} from "@/lib/story/stage";

// The stage dressing as the Player draws it (engine StageDressing.cpp,
// ParticleSystem.cpp), approximated for the Story editor's sketch and the
// pickers' swatches: a tone is a multiply and an added light over the stage,
// a mask the same cover the Player computes per point, bars and a curtain,
// a caption placed by the same margins, and particles as a still field
// worked out from a seed (the Player's are in motion). Sizes are in stage
// pixels; the caller scales.

type Rgb = readonly [number, number, number];

export interface ToneLook {
  multiply: Rgb;
  add: Rgb;
  /** Desaturation (0–1) and sepia (0–1): drawn only where the game has the GPU effects tier. */
  gray: number;
  sepia: number;
}

const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;

/** The tone's look as Stage::ToneLookOf, at its amount. */
export function toneLook(tone: NonNullable<StageDressing["tone"]>, gpu: boolean): ToneLook {
  let multiply: [number, number, number] = [1, 1, 1];
  let add: [number, number, number] = [0, 0, 0];
  let gray = 0;
  let sepia = 0;
  switch (tone.look) {
    case "evening":
      multiply = [1, 0.86, 0.7];
      add = [0.055, 0.022, 0];
      break;
    case "night":
      multiply = [0.42, 0.5, 0.72];
      add = [0, 0.008, 0.035];
      break;
    case "sepia":
      if (gpu) sepia = 1;
      else {
        multiply = [0.97, 0.84, 0.64];
        add = [0.05, 0.03, 0.01];
      }
      break;
    case "memory":
      gray = gpu ? 0.55 : 0;
      multiply = gpu ? [1, 0.95, 0.86] : [0.92, 0.88, 0.8];
      add = [0.11, 0.1, 0.085];
      break;
    case "gray":
      gray = 1;
      break;
    default: {
      const hex = (tone.color ?? "").replace(/^#/u, "");
      if (/^[0-9a-f]{6}$/iu.test(hex)) multiply = [0, 2, 4].map((at) => 1 + (channel(hex, at) - 1) * 0.55) as [number, number, number];
    }
  }
  const k = Math.max(0, Math.min(1, tone.amount));
  return {
    multiply: multiply.map((value) => 1 + (value - 1) * k) as unknown as Rgb,
    add: add.map((value) => value * k) as unknown as Rgb,
    gray: gray * k,
    sepia: sepia * k,
  };
}

const rgb = (color: Rgb) => `rgb(${color.map((value) => Math.round(Math.max(0, Math.min(1, value)) * 255)).join(" ")})`;

/** The CSS filter a tone puts on the picture under it (the GPU tier's desaturation), if any. */
export function toneFilter(look: ToneLook | undefined): string | undefined {
  if (!look || (look.gray <= 0 && look.sepia <= 0)) return undefined;
  return [look.gray > 0 ? `grayscale(${look.gray})` : "", look.sepia > 0 ? `sepia(${look.sepia})` : ""].filter(Boolean).join(" ");
}

/** The tone's multiply and added light, as two layers over the picture (the parent isolates the blending). */
export function ToneLayers({look}: {look: ToneLook}) {
  return (
    <>
      {look.multiply.some((value) => value < 0.999) && (
        <div className="pointer-events-none absolute inset-0" style={{background: rgb(look.multiply), mixBlendMode: "multiply"}} />
      )}
      {look.add.some((value) => value > 0.001) && (
        <div className="pointer-events-none absolute inset-0" style={{background: rgb(look.add), mixBlendMode: "plus-lighter"}} />
      )}
    </>
  );
}

// Masks ------------------------------------------------------------------------------------------

const smooth = (edge0: number, edge1: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Stage::MaskCover: how much a shape covers a point (0 clear, 1 covered), in stage pixels. */
export function maskCover(kind: string, x: number, y: number, width: number, height: number): number {
  const nx = (x / width) * 2 - 1;
  const ny = (y / height) * 2 - 1;
  if (kind === "vignette" || kind === "memory") {
    const r = Math.sqrt(nx * nx * 0.78 + ny * ny);
    return kind === "vignette" ? 0.7 * smooth(0.7, 1.45, r) : 0.66 * smooth(0.55, 1.35, r);
  }
  const soft = height * 0.022;
  if (kind === "scope") {
    const radius = height * 0.36;
    const cy = height * 0.5;
    const d1 = Math.hypot(x - width * 0.5 + radius * 0.62, y - cy);
    const d2 = Math.hypot(x - width * 0.5 - radius * 0.62, y - cy);
    return smooth(-soft, soft, Math.min(d1, d2) - radius);
  }
  if (kind === "keyhole") {
    const cx = width * 0.5;
    const headY = height * 0.4;
    const radius = height * 0.15;
    const head = Math.hypot(x - cx, y - headY) - radius;
    const top = headY + radius * 0.4;
    const bottom = height * 0.8;
    let slot = 1e9;
    if (y >= top - soft && y <= bottom + soft) {
      const t = Math.max(0, Math.min(1, (y - top) / (bottom - top)));
      const half = radius * (0.42 + 0.38 * t);
      slot = Math.max(Math.abs(x - cx) - half, Math.max(top - y, y - bottom));
    }
    return smooth(-soft, soft, Math.min(head, slot));
  }
  return 0;
}

const maskPictures = new Map<string, string>();

/** A shape's cover drawn once per kind and aspect (a small picture, stretched: the edges are soft). */
function maskPicture(kind: string, width: number, height: number): string | undefined {
  if (typeof document === "undefined") return undefined;
  const aspect = Math.round((width / Math.max(1, height)) * 100) / 100;
  const key = `${kind}:${aspect}`;
  const known = maskPictures.get(key);
  if (known) return known;
  const h = 135;
  const w = Math.max(1, Math.round(h * aspect));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  const image = context.createImageData(w, h);
  const memory = kind === "memory";
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const at = (y * w + x) * 4;
      const cover = maskCover(kind, x + 0.5, y + 0.5, w, h);
      image.data[at] = memory ? 255 : 0;
      image.data[at + 1] = memory ? 251 : 0;
      image.data[at + 2] = memory ? 242 : 0;
      image.data[at + 3] = Math.round(cover * 255);
    }
  }
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL();
  maskPictures.set(key, url);
  return url;
}

export function MaskLayer({mask, width, height, resolveImage}: {
  mask: NonNullable<StageDressing["mask"]>;
  width: number;
  height: number;
  /** The file of an `image=` mask, if it is found. */
  resolveImage?: (name: string) => string | undefined;
}) {
  const amount = Math.max(0, Math.min(1, mask.amount));
  if (mask.image !== undefined) {
    // Its dark parts cover, its white parts show the stage (a multiply, faded by amount).
    const path = resolveImage?.(mask.image);
    if (!path) return null;
    return <img src={fileUrl(path)} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-fill" style={{mixBlendMode: "multiply", opacity: amount}} />;
  }
  const picture = mask.kind ? maskPicture(mask.kind, width, height) : undefined;
  if (!picture) return null;
  return <img src={picture} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-fill" style={{opacity: amount}} />;
}

// Particles --------------------------------------------------------------------------------------

/** A small seeded generator: the same field for the same kind, as the Player's are worked out from a seed. */
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/** The Player's caps at heavy, per layer (docs: rain 828, snow 810, petals 297, embers 198, dust 108), scaled for a still sketch. */
const fieldSize: Record<string, number> = {rain: 828, snow: 810, petals: 297, embers: 198, dust: 108};

/** Draws a still particle field: nearer particles bigger and brighter. */
export function drawParticles(context: CanvasRenderingContext2D, particles: StageParticles, width: number, height: number, seed = 7) {
  const random = seeded(seed + particles.kind.length * 131);
  // About half the cap at normal; a still picture reads denser than a moving one, so a little fewer.
  const count = Math.round((fieldSize[particles.kind] ?? 200) * (particles.amount / 1.8) * 0.6);
  const unit = height / 1080;
  const lean = particles.wind * 0.12;
  context.save();
  for (let index = 0; index < count; index += 1) {
    const depth = 0.35 + random() * 0.65;
    const x = random() * width;
    const y = random() * height;
    switch (particles.kind) {
      case "snow": {
        const radius = (1.5 + depth * 3.5) * unit;
        const glow = context.createRadialGradient(x, y, 0, x, y, radius * 1.6);
        glow.addColorStop(0, `rgba(255,255,255,${0.55 + depth * 0.4})`);
        glow.addColorStop(1, "rgba(255,255,255,0)");
        context.fillStyle = glow;
        context.beginPath();
        context.arc(x, y, radius * 1.6, 0, Math.PI * 2);
        context.fill();
        break;
      }
      case "rain": {
        const length = (18 + depth * 34) * unit;
        context.strokeStyle = `rgba(200,215,235,${0.18 + depth * 0.32})`;
        context.lineWidth = Math.max(0.6, (0.6 + depth * 1.1) * unit);
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + length * (lean + 0.08), y + length);
        context.stroke();
        break;
      }
      case "petals": {
        const size = (5 + depth * 7) * unit;
        context.fillStyle = `rgba(${246 - Math.round(random() * 14)},${178 + Math.round(random() * 30)},${198 + Math.round(random() * 20)},${0.6 + depth * 0.35})`;
        context.beginPath();
        context.ellipse(x, y, size, size * 0.55, random() * Math.PI, 0, Math.PI * 2);
        context.fill();
        break;
      }
      case "dust": {
        const radius = (1.2 + depth * 2.4) * unit;
        const glow = context.createRadialGradient(x, y, 0, x, y, radius * 3);
        glow.addColorStop(0, `rgba(255,244,214,${0.35 + depth * 0.4})`);
        glow.addColorStop(1, "rgba(255,244,214,0)");
        context.fillStyle = glow;
        context.beginPath();
        context.arc(x, y, radius * 3, 0, Math.PI * 2);
        context.fill();
        break;
      }
      case "embers": {
        const radius = (1.4 + depth * 2.6) * unit;
        const glow = context.createRadialGradient(x, y, 0, x, y, radius * 3.2);
        glow.addColorStop(0, `rgba(255,${190 + Math.round(random() * 40)},120,${0.6 + depth * 0.35})`);
        glow.addColorStop(0.35, `rgba(255,120,40,${0.35 + depth * 0.3})`);
        glow.addColorStop(1, "rgba(255,80,20,0)");
        context.fillStyle = glow;
        context.beginPath();
        context.arc(x, y, radius * 3.2, 0, Math.PI * 2);
        context.fill();
        break;
      }
    }
  }
  context.restore();
}

/** A still particle field at the stage's size (drawn again only when the field or the size changes). */
export function ParticleLayer({particles, width, height, className, style}: {
  particles: StageParticles;
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pixelWidth = Math.max(1, Math.round(width));
  const pixelHeight = Math.max(1, Math.round(height));
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, pixelWidth, pixelHeight);
    drawParticles(context, particles, pixelWidth, pixelHeight);
  }, [particles.kind, particles.amount, particles.wind, pixelWidth, pixelHeight]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={pixelWidth} height={pixelHeight} aria-hidden className={className ?? "pointer-events-none absolute inset-0 size-full"} style={style} />;
}

// Caption ----------------------------------------------------------------------------------------

/** A caption where Stage::RenderCaption puts it: a card at the top left with a rule, a subtitle at the top on a soft band. */
export function CaptionLayer({caption, width, height}: {caption: NonNullable<StageDressing["caption"]>; width: number; height: number}) {
  const subtitle = caption.style === "subtitle";
  const size = Math.max(12, Math.round(height * (subtitle ? 0.034 : 0.036)));
  const at = caption.at ?? (subtitle ? "top" : "top-left");
  const centred = at === "top" || at === "bottom" || at === "center";
  const right = at.endsWith("right");
  const marginX = width * 0.055;
  const marginY = height * 0.075;
  const style: CSSProperties = {fontSize: size, lineHeight: 1.25, position: "absolute"};
  if (centred) {
    style.left = 0;
    style.right = 0;
    style.textAlign = "center";
  } else if (right) {
    style.right = marginX;
    style.textAlign = "right";
  } else style.left = marginX;
  if (at === "center") {
    style.top = 0;
    style.bottom = 0;
    style.display = "flex";
    style.flexDirection = "column";
    style.justifyContent = "center";
    style.alignItems = "center";
  } else if (at.startsWith("bottom")) style.bottom = marginY + (subtitle ? 0 : height * 0.02);
  else style.top = marginY;
  return (
    <div className="pointer-events-none font-semibold text-white" style={style}>
      {subtitle ? (
        <span
          className="inline-block whitespace-pre"
          style={{padding: `${size * 0.45}px ${size * 1.4}px`, background: "linear-gradient(90deg, transparent, rgb(0 0 0 / 0.42) 18%, rgb(0 0 0 / 0.42) 82%, transparent)"}}
        >
          {caption.text}
        </span>
      ) : (
        <span className="inline-flex flex-col whitespace-pre" style={{alignItems: centred ? "center" : right ? "flex-end" : "flex-start", textShadow: "0 1px 6px rgb(0 0 0 / 0.65)"}}>
          {caption.text}
          <span
            style={{
              display: "block", height: Math.max(1, height * 0.0016), width: `calc(100% + ${size * 1.2}px)`, marginTop: size * 0.32,
              background: centred ? "linear-gradient(90deg, rgb(255 255 255 / 0.08), rgb(255 255 255 / 0.85), rgb(255 255 255 / 0.08))"
                : right ? "linear-gradient(90deg, rgb(255 255 255 / 0.08), rgb(255 255 255 / 0.85))"
                : "linear-gradient(90deg, rgb(255 255 255 / 0.85), rgb(255 255 255 / 0.08))",
            }}
          />
        </span>
      )}
    </div>
  );
}

/** Letterbox bars and the curtain (both over the stage, under captions and the message window). */
export function CoverLayers({dressing, height}: {dressing: StageDressing; height: number}) {
  return (
    <>
      {dressing.letterbox && dressing.letterbox.size > 0 && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0" style={{height: dressing.letterbox.size * height, background: `#${dressing.letterbox.color}`}} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0" style={{height: dressing.letterbox.size * height, background: `#${dressing.letterbox.color}`}} />
        </>
      )}
      {dressing.curtain && <div className="pointer-events-none absolute inset-0" style={{background: `#${dressing.curtain.color}`}} />}
    </>
  );
}
