import {useEffect, useMemo, useRef, useState} from "react";
import {useLocale} from "@/lib/i18n";
import {useProject} from "@/lib/project/store";
import {defaultMock} from "@/lib/screens/mock";
import type {StudioDocument} from "@/lib/screens/model";
import {resolveScene} from "@/lib/screens/resolve";
import {SceneLayer, type RenderContext} from "./render";

/** A screen drawn small, with sample data, for the screens list. */
export function ScreenThumbnail({doc, themeFont, highlight}: {doc: StudioDocument; themeFont?: string; /** A node's name whose box is outlined (a place on the screen). */ highlight?: string}) {
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const mock = useMemo(() => defaultMock(locale), [locale]);
  const scene = useMemo(() => resolveScene(doc, {mock}), [doc, mock]);
  const context: RenderContext = {root, mock, themeFont, hover: null, interaction: "none", design: false, revision};
  const scale = width > 0 ? width / doc.scene.width : 0;
  const marked = useMemo(() => {
    if (!highlight) return null;
    for (const box of scene.boxes) if (box.node.props.name === highlight) return box.rect;
    return null;
  }, [scene, highlight]);
  return (
    <div ref={ref} className="checker relative w-full overflow-hidden" style={{aspectRatio: `${doc.scene.width} / ${doc.scene.height}`}}>
      {scale > 0 && (
        <div className="pointer-events-none absolute top-0 left-0 origin-top-left" style={{width: doc.scene.width, height: doc.scene.height, transform: `scale(${scale})`}}>
          <SceneLayer scene={scene} context={context} />
        </div>
      )}
      {scale > 0 && marked && (
        <div className="pointer-events-none absolute rounded-[3px] border-2 border-blue bg-blue/20 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
          style={{left: marked.x * scale - 2, top: marked.y * scale - 2, width: Math.max(8, marked.w * scale + 4), height: Math.max(8, marked.h * scale + 4)}} />
      )}
    </div>
  );
}
