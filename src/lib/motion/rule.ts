// Whole-screen transitions as Renderer2D draws them: the outgoing frame is
// kept where the grayscale rule value (red channel) is still above a
// threshold sweeping from 0 to 255 + vague, with a soft edge `vague` levels
// wide. Without a rule the change is a plain crossfade.

export const defaultVague = 64;

/** Outgoing-frame alpha (0–255) for each rule level at `progress` 0–1. */
export function ruleAlphaTable(progress: number, vague: number | undefined): Uint8ClampedArray {
  const levels = Math.min(255, Math.max(1, Math.round(vague ?? defaultVague)));
  const threshold = Math.min(1, Math.max(0, progress)) * (255 + levels);
  const table = new Uint8ClampedArray(256);
  for (let value = 0; value < 256; value += 1) table[value] = Math.min(255, Math.max(0, (value + levels - threshold) * (255 / levels)));
  return table;
}

/** Red channel of an RGBA buffer, the rule levels the engine reads. */
export function ruleLevels(data: Uint8ClampedArray): Uint8Array {
  const levels = new Uint8Array(data.length / 4);
  for (let index = 0; index < levels.length; index += 1) levels[index] = data[index * 4]!;
  return levels;
}

/**
 * Writes the transition frame into `target`: `outgoing` over `incoming`
 * with per-pixel alpha from the rule (or a crossfade without one).
 */
export function compositeTransition(
  outgoing: Uint8ClampedArray,
  incoming: Uint8ClampedArray,
  target: Uint8ClampedArray,
  progress: number,
  rule: Uint8Array | null,
  vague: number | undefined,
) {
  const pixels = target.length / 4;
  if (!rule) {
    const keep = 1 - Math.min(1, Math.max(0, progress));
    for (let index = 0; index < pixels * 4; index += 1) target[index] = incoming[index]! + (outgoing[index]! - incoming[index]!) * keep;
    for (let index = 3; index < pixels * 4; index += 4) target[index] = 255;
    return;
  }
  const table = ruleAlphaTable(progress, vague);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const alpha = table[rule[pixel] ?? 0]! / 255;
    const offset = pixel * 4;
    target[offset] = incoming[offset]! + (outgoing[offset]! - incoming[offset]!) * alpha;
    target[offset + 1] = incoming[offset + 1]! + (outgoing[offset + 1]! - incoming[offset + 1]!) * alpha;
    target[offset + 2] = incoming[offset + 2]! + (outgoing[offset + 2]! - incoming[offset + 2]!) * alpha;
    target[offset + 3] = 255;
  }
}

export const rulePatterns = ["wipe-left", "wipe-right", "wipe-up", "wipe-down", "iris-in", "iris-out", "diagonal", "blinds", "clock", "noise"] as const;
export type RulePattern = (typeof rulePatterns)[number];

/**
 * A rule image as gray levels. Dark pixels change first, so `wipe-left`
 * reveals from the left edge.
 */
export function generateRule(pattern: RulePattern, width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  const maxRadius = Math.hypot(cx, cy);
  let seed = 1234567;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  // Value noise on a coarse grid, smoothed, for the "noise" dissolve.
  const grid = 24;
  const cells = Array.from({length: (Math.ceil(width / grid) + 2) * (Math.ceil(height / grid) + 2)}, random);
  const columns = Math.ceil(width / grid) + 2;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let value = 0;
      switch (pattern) {
        case "wipe-left": value = x / Math.max(1, width - 1); break;
        case "wipe-right": value = 1 - x / Math.max(1, width - 1); break;
        case "wipe-up": value = 1 - y / Math.max(1, height - 1); break;
        case "wipe-down": value = y / Math.max(1, height - 1); break;
        case "iris-in": value = 1 - Math.hypot(x - cx, y - cy) / maxRadius; break;
        case "iris-out": value = Math.hypot(x - cx, y - cy) / maxRadius; break;
        case "diagonal": value = (x / width + y / height) / 2; break;
        case "blinds": value = ((y % 64) / 64) * 0.85 + (y / height) * 0.15; break;
        case "clock": {
          const angle = Math.atan2(x - cx, -(y - cy));
          value = (angle < 0 ? angle + Math.PI * 2 : angle) / (Math.PI * 2);
          break;
        }
        case "noise": {
          const gx = Math.floor(x / grid);
          const gy = Math.floor(y / grid);
          const fx = smooth((x % grid) / grid);
          const fy = smooth((y % grid) / grid);
          const at = (cx_: number, cy_: number) => cells[cy_ * columns + cx_] ?? 0;
          const top = at(gx, gy) + (at(gx + 1, gy) - at(gx, gy)) * fx;
          const bottom = at(gx, gy + 1) + (at(gx + 1, gy + 1) - at(gx, gy + 1)) * fx;
          value = top + (bottom - top) * fy;
          break;
        }
      }
      const level = Math.round(Math.min(1, Math.max(0, value)) * 255);
      const offset = (y * width + x) * 4;
      data[offset] = level;
      data[offset + 1] = level;
      data[offset + 2] = level;
      data[offset + 3] = 255;
    }
  }
  return data;
}
