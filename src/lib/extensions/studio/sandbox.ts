import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {frameGuard} from "./frame-guard";
import type {StudioPermission} from "@/lib/extensions/manifest";
import {hostCall, StudioCallError} from "./calls";
import type {ImportSource} from "./import-plan.ts";
import type {Locale} from "../../i18n/locale.ts";

// One sandboxed frame running an extension's Studio side.
//
// The frame is `sandbox="allow-scripts"` without `allow-same-origin`, so it
// has an opaque origin: it cannot reach Studio's DOM, storage or the bridge.
// Its CSP (`default-src 'none'`) leaves it no network. Studio reads the
// entry's text through the bridge and posts it in; the bootstrap imports it
// from a blob: URL and calls `activate(studio)`. Everything else crosses one
// MessageChannel, typed below, and the host checks every file call against
// the manifest's permissions (calls.ts). While an importer plans, it may also
// read the files the user picked for it, and only those.

export const sandboxPolicy =
  "default-src 'none'; script-src blob: 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:";

export type Theme = "light" | "dark";
export type {Locale};

export interface Registrations {
  inspectors: string[];
  parameterOptions: string[];
  importers: string[];
}

export type {ImportSource};

export interface OptionItem {
  value: string;
  label?: string;
}

/** Messages from Studio to the frame. */
type ToFrame =
  | {type: "load"; source: string; version: string; locale: Locale; theme: Theme}
  | {type: "request"; id: number; action: "invoke"; provider: string; parameters: Record<string, unknown>; locale: Locale}
  | {type: "request"; id: number; action: "mount"; assetType: string; asset: {path: string; name: string}; locale: Locale; theme: Theme}
  | {type: "request"; id: number; action: "unmount"}
  | {type: "request"; id: number; action: "import"; importer: string; source: {name: string; files: {path: string; size: number}[]}; locale: Locale}
  | {type: "theme"; theme: Theme}
  | {type: "result"; id: number; value?: unknown; error?: string};

type Request = Extract<ToFrame, {type: "request"}>;
/** A request before it gets its id. */
type RequestBody = Request extends infer R ? R extends Request ? Omit<R, "id"> : never : never;

/** Messages from the frame to Studio. */
type FromFrame =
  | {type: "ready"; inspectors: string[]; parameterOptions: string[]; importers: string[]}
  | {type: "loadError"; message: string}
  | {type: "error"; message: string}
  | {type: "call"; id: number; method: string; params: unknown}
  | {type: "response"; id: number; value?: unknown; error?: string};

/**
 * The frame's side, serialized into its srcdoc with Function.toString: it
 * must not refer to anything outside itself. `__prismatixImport` comes from
 * a separate inline script so no bundler rewrites the dynamic import.
 */
