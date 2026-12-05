// A music file's own loop points as the engine reads them
// (bridge/audio-loop.ts): Ogg Vorbis, Opus and FLAC comments (samples or
// HH:MM:SS.sss; LOOPLENGTH when there is no LOOPEND), and a WAV smpl loop
// whose end is inclusive.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {parseLoopTag, readLoopTags} from "../../bridge/audio-loop.ts";

const u32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
};
const comments = (list: string[]) => Buffer.concat([u32(6), Buffer.from("vendor"), u32(list.length),
  ...list.flatMap((item) => [u32(Buffer.byteLength(item)), Buffer.from(item)])]);

/** One Ogg page holding the given packets (each under 255 × 255 bytes). */
function oggPage(packets: Buffer[]): Buffer {
  const table: number[] = [];
  for (const packet of packets) {
    let left = packet.length;
    while (left >= 255) {
      table.push(255);
      left -= 255;
    }
    table.push(left);
  }
  const header = Buffer.alloc(27);
  header.write("OggS", 0, "latin1");
  header[26] = table.length;
  return Buffer.concat([header, Buffer.from(table), ...packets]);
}

function vorbisFile(rate: number, list: string[]): Buffer {
  const id = Buffer.alloc(30);
  id[0] = 1;
  id.write("vorbis", 1, "latin1");
  id.writeUInt32LE(rate, 12);
  const comment = Buffer.concat([Buffer.from([3]), Buffer.from("vorbis", "latin1"), comments(list), Buffer.from([1])]);
  return Buffer.concat([oggPage([id]), oggPage([comment])]);
}

function opusFile(list: string[]): Buffer {
  const head = Buffer.alloc(19);
  head.write("OpusHead", 0, "latin1");
  return Buffer.concat([oggPage([head]), oggPage([Buffer.concat([Buffer.from("OpusTags", "latin1"), comments(list)])])]);
}

function flacFile(rate: number, list: string[]): Buffer {
  const info = Buffer.alloc(34);
  info[10] = (rate >> 12) & 0xff;
  info[11] = (rate >> 4) & 0xff;
  info[12] = (rate & 0x0f) << 4;
  const block = (type: number, data: Buffer, last: boolean) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff]), data]);
  return Buffer.concat([Buffer.from("fLaC", "latin1"), block(0, info, false), block(4, comments(list), true)]);
}

function wavFile(rate: number, loop?: {start: number; end: number; type?: number}): Buffer {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(rate, 4);
  const chunks = [Buffer.concat([Buffer.from("fmt ", "latin1"), u32(16), fmt])];
  if (loop) {
    const smpl = Buffer.alloc(36 + 24);
    smpl.writeUInt32LE(1, 28);
    smpl.writeUInt32LE(loop.type ?? 0, 36 + 4);
    smpl.writeUInt32LE(loop.start, 36 + 8);
    smpl.writeUInt32LE(loop.end, 36 + 12);
    chunks.push(Buffer.concat([Buffer.from("smpl", "latin1"), u32(smpl.length), smpl]));
  }
  chunks.push(Buffer.concat([Buffer.from("data", "latin1"), u32(4), Buffer.alloc(4)]));
  const body = Buffer.concat([Buffer.from("WAVE", "latin1"), ...chunks]);
  return Buffer.concat([Buffer.from("RIFF", "latin1"), u32(body.length), body]);
}

test("loop points from Ogg, Opus and FLAC comments and a WAV smpl loop, as the engine reads them", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "px-loop-"));
  try {
    const write = (name: string, bytes: Buffer) => {
      const file = path.join(folder, name);
      writeFileSync(file, bytes);
      return file;
    };
    assert.deepEqual(await readLoopTags(write("a.ogg", vorbisFile(44100, ["TITLE=x", "LOOPSTART=441000", "LOOPLENGTH=882000"]))),
      {format: "ogg", sampleRate: 44100, start: 441000, end: 1323000, source: "comments"});
    assert.deepEqual(await readLoopTags(write("b.opus", opusFile(["loopstart=00:00:10.5", "LOOPEND=960000"]))),
      {format: "opus", sampleRate: 48000, start: 504000, end: 960000, source: "comments"});
    assert.deepEqual(await readLoopTags(write("c.flac", flacFile(48000, ["LOOPSTART=1000", "LOOPEND=2000"]))),
      {format: "flac", sampleRate: 48000, start: 1000, end: 2000, source: "comments"});
    // The smpl end is the last sample played: one past it here.
    assert.deepEqual(await readLoopTags(write("d.wav", wavFile(22050, {start: 10, end: 49}))), {format: "wav", sampleRate: 22050, start: 10, end: 50, source: "smpl"});
    // Only forward loops count.
    assert.deepEqual(await readLoopTags(write("e.wav", wavFile(22050, {start: 10, end: 49, type: 1}))), {format: "wav", sampleRate: 22050, source: null});
    assert.deepEqual(await readLoopTags(write("f.ogg", vorbisFile(44100, ["TITLE=x"]))), {format: "ogg", sampleRate: 44100, source: null});
  } finally {
    rmSync(folder, {recursive: true, force: true});
  }
  assert.equal(parseLoopTag("1:02.5", 1000), 62500);
  assert.equal(parseLoopTag("abc", 1000), undefined);
});
