import * as React from "react";
import {AlertTriangle, FileCode2, type LucideIcon} from "lucide-react";
import {useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {cn, isImeKey} from "@/lib/utils";
import {inputClass} from "@/components/studio/fields";
import {Button} from "@/components/ui/button";
import {EmptyState} from "@/components/studio/primitives";
import {TextButton} from "@/components/studio/form-bits";
import type {Localized} from "@/lib/packs/declarations";
import {withWords, wordsIn} from "@/lib/packs/tips";
import type {PackDocument} from "@/lib/packs/use-pack-document";

// Fields the pack editors share: words in each of the game's languages, the
// file's state (missing, unreadable, not shipped) and a way to its source.

/** The game's languages (prismatix.json), the first being the default. */
export function useGameLocales(): string[] {
  const locales = useProject((state) => state.locales);
  return locales.length > 0 ? locales : ["zh-TW"];
}

/** A text in each of the game's languages: one field per language, the language's code beside it when there are several. */
export function LocalizedInput({value, onCommit, multiline, placeholder, label}: {
  value: Localized | undefined;
  onCommit(next: Localized): void;
  multiline?: boolean;
  placeholder?: string;
  label: string;
}) {
  const locales = useGameLocales();
  const fallback = locales[0]!;
  return (
    <div className="space-y-1">
      {locales.map((locale) => (
        <div key={locale} className={cn("flex gap-2", multiline ? "items-start" : "items-center")}>
          {locales.length > 1 && <span className="w-12 shrink-0 font-mono text-xs text-faint-foreground" title={locale}>{locale}</span>}
          <WordsInput
            value={wordsIn(value, locale, fallback)}
            multiline={multiline}
            placeholder={placeholder}
            ariaLabel={locales.length > 1 ? `${label} (${locale})` : label}
            onCommit={(words) => onCommit(withWords(value, locale, words, fallback))}
          />
        </div>
      ))}
    </div>
  );
}

function WordsInput({value, onCommit, multiline, placeholder, ariaLabel}: {value: string; onCommit(next: string): void; multiline?: boolean; placeholder?: string; ariaLabel: string}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  if (multiline) {
    return (
      <textarea
        value={draft}
        rows={4}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        className="field min-h-20 w-full resize-y rounded-md px-2 py-1.5 text-sm leading-relaxed text-foreground outline-none placeholder:text-faint-foreground"
      />
    );
  }
  return (
    <input
      value={draft}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (isImeKey(event)) return;
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
      }}
      className={inputClass}
    />
  );
}

/** The data file is missing (create it), unreadable (open its source) or ready; ready shows `children`. */
export function PackDocumentGate<T>({document, file, folder, initial, icon, children}: {
  document: PackDocument<T>;
  file: string;
  folder: string;
  initial: () => T;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  const t = useT(packMessages);
  const [busy, setBusy] = React.useState(false);
  if (document.state === "loading") return <div className="p-6 text-sm text-faint-foreground">…</div>;
  if (document.state === "missing") {
    return (
      <EmptyState icon={icon} title={t("data.missing.title", {file})} description={t("data.missing.body", {folder})} className="py-16">
        <Button size="sm" disabled={busy} onClick={() => {
          setBusy(true);
          void document.create(initial()).finally(() => setBusy(false));
        }}>{t("data.create")}</Button>
      </EmptyState>
    );
  }
  if (document.state === "unreadable") {
    return (
      <EmptyState icon={AlertTriangle} title={t("data.unreadable", {file})} className="py-16">
        <SourceButton path={document.path} />
      </EmptyState>
    );
  }
  return <>{children}</>;
}

/** Ships the folder, or says it is not shipped with a button that adds it. */
export function IncludeNote<T>({document, folder}: {document: PackDocument<T>; folder: string}) {
  const t = useT(packMessages);
  if (document.included) return null;
  return (
    <span className="flex items-center gap-2 text-sm text-warning">
      <AlertTriangle className="size-3.5" />
      {t("data.notIncluded", {folder})}
      <TextButton onClick={() => void document.include()}>{t("data.include")}</TextButton>
    </span>
  );
}

/** Opens the data file in the Story editor's source view (or the workspace that edits it). */
export function SourceButton({path, onOpen}: {path: string; onOpen?: () => void}) {
  const t = useT(packMessages);
  return (
    <TextButton icon={FileCode2} onClick={() => {
      onOpen?.();
      useNav.getState().show({workspace: "project", path});
    }}>{t("data.openSource")}</TextButton>
  );
}