function sandboxMain() {
  type Message = Record<string, any>;
  let port: MessagePort | null = null;
  let nextCall = 1;
  const pending = new Map<number, {resolve(value: unknown): void; reject(error: Error): void}>();
  const inspectors = new Map<string, {mount(element: HTMLElement, ctx: unknown): unknown; unmount?(): unknown}>();
  const providers = new Map<string, (ctx: unknown) => unknown>();
  const importers = new Map<string, (ctx: unknown) => unknown>();
  const themeListeners = new Set<(theme: string) => void>();
  const state = {theme: "dark", locale: "en", version: "0.0.0"};
  let mounted: {unmount?(): unknown} | null = null;
  const root = document.getElementById("root") as HTMLElement;

  const text = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const post = (message: Message, transfer: Transferable[] = []) => port?.postMessage(message, transfer);
  const report = (error: unknown) => post({type: "error", message: text(error)});
  window.addEventListener("error", (event) => report(event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => report(event.reason));

  const applyTheme = () => {
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.style.colorScheme = state.theme;
  };
  const call = (method: string, params: Message, transfer: Transferable[] = []) => new Promise<unknown>((resolve, reject) => {
    const id = nextCall++;
    pending.set(id, {resolve, reject});
    post({type: "call", id, method, params}, transfer);
  });
  const bytesOf = (data: unknown): ArrayBuffer | null => {
    if (data instanceof ArrayBuffer) return data.slice(0);
    if (ArrayBuffer.isView(data)) return (data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength);
    return null;
  };
  const project = Object.freeze({
    readFile: (path: string) => call("project.readFile", {path}).then((value) => new Uint8Array(value as ArrayBuffer)),
    readText: (path: string) => call("project.readText", {path}) as Promise<string>,
    list: (dir?: string) => call("project.list", {path: dir ?? ""}),
    writeFile: (path: string, data: unknown) => {
      if (typeof data === "string") return call("project.writeFile", {path, text: data}).then(() => undefined);
      const bytes = bytesOf(data);
      if (!bytes) return Promise.reject(new TypeError("writeFile takes a string, an ArrayBuffer or a typed array"));
      return call("project.writeFile", {path, bytes}, [bytes]).then(() => undefined);
    },
  });
  const studio = Object.freeze({
    get version() {
      return state.version;
    },
    inspectors: Object.freeze({
      register(assetType: unknown, inspector: any) {
        if (typeof assetType !== "string" || !inspector || typeof inspector.mount !== "function")
          throw new TypeError("studio.inspectors.register(assetType, {mount(element, ctx)}) takes an asset type and an inspector");
        inspectors.set(assetType, inspector);
        return {dispose: () => void inspectors.delete(assetType)};
      },
    }),
    parameterOptions: Object.freeze({
      register(id: unknown, provider: unknown) {
        if (typeof id !== "string" || typeof provider !== "function")
          throw new TypeError("studio.parameterOptions.register(id, provider) takes an id and a function");
        providers.set(id, provider as (ctx: unknown) => unknown);
        return {dispose: () => void providers.delete(id)};
      },
    }),
    importers: Object.freeze({
      register(id: unknown, importer: unknown) {
        if (typeof id !== "string" || typeof importer !== "function")
          throw new TypeError("studio.importers.register(id, importer) takes an id and a function");
        importers.set(id, importer as (ctx: unknown) => unknown);
        return {dispose: () => void importers.delete(id)};
      },
    }),
    project,
  });

  const load = async (message: Message) => {
    state.version = String(message.version);
    state.locale = String(message.locale);
    state.theme = String(message.theme);
    applyTheme();
    const url = URL.createObjectURL(new Blob([String(message.source)], {type: "text/javascript"}));
    try {
      const module = await (window as any).__prismatixImport(url);
      if (typeof module.activate !== "function") throw new Error("The Studio entry does not export activate(studio)");
      await module.activate(studio);
      post({type: "ready", inspectors: [...inspectors.keys()], parameterOptions: [...providers.keys()], importers: [...importers.keys()]});
    } catch (error) {
      post({type: "loadError", message: text(error)});
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const unmount = async () => {
    const current = mounted;
    mounted = null;
    themeListeners.clear();
    if (current?.unmount) await current.unmount();
    root.replaceChildren();
  };

  const request = async (message: Message): Promise<unknown> => {
    if (message.action === "invoke") {
      const provider = providers.get(message.provider);
      if (!provider) throw new Error(`No parameter options provider "${message.provider}" was registered`);
      const ctx = Object.freeze({
        parameters: Object.freeze({...message.parameters}),
        readFile: project.readFile,
        readText: project.readText,
        locale: message.locale,
      });
      const result = await provider(ctx);
      if (!Array.isArray(result)) throw new TypeError("A parameter options provider must return an array of {value, label?}");
      return result.slice(0, 2000).map((item: any) => (item !== null && typeof item === "object"
        ? {value: String(item.value), ...(item.label === undefined || item.label === null ? {} : {label: String(item.label)})}
        : {value: String(item)}));
    }
    if (message.action === "import") {
      const importer = importers.get(message.importer);
      if (!importer) throw new Error(`No importer "${message.importer}" was registered`);
      const files = Object.freeze((message.source.files as {path: string; size: number}[])
        .map((file) => Object.freeze({path: String(file.path), size: Number(file.size)})));
      const source = Object.freeze({
        name: String(message.source.name),
        files,
        readFile: (path: string) => call("source.readFile", {path}).then((value) => new Uint8Array(value as ArrayBuffer)),
        readText: (path: string) => call("source.readText", {path}) as Promise<string>,
      });
      return await importer(Object.freeze({source, project, locale: message.locale}));
    }
    if (message.action === "mount") {
      const inspector = inspectors.get(message.assetType);
      if (!inspector) throw new Error(`No inspector was registered for "${message.assetType}"`);
      await unmount();
      state.theme = String(message.theme);
      state.locale = String(message.locale);
      applyTheme();
      const ctx = Object.freeze({
        asset: Object.freeze({path: String(message.asset.path), name: String(message.asset.name)}),
        readFile: project.readFile,
        readText: project.readText,
        locale: state.locale,
        get theme() {
          return state.theme;
        },
        onThemeChange(listener: (theme: string) => void) {
          themeListeners.add(listener);
          return () => void themeListeners.delete(listener);
        },
      });
      mounted = inspector;
      await inspector.mount(root, ctx);
      return null;
    }
    if (message.action === "unmount") {
      await unmount();
      return null;
    }
    throw new Error(`Unknown request ${message.action}`);
  };

  const receive = async (message: Message) => {
    if (!message || typeof message.type !== "string") return;
    if (message.type === "load") await load(message);
    else if (message.type === "theme") {
      state.theme = String(message.theme);
      applyTheme();
      for (const listener of [...themeListeners]) {
        try {
          listener(state.theme);
        } catch (error) {
          report(error);
        }
      }
    } else if (message.type === "result") {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (typeof message.error === "string") entry.reject(new Error(message.error));
      else entry.resolve(message.value);
    } else if (message.type === "request") {
      try {
        post({type: "response", id: message.id, value: await request(message)});
      } catch (error) {
        post({type: "response", id: message.id, error: text(error)});
      }
    }
  };

  window.addEventListener("message", (event) => {
    if (port || event.source !== window.parent) return;
    const data = event.data as Message | null;
    if (!data || data.type !== "prismatix:connect" || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = (incoming) => void receive(incoming.data as Message);
  });
}

/** The frame's whole document: CSP first, then the bootstrap. */
export function bootstrapDocument(): string {
  const main = `(${sandboxMain.toString()})();`.replace(/<\/script/giu, "<\\/script");
  return [
    "<!doctype html><html><head><meta charset=\"utf-8\">",
    `<meta http-equiv="Content-Security-Policy" content="${sandboxPolicy}">`,
    "<meta name=\"color-scheme\" content=\"light dark\">",
    "<style>html,body{margin:0;padding:0;background:transparent}body{font:12px/1.5 system-ui,sans-serif}</style>",
    "</head><body><div id=\"root\"></div>",
    `<script>${frameGuard}</script>`,
    "<script>window.__prismatixImport=(url)=>import(url);</script>",
    `<script>${main}</script>`,
    "</body></html>",
  ].join("");
}

export interface FrameOptions {
  root: string;
  /** What the manifest's `studio.permissions` allow; checked on every call. */
  permissions: readonly StudioPermission[];
  source: string;
  container: HTMLElement;
  title: string;
  className?: string;
  locale: Locale;
  theme: Theme;
  /** An error the extension threw after it loaded (uncaught, or in a listener). */
  onError(message: string): void;
  afterWrite?(path: string): void;
}

const loadTimeout = 15_000;
const requestTimeout = 10_000;

export class SandboxFrame {
  readonly iframe: HTMLIFrameElement;
  /** Resolves with what `activate` registered; rejects with what it threw. */
  readonly ready: Promise<Registrations>;
  private port: MessagePort | null = null;
  private loads = 0;
  private next = 1;
  private disposed = false;
  private readonly requests = new Map<number, {resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout>}>();
  private settle!: {resolve(value: Registrations): void; reject(error: Error): void};
  /** The files an importer is planning from, readable only while it plans. */
  private source: {base: string; files: Set<string>} | null = null;

  constructor(private readonly options: FrameOptions) {
    this.ready = new Promise<Registrations>((resolve, reject) => {
      this.settle = {resolve, reject};
    });
    // A failed load is reported through `ready`; nobody has to await it.
    this.ready.catch(() => undefined);
    const timer = setTimeout(() => this.fail(new Error(`activate() did not finish within ${loadTimeout / 1000} s`)), loadTimeout);
    void this.ready.then(() => clearTimeout(timer), () => clearTimeout(timer));

    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    iframe.setAttribute("title", options.title);
    if (options.className) iframe.className = options.className;
    iframe.addEventListener("load", () => this.connect());
    iframe.srcdoc = bootstrapDocument();
    this.iframe = iframe;
    options.container.appendChild(iframe);
  }

  private connect() {
    this.loads += 1;
    // The bootstrap loads once; a second load means the extension navigated its frame away.
    if (this.loads > 1) {
      this.fail(new Error("The extension navigated its frame away from Studio's sandbox"));
      this.dispose();
      return;
    }
    const channel = new MessageChannel();
    this.port = channel.port1;
    channel.port1.onmessage = (event: MessageEvent<FromFrame>) => void this.receive(event.data);
    this.iframe.contentWindow?.postMessage({type: "prismatix:connect"}, "*", [channel.port2]);
    this.send({type: "load", source: this.options.source, version: __STUDIO_VERSION__, locale: this.options.locale, theme: this.options.theme});
  }

  private send(message: ToFrame, transfer: Transferable[] = []) {
    if (!this.disposed) this.port?.postMessage(message, transfer);
  }

  private fail(error: Error) {
    this.settle.reject(error);
  }

  private async receive(message: FromFrame) {
    if (this.disposed || !message || typeof message !== "object") return;
    switch (message.type) {
      case "ready":
        this.settle.resolve({
          inspectors: Array.isArray(message.inspectors) ? message.inspectors.map(String) : [],
          parameterOptions: Array.isArray(message.parameterOptions) ? message.parameterOptions.map(String) : [],
          importers: Array.isArray(message.importers) ? message.importers.map(String) : [],
        });
        return;
      case "loadError":
        this.fail(new Error(String(message.message)));
        return;
      case "error":
        this.options.onError(String(message.message));
        return;
      case "response": {
        const entry = this.requests.get(message.id);
        if (!entry) return;
        this.requests.delete(message.id);
        clearTimeout(entry.timer);
        if (typeof message.error === "string") entry.reject(new Error(message.error));
        else entry.resolve(message.value);
        return;
      }
      case "call": {
        const id = Number(message.id);
        try {
          const method = String(message.method);
          const result = method.startsWith("source.") ? await this.sourceCall(method, message.params)
            : await hostCall(this.options.root, this.options.permissions, method, message.params, {afterWrite: this.options.afterWrite, extensions: useProject.getState().manifest?.extensions ?? []});
          this.send({type: "result", id, value: result.value}, result.transfer);
        } catch (error) {
          this.send({type: "result", id, error: (error as Error).message});
        }
        return;
      }
    }
  }

  private request<T>(message: RequestBody, timeout = requestTimeout): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("The extension's frame is closed"));
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(id);
        reject(new Error(`The extension did not answer within ${timeout / 1000} s`));
      }, timeout);
      this.requests.set(id, {resolve: resolve as (value: unknown) => void, reject, timer});
      this.send({...message, id} as ToFrame);
    });
  }

  async invoke(provider: string, parameters: Record<string, unknown>, locale: Locale): Promise<OptionItem[]> {
    await this.ready;
    const value = await this.request<unknown>({type: "request", action: "invoke", provider, parameters, locale});
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is OptionItem => item !== null && typeof item === "object" && typeof (item as OptionItem).value === "string");
  }

  /** A picked file an importer asks for: one of the listed files, while it plans. */
  private async sourceCall(method: string, params: unknown) {
    const source = this.source;
    if (!source) throw new StudioCallError("The picked files can only be read while the importer plans");
    const path = params !== null && typeof params === "object" ? (params as Record<string, unknown>).path : undefined;
    if (typeof path !== "string" || !source.files.has(path)) throw new StudioCallError(`"${String(path)}" is not one of the picked files`);
    const absolute = `${source.base}/${path}`;
    if (method === "source.readText") return {value: await fs.read(absolute).catch(() => Promise.reject(new StudioCallError(`Could not read ${path}`)))};
    if (method === "source.readFile") {
      const bytes = await fs.readBytes(absolute).catch(() => Promise.reject(new StudioCallError(`Could not read ${path}`)));
      return {value: bytes, transfer: [bytes]};
    }
    throw new StudioCallError(`Studio has no call named ${method}`);
  }

  /** Asks an importer which picked files to copy where; the caller checks the plan. */
  async planImport(importer: string, source: ImportSource, locale: Locale): Promise<unknown> {
    await this.ready;
    if (this.source) throw new Error("Another import is being planned");
    this.source = {base: source.base.replace(/\/+$/u, ""), files: new Set(source.files.map((file) => file.path))};
    try {
      return await this.request<unknown>({type: "request", action: "import", importer, source: {name: source.name, files: source.files}, locale}, 60_000);
    } finally {
      this.source = null;
    }
  }

  async mount(assetType: string, asset: {path: string; name: string}, locale: Locale, theme: Theme): Promise<void> {
    await this.ready;
    await this.request({type: "request", action: "mount", assetType, asset, locale, theme});
  }

  setTheme(theme: Theme) {
    this.send({type: "theme", theme});
  }

  dispose() {
    if (this.disposed) return;
    if (this.port) void this.request({type: "request", action: "unmount"}, 500).catch(() => undefined);
    this.disposed = true;
    for (const entry of this.requests.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("The extension's frame was closed"));
    }
    this.requests.clear();
    this.fail(new Error("The extension's frame was closed"));
    // Give unmount a moment, then drop the frame.
    const {iframe, port} = this;
    setTimeout(() => {
      port?.close();
      iframe.remove();
    }, 50);
  }
}
