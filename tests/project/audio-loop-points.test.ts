// A music file's own loop points as the engine reads them (the SDK's
// readAudioLoopPoints, through src/lib/assets/loop-points.ts): Ogg Vorbis,
// Opus and FLAC comments (samples or HH:MM:SS.sss; LOOPLENGTH when there is
// no LOOPEND), and a WAV smpl loop whose end is inclusive.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {fileLoopPoints} from "../../src/lib/assets/loop-points.ts";
import {parseAudioLoopTag} from "../../src/lib/story/sdk/audio-loop-points.js";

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
  const read = (bytes: Buffer) => fileLoopPoints(new Uint8Array(bytes));
  assert.deepEqual(await read(vorbisFile(44100, ["TITLE=x", "LOOPSTART=441000", "LOOPLENGTH=882000"])),
    {sampleRate: 44100, start: 441000, end: 1323000, carries: true});
  assert.deepEqual(await read(opusFile(["loopstart=00:00:10.5", "LOOPEND=960000"])),
    {sampleRate: 48000, start: 504000, end: 960000, carries: true});
  assert.deepEqual(await read(flacFile(48000, ["LOOPSTART=1000", "LOOPEND=2000"])),
    {sampleRate: 48000, start: 1000, end: 2000, carries: true});
  // The smpl end is the last sample played: one past it here.
  assert.deepEqual(await read(wavFile(22050, {start: 10, end: 49})), {sampleRate: 22050, start: 10, end: 50, carries: true});
  // Only a forward loop is played; a file with another kind still carries one, which transcoding keeps.
  assert.deepEqual(await read(wavFile(22050, {start: 10, end: 49, type: 1})), {sampleRate: 22050, carries: true});
  assert.deepEqual(await read(vorbisFile(44100, ["TITLE=x"])), {sampleRate: 44100, carries: false});
  assert.equal(parseAudioLoopTag("1:02.5", 1000), 62500);
  assert.equal(parseAudioLoopTag("abc", 1000), undefined);
});
