// Where the solid part of a button image is, so the Inspector can offer to
// centre a caption on the face of art that has a drop shadow or glow on one
// side (the Player centres text on the whole image).

import {paddingSides, type JsonValue} from "@/lib/screens/model";

export interface OpaqueRows {
  /** Image size in pixels. */
  width: number;
  height: number;
  /** First and one-past-last row of the solid part. */
  top: number;
  bottom: number;
}

const cache = new Map<string, Promise<OpaqueRows | null>>();

/**
 * The rows of an image that belong to its face: rows whose strongest pixel is
 * at least 3/4 as opaque as the image's most opaque one. Soft shadows and
 * glows are fainter than that; a fully opaque image is all face.
 */
export function opaqueRows(url: string): Promise<OpaqueRows | null> {
  let known = cache.get(url);
  if (!known) {
    known = measure(url).catch(() => null);
    cache.set(url, known);
  }
  return known;
}

async function measure(url: string): Promise<OpaqueRows | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const bitmap = await createImageBitmap(await response.blob());
  const {width, height} = bitmap;
  if (width === 0 || height === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", {willReadFrequently: true});
  if (!context) return null;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = context.getImageData(0, 0, width, height).data;
  const rowAlpha = new Uint8Array(height);
  let strongest = 0;
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let index = (y * width) * 4 + 3, end = index + width * 4; index < end; index += 4) if (data[index]! > row) row = data[index]!;
    rowAlpha[y] = row;
    if (row > strongest) strongest = row;
  }
  if (strongest === 0) return null;
  const threshold = strongest * 0.75;
  let top = 0;
  while (top < height && rowAlpha[top]! < threshold) top += 1;
  let bottom = height;
  while (bottom > top && rowAlpha[bottom - 1]! < threshold) bottom -= 1;
  return {width, height, top, bottom};
}

/**
 * Where image row `y` lands in a control `controlHeight` tall, drawn as the
 * Player draws a button's state image: stretched, fitted or filled about the
 * middle, or as a nine-slice. Undefined for modes this does not model.
 */
function rowToControl(y: number, image: {width: number; height: number}, control: {w: number; h: number}, props: Record<string, JsonValue | undefined>): number | undefined {
  const slice = paddingSides(props.slice);
  if (slice) {
    const scale = typeof props.sliceScale === "number" ? props.sliceScale : 1;
    const [, top, , bottom] = slice;
    if (y <= top) return y * scale;
    if (y >= image.height - bottom) return control.h - (image.height - y) * scale;
    const middle = image.height - top - bottom;
    return middle > 0 ? top * scale + (y - top) * (control.h - (top + bottom) * scale) / middle : undefined;
  }
  const mode = typeof props.scaleMode === "string" ? props.scaleMode : "Stretch";
  if (mode === "Stretch") return y * control.h / image.height;
  if (mode === "Fit" || mode === "Fill") {
    const sx = control.w / image.width;
    const sy = control.h / image.height;
    const scale = mode === "Fit" ? Math.min(sx, sy) : Math.max(sx, sy);
    return (control.h - image.height * scale) / 2 + y * scale;
  }
  return undefined;
}

/**
 * Top and bottom caption padding that make the caption's area the image's
 * face, in layout pixels (rounded), or undefined when the face is already in
 * the middle (within a pixel) or the image is drawn in a way not modelled.
 */
export function facePadding(rows: OpaqueRows, control: {w: number; h: number}, props: Record<string, JsonValue | undefined>): {top: number; bottom: number} | undefined {
  const top = rowToControl(rows.top, rows, control, props);
  const bottom = rowToControl(rows.bottom, rows, control, props);
  if (top === undefined || bottom === undefined || bottom <= top) return undefined;
  const above = Math.max(0, Math.round(top));
  const below = Math.max(0, Math.round(control.h - bottom));
  return Math.abs(above - below) >= 2 ? {top: above, bottom: below} : undefined;
}
