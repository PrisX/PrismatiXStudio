import type {MotionDoc, MotionLayer} from "./model.ts";

// Starting points for a new clip. Each is a complete, valid .pxmotion that a
// first-time author can play at once and then adjust.

export type TemplateId = "empty" | "fadeInLogo" | "slide" | "pulse" | "characterBounce";
export const templateIds: TemplateId[] = ["fadeInLogo", "slide", "pulse", "characterBounce", "empty"];

export interface TemplateInput {
  id: string;
  canvas: {width: number; height: number};
  /** Project-relative image path. */
  image?: string;
  /** Natural size of the image, when known. */
  imageSize?: {width: number; height: number};
}

function imageLayer(input: TemplateInput, id: string, fit: number, patch: Partial<MotionLayer> = {}): MotionLayer {
  const natural = input.imageSize ?? {width: 400, height: 240};
  // Fit the image into a share of the canvas without upscaling past its size.
  const scale = Math.min(1, (input.canvas.width * fit) / natural.width, (input.canvas.height * fit) / natural.height);
  const width = Math.max(1, Math.round(natural.width * scale));
  const height = Math.max(1, Math.round(natural.height * scale));
  return {
    id,
    image: input.image ?? "Assets/logo.png",
    width,
    height,
    anchorX: 0.5,
    anchorY: 0.5,
    x: Math.round(input.canvas.width / 2),
    y: Math.round(input.canvas.height / 2),
    ...patch,
  };
}

export function buildTemplate(template: TemplateId, input: TemplateInput): MotionDoc {
  const base: MotionDoc = {format: "PrismatiXMotion", schemaRevision: 1, id: input.id, canvas: input.canvas, duration: 2, loop: false, layers: [], tracks: []};
  const cx = Math.round(input.canvas.width / 2);
  switch (template) {
    case "empty":
      return {...base, layers: input.image ? [imageLayer(input, "image", 0.5)] : [{id: "root", kind: "group"}]};
    case "fadeInLogo":
      return {
        ...base,
        duration: 1.6,
        layers: [imageLayer(input, "logo", 0.45, {opacity: 0})],
        tracks: [
          {layer: "logo", property: "opacity", keys: [{time: 0.1, value: 0, curve: "easeOut"}, {time: 0.9, value: 1, curve: "linear"}]},
          {layer: "logo", property: "scaleX", keys: [
            {time: 0.1, value: 0.92, curve: "cubicBezier", bezier: {x1: 0.22, y1: 1, x2: 0.36, y2: 1}}, {time: 1.1, value: 1, curve: "linear"}]},
          {layer: "logo", property: "scaleY", keys: [
            {time: 0.1, value: 0.92, curve: "cubicBezier", bezier: {x1: 0.22, y1: 1, x2: 0.36, y2: 1}}, {time: 1.1, value: 1, curve: "linear"}]},
        ],
      };
    case "slide": {
      const layer = imageLayer(input, "panel", 0.5);
      const offscreen = -Math.round((layer.width ?? 0) / 2) - 40;
      return {
        ...base,
        duration: 1.2,
        layers: [{...layer, x: offscreen}],
        tracks: [
          {layer: "panel", property: "x", keys: [
            {time: 0, value: offscreen, curve: "cubicBezier", bezier: {x1: 0.16, y1: 1, x2: 0.3, y2: 1}}, {time: 0.8, value: cx, curve: "linear"}]},
          {layer: "panel", property: "opacity", keys: [{time: 0, value: 0, curve: "easeOut"}, {time: 0.4, value: 1, curve: "linear"}]},
        ],
      };
    }
    case "pulse":
      return {
        ...base,
        duration: 1.2,
        loop: true,
        layers: [imageLayer(input, "pulse", 0.35)],
        tracks: ["scaleX", "scaleY"].map((property) => ({
          layer: "pulse",
          property: property as "scaleX" | "scaleY",
          keys: [{time: 0, value: 1, curve: "easeInOut"}, {time: 0.6, value: 1.08, curve: "easeInOut"}, {time: 1.2, value: 1, curve: "linear"}],
        })),
      };
    case "characterBounce": {
      const layer = imageLayer(input, "character", 0.9, {anchorX: 0.5, anchorY: 1, y: input.canvas.height});
      const ground = input.canvas.height;
      return {
        ...base,
        duration: 1,
        layers: [{...layer, x: cx}],
        tracks: [
          {layer: "character", property: "y", keys: [
            {time: 0, value: ground, curve: "easeOut"}, {time: 0.25, value: ground - 60, curve: "easeIn"},
            {time: 0.5, value: ground, curve: "easeOut"}, {time: 0.65, value: ground - 18, curve: "easeIn"}, {time: 0.8, value: ground, curve: "linear"}]},
          {layer: "character", property: "scaleY", keys: [
            {time: 0, value: 0.94, curve: "easeOut"}, {time: 0.12, value: 1.04, curve: "easeInOut"}, {time: 0.48, value: 1, curve: "easeOut"},
            {time: 0.52, value: 0.95, curve: "easeOut"}, {time: 0.62, value: 1, curve: "linear"}]},
          {layer: "character", property: "scaleX", keys: [
            {time: 0, value: 1.04, curve: "easeOut"}, {time: 0.12, value: 0.97, curve: "easeInOut"}, {time: 0.48, value: 1, curve: "easeOut"},
            {time: 0.52, value: 1.03, curve: "easeOut"}, {time: 0.62, value: 1, curve: "linear"}]},
        ],
      };
    }
  }
}
