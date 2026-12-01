import * as React from "react";
import {cn} from "@/lib/utils";
import {classifyLink, renderMarkdown, type LinkTarget} from "@/lib/project-settings/docs";

// Rendered Markdown in the Studio's dark typography: comfortable measure,
// mono code on recessed wells, hairline tables. Links are handed to the
// caller so docs can open inside the reader.

const proseCss = `
.px-prose { color: var(--foreground); font-size: var(--text-base); line-height: 1.72; max-width: 46rem; }
.px-prose > *:first-child { margin-top: 0; }
.px-prose h1, .px-prose h2, .px-prose h3, .px-prose h4 { position: relative; color: var(--foreground); font-weight: 600; line-height: 1.3; scroll-margin-top: 16px; }
.px-prose h1 { font-size: 1.6rem; letter-spacing: -0.01em; margin: 0 0 1.1rem; }
.px-prose h2 { font-size: 1.18rem; margin: 2.4rem 0 0.8rem; padding-top: 1.2rem; border-top: 1px solid var(--border); }
.px-prose h3 { font-size: 1rem; margin: 1.8rem 0 0.6rem; }
.px-prose h4 { font-size: 0.9rem; margin: 1.4rem 0 0.5rem; color: var(--muted-foreground); }
.px-prose .px-anchor { position: absolute; left: -1.1em; width: 1em; color: var(--faint-foreground); opacity: 0; text-decoration: none; font-weight: 400; transition: opacity 150ms; }
.px-prose h1:hover .px-anchor, .px-prose h2:hover .px-anchor, .px-prose h3:hover .px-anchor, .px-prose h4:hover .px-anchor { opacity: 1; }
.px-prose p { margin: 0 0 0.95rem; color: oklch(0.88 0 0); }
.px-prose a { color: var(--blue); text-decoration: none; border-bottom: 1px solid rgb(82 168 255 / 0.35); transition: border-color 150ms; }
.px-prose a:hover { border-bottom-color: var(--blue); }
.px-prose strong { color: var(--foreground); font-weight: 600; }
.px-prose ul, .px-prose ol { margin: 0 0 1rem; padding-left: 1.35rem; color: oklch(0.88 0 0); }
.px-prose ul { list-style: disc; } .px-prose ol { list-style: decimal; }
.px-prose li { margin: 0.25rem 0; } .px-prose li::marker { color: var(--faint-foreground); }
.px-prose li > p { margin-bottom: 0.4rem; }
.px-prose code { font-family: "Geist Mono Variable", "Cascadia Mono", Consolas, "Microsoft JhengHei UI", monospace; font-size: 0.86em; padding: 0.1em 0.35em; border-radius: 4px; background: oklch(1 0 0 / 0.07); color: oklch(0.9 0.04 165); }
.px-prose pre { position: relative; margin: 0 0 1.1rem; padding: 0.85rem 1rem; border-radius: 8px; background: var(--well); border: 1px solid oklch(1 0 0 / 0.06); overflow-x: auto; line-height: 1.6; }
.px-prose pre code { padding: 0; background: none; color: oklch(0.9 0.01 285); font-size: var(--text-xs); }
.px-prose pre[data-lang]:not([data-lang=""])::after { content: attr(data-lang); position: absolute; top: 6px; right: 10px; font-size: var(--text-meta); color: var(--faint-foreground); text-transform: uppercase; letter-spacing: 0.06em; }
.px-prose blockquote { margin: 0 0 1rem; padding: 0.2rem 0 0.2rem 0.9rem; border-left: 2px solid rgb(82 168 255 / 0.5); color: var(--muted-foreground); }
.px-prose table { width: 100%; margin: 0 0 1.1rem; border-collapse: collapse; font-size: var(--text-xs); display: block; overflow-x: auto; }
.px-prose th, .px-prose td { padding: 0.45rem 0.7rem; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
.px-prose th { color: var(--muted-foreground); font-weight: 500; font-size: var(--text-xs); border-bottom-color: oklch(1 0 0 / 0.14); }
.px-prose hr { border: none; border-top: 1px solid var(--border); margin: 2rem 0; }
.px-prose img { max-width: 100%; border-radius: 6px; }
.px-prose mark { background: oklch(0.83 0.13 80 / 0.28); color: var(--foreground); border-radius: 2px; }
.px-prose mark.px-current { background: rgb(82 168 255 / 0.45); }
`;

export function ProseStyles() {
  return <style>{proseCss}</style>;
}

const noRoots: readonly string[] = [];

export const Markdown = React.forwardRef<HTMLDivElement, {
  source: string;
  path: string;
  /** Folders documents live in (the project, the engine): links and images stay inside the one holding `path`. */
  roots?: readonly (string | null | undefined)[];
  onLink?(target: LinkTarget): void;
  className?: string;
}>(function Markdown({source, path, roots = noRoots, onLink, className}, ref) {
  const html = React.useMemo(() => renderMarkdown(source, path, roots), [source, path, roots]);
  return (
    <>
      <ProseStyles />
      <div
        ref={ref}
        className={cn("px-prose selectable", className)}
        onClick={(event) => {
          const anchor = (event.target as HTMLElement).closest("a");
          if (!anchor) return;
          const href = anchor.getAttribute("href");
          if (!href) return;
          event.preventDefault();
          onLink?.(classifyLink(href, path, roots));
        }}
        dangerouslySetInnerHTML={{__html: html}}
      />
    </>
  );
});
