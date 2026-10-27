import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {missingFiles, useProject} from "@/lib/project/store";
import type {Point} from "@/lib/flow/layout";

// Node positions the author placed, kept per project in
// <project>/.prismatix-studio/flow.json (Studio metadata, safe to delete).
// Screen flow keeps its own in gameflow.json the same way.

interface FlowFile {
  format: "PrismatiXStudioFlow";
  version: 1;
  positions: Record<string, Point>;
  [key: string]: unknown;
}

export function flowFilePath(root: string, file = "flow.json"): string {
  return `${root}/.prismatix-studio/${file}`;
}

const viewports = new Map<string, {x: number; y: number; zoom: number}>();

/** The viewport last seen for this project in this session. */
export const sessionViewport = {
  get: (root: string) => viewports.get(root),
  set: (root: string, viewport: {x: number; y: number; zoom: number}) => viewports.set(root, viewport),
};

interface SaveOptions {
  /** Write now instead of after the drag settles. */
  immediate?: boolean;
  /** False for positions the canvas adjusts by itself (not an undo step). */
  history?: boolean;
}

interface Pending {
  path: string;
  text: string;
  history: boolean;
}

function parsePositions(text: string | null): {positions: Map<string, Point>; extra: Record<string, unknown>} {
  let file: FlowFile | null = null;
  try {
    if (text) file = JSON.parse(text) as FlowFile;
  } catch {
    file = null;
  }
  const positions = new Map<string, Point>();
  if (file && typeof file.positions === "object" && file.positions) {
    for (const [key, value] of Object.entries(file.positions))
      if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) positions.set(key, {x: value.x, y: value.y});
  }
  const {format: _format, version: _version, positions: _positions, ...rest} = file ?? ({} as Partial<FlowFile>);
  return {positions, extra: rest};
}

export function useSavedPositions(root: string | null, file = "flow.json"): {
  ready: boolean;
  positions: Map<string, Point>;
  save(positions: ReadonlyMap<string, Point>, options?: SaveOptions): void;
} {
  const [state, setState] = useState<{ready: boolean; positions: Map<string, Point>}>({ready: false, positions: new Map()});
  const extra = useRef<Record<string, unknown>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Pending | null>(null);
  // The text this hook last wrote; any other text of the file (undo, an outside edit) is taken in.
  const written = useRef<string | null>(null);
  const path = root ? flowFilePath(root, file) : null;
  const text = useProject((project) => (path ? project.documents[path]?.text : undefined));

  useEffect(() => {
    if (!root || !path) return;
    let cancelled = false;
    setState({ready: false, positions: new Map()});
    (async () => {
      // Through the store, so the edit history knows the text a move replaces.
      const loaded = await useProject.getState().loadText(path).catch(() => {
        missingFiles.add(path);
        return null;
      });
      if (cancelled) return;
      const parsed = parsePositions(loaded);
      extra.current = parsed.extra;
      written.current = loaded;
      setState({ready: true, positions: parsed.positions});
    })();
    return () => {
      cancelled = true;
    };
  }, [root, path]);

  useEffect(() => {
    if (text === undefined || text === written.current || pending.current) return;
    written.current = text;
    const parsed = parsePositions(text);
    extra.current = parsed.extra;
    setState((current) => (current.ready ? {ready: true, positions: parsed.positions} : current));
  }, [text]);

  const save = useCallback((positions: ReadonlyMap<string, Point>, options: SaveOptions = {}) => {
    if (!root) return;
    setState((current) => ({...current, positions: new Map(positions)}));
    const contents: FlowFile = {
      format: "PrismatiXStudioFlow",
      version: 1,
      ...extra.current,
      positions: Object.fromEntries([...positions].map(([key, point]) => [key, {x: Math.round(point.x), y: Math.round(point.y)}])),
    };
    const next = `${JSON.stringify(contents, null, 2)}\n`;
    pending.current = {path: flowFilePath(root, file), text: next, history: options.history !== false || pending.current?.history === true};
    written.current = next;
    clearTimeout(timer.current);
    if (options.immediate) flushPending(pending);
    else timer.current = setTimeout(flushPending, 400, pending);
  }, [root, file]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    flushPending(pending);
  }, []);
  return useMemo(() => ({...state, save}), [state, save]);
}

function flushPending(pending: {current: Pending | null}) {
  const write = pending.current;
  pending.current = null;
  // Through the store so the write is not mistaken for an outside change.
  if (write) useProject.getState().setText(write.path, write.text, {history: write.history});
}
