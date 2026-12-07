import {useEffect, useMemo} from "react";
import {Code2, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useDocument, useProject} from "@/lib/project/store";
import {CodeEditor, type EditorDiagnostic} from "@/components/studio/code-editor";
import {IconButton} from "@/components/studio/primitives";

// 原始碼 beside the canvas: the screen's TSX, in step both ways. Selecting a
// control shows its element; moving the cursor in the code selects the
// control there. A hand-written screen is edited here directly (the canvas
// follows once it compiles); a Studio layout's TSX is generated from the
// layout, so it is shown read-only.

export function ScreenSource({path, generated, goto, diagnostics, onCursorLine, onClose}: {
  path: string;
  /** The TSX is generated from a Studio layout: read-only. */
  generated: boolean;
  goto: {line: number; nonce: number; focus?: boolean} | null;
  diagnostics: readonly EditorDiagnostic[];
  onCursorLine(line: number): void;
  onClose(): void;
}) {
  const t = useT(screens);
  const document = useDocument(path);
  useEffect(() => {
    if (!document) void useProject.getState().loadText(path).catch(() => undefined);
  }, [path, document]);
  const root = useProject((state) => state.root) ?? "";
  const name = useMemo(() => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path), [path, root]);
  return (
    <section aria-label={t("source.title")} className="flex min-h-0 w-[min(42rem,46%)] shrink-0 flex-col border-l border-edge bg-background" data-testid="screen-source">
      <header className="hairline-b flex h-9 shrink-0 items-center gap-2 px-2">
        <Code2 className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-sm font-medium text-foreground">{t("source.title")}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={path}>{name}</span>
        <IconButton icon={X} label={t("source.close")} onClick={onClose} />
      </header>
      {generated && <p className="hairline-b px-3 py-1.5 text-sm text-muted-foreground">{t("source.generated")}</p>}
      {document ? (
        <CodeEditor
          value={document.text}
          language="tsx"
          wrap
          readOnly={generated}
          goto={goto}
          diagnostics={diagnostics}
          onCursorLine={onCursorLine}
          onChange={generated ? undefined : (text) => useProject.getState().setText(path, text)}
          className="min-h-0 flex-1"
          ariaLabel={name}
        />
      ) : <div className="flex-1" />}
    </section>
  );
}
