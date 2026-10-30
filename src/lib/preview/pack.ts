// Gzip for the bytes the engine host keeps between requests (a large
// story's Runtime IR is tens of MB, a tenth of that packed). Written a slice
// at a time so a host that packs while idle still answers between slices.
// Pure: Compression Streams exist in workers, pages and Node.

const slice = 1 << 20;

export function canPack(): boolean {
  return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
}

async function run(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  // Read while writing: a stream holds only so much before a write waits.
  const output = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  try {
    for (let offset = 0; offset < bytes.length; offset += slice) await writer.write(bytes.subarray(offset, offset + slice) as Uint8Array<ArrayBuffer>);
    await writer.close();
  } catch (error) {
    // Let the read settle too: its failure is this one.
    await output.catch(() => undefined);
    throw error;
  }
  return new Uint8Array(await output);
}

export function pack(bytes: Uint8Array): Promise<Uint8Array> {
  return run(bytes, new CompressionStream("gzip"));
}

export function unpack(bytes: Uint8Array): Promise<Uint8Array> {
  return run(bytes, new DecompressionStream("gzip"));
}
