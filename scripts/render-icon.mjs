// Renders the app icon (public/prismatix.svg) to a 1024px PNG without any
// image libraries, for `pnpm tauri icon`. The geometry below mirrors the SVG
// (64-unit viewBox): a dark rounded square, a prism triangle stroked with the
// iris gradient, and a translucent white centre line.
//
//   node scripts/render-icon.mjs [out.png] [size]
//   pnpm tauri icon src-tauri/icons/app-icon.png

import {writeFileSync, mkdirSync} from "node:fs";
import path from "node:path";
import {deflateSync} from "node:zlib";

const out = path.resolve(process.argv[2] ?? "src-tauri/icons/app-icon.png");
const size = Number(process.argv[3] ?? 1024);
const scale = size / 64;
const samples = 4; // 4×4 supersampling per pixel

const hex = (value) => [1, 3, 5].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
const background = hex("#0d0d10");
const stops = [[0, hex("#b9a7ff")], [0.5, hex("#7fd1e8")], [1, hex("#ffb3c8")]];
const triangle = [[32, 12], [50, 46], [14, 46]];
const bbox = {x: 14, y: 12, w: 36, h: 34};

function insideRoundedRect(x, y) {
  const r = 14;
  const cx = Math.min(Math.max(x, r), 64 - r);
  const cy = Math.min(Math.max(y, r), 64 - r);
  return x >= 0 && y >= 0 && x <= 64 && y <= 64 && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function onTriangleStroke(x, y) {
  // Distance to the outline ≤ half the stroke width gives round joins.
  for (let index = 0; index < 3; index += 1) {
    if (segmentDistance(x, y, triangle[index], triangle[(index + 1) % 3]) <= 2) return true;
  }
  return false;
}

const onCentreLine = (x, y) => Math.abs(x - 32) <= 1 && y >= 12 && y <= 46;

function gradient(x, y) {
  const t = Math.max(0, Math.min(1, ((x - bbox.x) / bbox.w + (y - bbox.y) / bbox.h) / 2));
  const upper = stops.findIndex(([offset]) => offset >= t);
  const [o1, c1] = stops[Math.max(0, upper - 1)];
  const [o2, c2] = stops[Math.max(0, upper)];
  const f = o2 === o1 ? 0 : (t - o1) / (o2 - o1);
  return c1.map((value, channel) => value + (c2[channel] - value) * f);
}

const over = (dst, src, alpha) => dst.map((value, channel) => value * (1 - alpha) + src[channel] * alpha);

const raw = Buffer.alloc((size * 4 + 1) * size);
for (let py = 0; py < size; py += 1) {
  raw[py * (size * 4 + 1)] = 0; // filter: none
  for (let px = 0; px < size; px += 1) {
    let rgb = [0, 0, 0];
    let alpha = 0;
    for (let sy = 0; sy < samples; sy += 1) {
      for (let sx = 0; sx < samples; sx += 1) {
        const x = (px + (sx + 0.5) / samples) / scale;
        const y = (py + (sy + 0.5) / samples) / scale;
        if (!insideRoundedRect(x, y)) continue;
        let colour = background;
        if (onTriangleStroke(x, y)) colour = gradient(x, y);
        if (onCentreLine(x, y)) colour = over(colour, [1, 1, 1], 0.5);
        rgb = rgb.map((value, channel) => value + colour[channel]);
        alpha += 1;
      }
    }
    const offset = py * (size * 4 + 1) + 1 + px * 4;
    if (alpha > 0) {
      for (let channel = 0; channel < 3; channel += 1) raw[offset + channel] = Math.round((rgb[channel] / alpha) * 255);
    }
    raw[offset + 3] = Math.round((alpha / (samples * samples)) * 255);
  }
}

const crcTable = Array.from({length: 256}, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8; // bit depth
header[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, {level: 9})),
  chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync(path.dirname(out), {recursive: true});
writeFileSync(out, png);
console.log(`Wrote ${out} (${size}×${size})`);
