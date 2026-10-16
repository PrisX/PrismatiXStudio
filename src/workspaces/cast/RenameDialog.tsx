import * as React from "react";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {inputClass} from "@/components/studio/fields";
import {cn} from "@/lib/utils";

// Renaming something Story refers to: the new name, a check, and whether to
// rewrite the Story lines that use the old one.

export interface RenameRequest {
  title: string;
  description?: string;
  from: string;
  /** Returns an error message for an unusable name. */
  validate(value: string): string | null;
  /** How many Story places use `from`. */
  references: number;
  confirm(to: string, updateStory: boolean): void | Promise<void>;
}

export function RenameDialog({request, onClose}: {request: RenameRequest | null; onClose(): void}) {
  const t = useT(cast);
  const [value, setValue] = React.useState("");
  const [updateStory, setUpdateStory] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (request) {
      setValue(request.from);
      setUpdateStory(true);
    }
  }, [request]);
  const error = request && value !== request.from ? request.validate(value) : null;
  const submit = async () => {
    if (!request || error || value === request.from) return;
    setBusy(true);
    try {
      await request.confirm(value, updateStory && request.references > 0);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle className="text-sm">{request?.title}</DialogTitle>
          {request?.description && <DialogDescription className="text-xs">{request.description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-3">
          <input
            autoFocus
            value={value}
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) void submit();
            }}
            className={cn(inputClass, "h-8 font-mono", error && "border-danger/60")}
          />
          {error && <p className="text-2xs text-danger">{error}</p>}
          {request && request.references > 0 && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox checked={updateStory} onCheckedChange={(checked) => setUpdateStory(checked === true)} />
              {t("rename.updateStory", {count: request.references})}
            </label>
          )}
          {request && request.references === 0 && <p className="text-2xs text-faint-foreground">{t("rename.noReferences")}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy || !!error || !request || value === request.from || !value.trim()}>
            {t("action.rename")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
