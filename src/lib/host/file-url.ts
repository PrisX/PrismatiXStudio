// File URLs served by the bridge (GET /bridge/file), for <img>, <audio>,
// <video>, fonts. A `v=` version lets the browser keep the bytes for good
// (the bridge marks such responses immutable), so it must name the file's own
// state: its time and size (`entryVersion`), never a project-wide counter.

export interface FileUrlEndpoint {
  base: string;
  token: string;
}

export function buildFileUrl(endpoint: FileUrlEndpoint, path: string, version?: number | string): string {
  const v = version === undefined ? "" : `&v=${encodeURIComponent(String(version))}`;
  return `${endpoint.base}/file?token=${endpoint.token}&path=${encodeURIComponent(path)}${v}`;
}

/** A file's version from its file-list entry (time and size, as the bridge's ETag). */
export function entryVersion(entry: {mtime: number; size: number}): string {
  return `${Math.floor(entry.mtime).toString(36)}-${entry.size.toString(36)}`;
}
