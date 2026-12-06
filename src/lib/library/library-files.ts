// Reading the library's bundled files (src/lib/library/assets) by the URL the
// build gave each one. A file under Vite's build.assetsInlineLimit (4 KiB by
// default: the provenance notes, most skin pieces) is inlined as a data: URL,
// and the Studio's content security policy does not let the page fetch one
// (connect-src lists no data:), so such a file is decoded here and never
// fetched. Every other URL is the page's own and is fetched.
//
// The page reads them through components/library/assets.ts; the tests that
// make projects with the real engine read them through this too, with URLs
// and a fetch that behave as the installed Studio's do
// (tests/project/new-project-matrix.test.ts).

export interface LibraryFiles {
  /** The library file `key` ("backgrounds/street.jpg"). */
  bytes(key: string): Promise<Uint8Array>;
  /** The library file `key` as UTF-8 text. */
  text(key: string): Promise<string>;
}

/** The bytes a data: URL holds; null for any other URL. */
export function dataUrlBytes(url: string): Uint8Array | null {
  const match = /^data:([^,]*),(.*)$/su.exec(url);
  if (!match) return null;
  if (/;base64$/iu.test(match[1]!)) {
    const binary = atob(match[2]!);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(match[2]!));
}

export function libraryFiles(urlOf: (key: string) => string | undefined, fetchFile: (url: string) => Promise<Response>): LibraryFiles {
  const bytes = async (key: string) => {
    const url = urlOf(key);
    if (!url) throw new Error(`library asset ${key} is missing`);
    const inline = dataUrlBytes(url);
    if (inline) return inline;
    const response = await fetchFile(url);
    if (!response.ok) throw new Error(`library asset ${key} could not be read (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  };
  return {
    bytes,
    text: async (key) => new TextDecoder().decode(await bytes(key)),
  };
}
