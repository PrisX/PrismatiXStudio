// Hand-made zips for the restore tests (not a test file itself): entries with
// any name bytes, flags, declared sizes, shared data, so a restore can be fed
// what real tools and hostile files produce.
import {crc32, deflateRawSync} from "node:zlib";
import {writeFileSync} from "node:fs";

export interface CraftEntry {
  name: string | Buffer;
  data?: Buffer;
  deflate?: boolean;
  /** false: the name is not flagged UTF-8 (bit 11 clear). */
  utf8?: boolean;
  /** The size the directory claims, when it should differ from the data's. */
  declaredSize?: number;
  /** Shares the data of the entry at this index (overlapping entries). */
  reuse?: number;
}

export function craft(file: string, entries: CraftEntry[]): void {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  const placed: {at: number; comp: number; crc: number; size: number; method: number}[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.isBuffer(entry.name) ? entry.name : Buffer.from(entry.name, "utf8");
    const flags = entry.utf8 === false ? 0 : 0x0800;
    if (entry.reuse !== undefined) {
      placed.push({...placed[entry.reuse]!});
    } else {
      const data = entry.data ?? Buffer.alloc(0);
      const comp = entry.deflate ? deflateRawSync(data) : data;
      const method = entry.deflate ? 8 : 0;
      const crc = crc32(data) >>> 0;
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(flags, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(comp.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(name.length, 26);
      parts.push(header, name, comp);
      placed.push({at: offset, comp: comp.length, crc, size: data.length, method});
      offset += 30 + name.length + comp.length;
    }
    const at = placed[placed.length - 1]!;
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(flags, 8);
    record.writeUInt16LE(at.method, 10);
    record.writeUInt32LE(at.crc, 16);
    record.writeUInt32LE(at.comp, 20);
    record.writeUInt32LE(entry.declaredSize ?? at.size, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(at.at, 42);
    central.push(record, name);
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(file, Buffer.concat([...parts, directory, end]));
}
