import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import type {Point} from "@/lib/flow/layout";

// Node positions the author placed, kept per project in
// <project>/.prismatix-studio/flow.json (Studio metadata, safe to delete).

interface FlowFile {
  format: "PrismatiXStudioFlow";
  version: 1;
  positions: Record<string, Point>;
  [key: string]: unknown;
}

export function flowFilePath(root: string): string {
  return `${root}/.prismatix-studio/flow.json`;
}

const viewports = new Map<string, {x: number; y: number; zoom: number}>();

/** The viewport last seen for this project in this session. */
export const sessionViewport = {
  get: (root: string) => viewports.get(root),
  set: (root: string, viewport: {x: number; y: number; zoom: number}) => viewports.set(root, viewport),
};

export function useSavedPositions(root: string | null): {
  ready: boolean;
  positions: Map<string, Point>;
  save(positions: ReadonlyMap<string, Point>): void;
} {
  const [state, setState] = useState<{ready: boolean; positions: Map<string, Point>}>({ready: false, positions: new Map()});
  const extra = useRef<Record<string, unknown>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<{path: string; text: string} | null>(null);

  useEffect(() => {
    if (!root) return;
    let cancelled = false;
    setState({ready: false, positions: new Map()});
    const path = flowFilePath(root);
    (async () => {
      let file: FlowFile | null = null;
      try {
        const existing = useProject.getState().documents[path]?.text;
        const text = existing ?? ((await fs.stat(path)).exists ? await fs.read(path) : null);
        if (text) file = JSON.parse(text) as FlowFile;
      } catch {
        file = null;
      }
      if (cancelled) return;
      const positions = new Map<string, Point>();
      if (file && typeof file.positions === "object" && file.positions) {
        for (const [key, value] of Object.entries(file.positions))
          if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) positions.set(key, {x: value.x, y: value.y});
      }
      const {format: _format, version: _version, positions: _positions, ...rest} = file ?? ({} as Partial<FlowFile>);
      extra.current = rest;
      setState({ready: true, positions});
    })();
    return () => {
      cancelled = true;
    };
  }, [root]);

  const save = useCallback((positions: ReadonlyMap<string, Point>) => {
    if (!root) return;
    setState((current) => ({...current, positions: new Map(positions)}));
    const file: FlowFile = {
      format: "PrismatiXStudioFlow",
      version: 1,
      ...extra.current,
      positions: Object.fromEntries([...positions].map(([key, point]) => [key, {x: Math.round(point.x), y: Math.round(point.y)}])),
    };
    pending.current = {path: flowFilePath(root), text: `${JSON.stringify(file, null, 2)}\n`};
    clearTimeout(timer.current);
    timer.current = setTimeout(flushPending, 400, pending);
  }, [root]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    flushPending(pending);
  }, []);
  return useMemo(() => ({...state, save}), [state, save]);
}

function flushPending(pending: {current: {path: string; text: string} | null}) {
  const write = pending.current;
  pending.current = null;
  // Through the store so the write is not mistaken for an outside change.
  if (write) useProject.getState().setText(write.path, write.text);
}
