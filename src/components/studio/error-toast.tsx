import {ChevronRight} from "lucide-react";
import {toast, type ExternalToast} from "sonner";
import {t, useLocale} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {errorLine, rawText} from "@/lib/error-wording";
import {withDetails} from "@/lib/messages-log";
import {isUntrustedError, showRestricted} from "@/lib/project/trust";

// Error toasts say what went wrong in the author's language; the system's or
// engine's own text (often English, often technical) is one click away.

function RawDetails({text}: {text: string}) {
  return (
    <details className="group mt-0.5">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
        {t(appBasics, "messages.details")}
      </summary>
      <pre className="selectable mt-1 max-h-32 overflow-auto font-mono text-xs whitespace-pre-wrap text-muted-foreground">{text}</pre>
    </details>
  );
}

/** The short line for an error, in the author's language (lib/error-wording.ts). */
export function errorText(error: unknown): string {
  return errorLine(error, useLocale.getState().locale);
}

/**
 * An error toast: `title` (or, without one, the short line for the error)
 * and the raw text behind "Details".
 */
export function showError(title: string | null, error: unknown, options: ExternalToast = {}) {
  // The project is not trusted: not a failure. The same calm line as any blocked action, with "Trust this project".
  if (isUntrustedError(error)) return showRestricted();
  const raw = rawText(error);
  const line = title ?? errorText(error);
  withDetails(raw && raw !== line ? raw : undefined);
  return toast.error(line, {...options, description: raw && raw !== line ? <RawDetails text={raw} /> : options.description});
}
