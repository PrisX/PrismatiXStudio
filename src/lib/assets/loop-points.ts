import {audioBytes, readAudioLoopPoints} from "../story/sdk/audio-loop-points.js";

// A music file's own loop points, read by the Authoring SDK's
// readAudioLoopPoints (the Player's AudioEngineMusic ResolveLoop and loop
// tags): LOOPSTART with LOOPEND or LOOPLENGTH comments in Ogg Vorbis, Opus
// and FLAC, else the first forward loop of a WAV smpl chunk. No React and no
// host: the loop editor passes the bytes it already fetched; node tests run it.

export interface FileLoopPoints {
  /** Samples per second the points count in (48000 for Opus). */
  sampleRate?: number;
  /** Where each repeat begins, in sample frames; undefined: the file carries none. */
  start?: number;
  /** Where each repeat ends (exclusive); undefined: the end of the file. */
  end?: number;
  /** The file carries loop points (comments or a smpl loop). */
  carries: boolean;
}

export async function fileLoopPoints(bytes: Uint8Array): Promise<FileLoopPoints> {
  const points = await readAudioLoopPoints(audioBytes(bytes));
  return {
    ...(points.sampleRate === undefined ? {} : {sampleRate: points.sampleRate}),
    ...(points.from.start === "file" ? {} : {start: points.start}),
    ...(points.end === null || points.from.end === "file" ? {} : {end: points.end}),
    carries: points.carriesLoopPoints,
  };
}
