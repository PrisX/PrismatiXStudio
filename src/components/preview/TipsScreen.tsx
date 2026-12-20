import * as React from "react";
import {cn} from "@/lib/utils";
import {itemsOfCategory, pickText, type TipsDocument} from "@/lib/packs/tips";

// The TIPS screen of prisx/tips as the pack lays it out (its ui/Tips.tsx at
// 1920 × 1080, scaled), with the project's entries: the categories down the
// left with their counts, the category's entries, then the entry (title,
// text, picture) or the profile (name, caption, facts, portrait). Game
// drawing: its text is sized from the screen, not the Studio's type scale.

/** The pack's own words on its screen (PrisX/prismatix-extensions tips/main.ts). */
const screenWords: Record<string, {close: string; empty: string}> = {
  "zh-TW": {close: "返回", empty: "選擇左側的項目來閱讀。"},
  "zh-CN": {close: "返回", empty: "选择左侧的项目来阅读。"},
  ja: {close: "戻る", empty: "左の項目を選ぶと読めます。"},
  en: {close: "Back", empty: "Pick an entry on the left to read it."},
};

/** x, y, width, height in the screen's 1920 × 1080 design, as percentages. */
const box = (x: number, y: number, w: number, h: number): React.CSSProperties =>
  ({position: "absolute", left: `${(x / 1920) * 100}%`, top: `${(y / 1080) * 100}%`, width: `${(w / 1920) * 100}%`, height: `${(h / 1080) * 100}%`});
/** A font size of the design (px at 1920 wide), scaled with the frame. */
const size = (px: number): React.CSSProperties => ({fontSize: `calc(${px} / 1920 * var(--frame))`});

/** The TIPS screen with the project's entries, everything shown unlocked; a category's first item is open until another is picked. */
export function TipsScreen({value, language, pictureUrl, background, emptyText}: {
  value: TipsDocument;
  language: string;
  pictureUrl(path: string): string;
  /** A picture of the game behind the screen (its first background), dimmed as in the Player. */
  background?: string;
  emptyText: string;
}) {
  const [category, setCategory] = React.useState(value.categories[0]?.id ?? "");
  const items = itemsOfCategory(value, category);
  const [selected, setSelected] = React.useState<string | null>(null);
  const words = screenWords[language] ?? screenWords[language.split("-")[0] ?? ""] ?? screenWords.en!;
  const shown = items.find((item) => (item.kind === "entry" ? item.entry.id : item.profile.id) === selected) ?? items[0];
  const say = (text: unknown) => pickText(text, language);
  const frame = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(1100);
  React.useLayoutEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const gold = "#e3c47a";
  return (
    <div ref={frame} lang={language} data-testid="tips-preview"
      className="relative mx-auto aspect-video w-full max-w-[1100px] overflow-hidden rounded-lg border border-edge bg-[#0c1016] text-[#ecebe6]"
      style={{["--frame" as string]: `${width}px`}}>
      {background && <img src={background} alt="" className="absolute inset-0 size-full object-cover opacity-25" />}
      <div className="absolute inset-0 bg-[#0c1016]/70" />
      <div style={{...box(96, 50, 400, 60), ...size(40)}} className="font-semibold tracking-[0.18em]">TIPS</div>
      <div style={box(96, 124, 1728, 1)} className="bg-white/15" />
      {/* The categories. */}
      {value.categories.map((item, index) => {
        const count = itemsOfCategory(value, item.id).length;
        return (
          <button key={item.id} type="button" onClick={() => {
            setCategory(item.id);
            setSelected(null);
          }} style={{...box(96, 160 + index * 76, 320, 64), ...size(27)}}
            className={cn("flex items-center px-[2.6%] text-left", item.id === category ? "bg-white/[0.07]" : "")}>
            {item.id === category && <span className="absolute top-[22%] left-0 h-[56%] w-[3px] bg-white" />}
            <span className="min-w-0 flex-1 truncate">{say(item.name)}</span>
            <span className="text-white/60" style={size(22)}>{count} / {count}</span>
          </button>
        );
      })}
      <div style={box(456, 160, 1, 760)} className="bg-white/15" />
      {/* The category's entries. */}
      {items.map((item, index) => {
        const id = item.kind === "entry" ? item.entry.id : item.profile.id;
        const current = shown && (shown.kind === "entry" ? shown.entry.id : shown.profile.id) === id;
        return (
          <button key={id} type="button" onClick={() => setSelected(id)} style={{...box(488, 160 + index * 66, 420, 58), ...size(25)}}
            className={cn("truncate px-[1.6%] text-left", current ? "border border-white/40 bg-white/[0.08]" : "")}>
            {say(item.kind === "entry" ? item.entry.title : item.profile.name)}
          </button>
        );
      })}
      <div style={box(940, 160, 1, 760)} className="bg-white/15" />
      {!shown && <div style={{...box(980, 170, 800, 60), ...size(24)}} className="text-white/60">{items.length === 0 ? emptyText : words.empty}</div>}
      {shown?.kind === "entry" && (
        <>
          <div style={{...box(980, 158, 800, 34), ...size(22), color: gold}}>{say(value.categories.find((item) => item.id === shown.entry.category)?.name)}</div>
          <div style={{...box(980, 200, 840, 60), ...size(46)}} className="font-semibold leading-none">{say(shown.entry.title)}</div>
          <div style={box(980, 272, 844, 1)} className="bg-white/15" />
          <p style={{...box(980, 300, shown.entry.picture ? 400 : 844, 600), ...size(26)}} className="leading-[1.75] whitespace-pre-wrap">{say(shown.entry.text)}</p>
          {shown.entry.picture && <img src={pictureUrl(shown.entry.picture)} alt="" style={box(1412, 306, 412, 310)} className="border border-white/25 object-cover" />}
        </>
      )}
      {shown?.kind === "profile" && (
        <>
          <div style={{...box(980, 158, 560, 34), ...size(22), color: gold}}>{say(value.categories.find((item) => item.id === (shown.profile.category ?? "people"))?.name)}</div>
          <div style={{...box(980, 200, 560, 60), ...size(46)}} className="font-semibold leading-none">{say(shown.profile.name)}</div>
          {shown.profile.caption && <div style={{...box(980, 262, 560, 40), ...size(24)}} className="text-white/60">{say(shown.profile.caption)}</div>}
          <div style={box(980, 306, 480, 1)} className="bg-white/15" />
          <div style={box(980, 330, 440, 600)} className="space-y-[6%]">
            {shown.profile.facts.map((fact) => (
              <div key={fact.id}>
                <div style={{...size(22), color: gold}}>{say(fact.label)}</div>
                <div style={size(25)} className="leading-[1.5] whitespace-pre-wrap">{say(fact.text)}</div>
              </div>
            ))}
          </div>
          {shown.profile.portrait && <img src={pictureUrl(shown.profile.portrait)} alt="" style={box(1440, 150, 420, 780)} className="object-contain object-bottom" />}
        </>
      )}
      <div style={box(96, 960, 1728, 1)} className="bg-white/15" />
      <div style={{...box(1640, 990, 184, 40), ...size(25)}} className="text-right text-white/80">{words.close}</div>
    </div>
  );
}
