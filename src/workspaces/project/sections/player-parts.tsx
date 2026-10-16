import * as React from "react";
import {CircleAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {patchSetting, settingOf} from "@/lib/project-settings/manifest";
import {formatCondition, parseCondition, type ProfileCondition} from "@/lib/project-settings/player";
import {inputClass} from "@/components/studio/fields";
import {Group, JsonValueEditor, useRawToggle} from "@/components/studio/form-bits";

// Pieces of the Player settings page: a group whose form can flip to the raw
// JSON of the keys it edits, and a field for profile conditions.

export function useSetting<T>(key: string): [T | undefined, (value: T | undefined) => void] {
  const value = useProject((state) => settingOf<T>(state.manifest, key));
  const set = React.useCallback((next: T | undefined) => void patchSetting(key, next), [key]);
  return [value, set];
}

/** A settings group with a Form/JSON switch over the `settings` keys it writes. */
export function SettingGroup({title, description, keys, children, actions}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  keys: string[];
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const [raw, toggle] = useRawToggle();
  const manifest = useProject((state) => state.manifest);
  return (
    <Group title={title} description={description} actions={<>{actions}{keys.length > 0 && toggle}</>}>
      {raw ? (
        <div className="space-y-3 p-3">
          {keys.map((key) => (
            <div key={key} className="space-y-1">
              <code className="font-mono text-2xs text-faint-foreground">settings["{key}"]</code>
              <JsonValueEditor value={settingOf(manifest, key)} onCommit={(value) => void patchSetting(key, value)} height={160} />
            </div>
          ))}
        </div>
      ) : children}
    </Group>
  );
}

/** Edits a profile condition as `a & (b | !c)`; stores the engine's JSON form. */
export function ConditionInput({value, onCommit, placeholder, className}: {
  value: ProfileCondition | undefined;
  onCommit(value: ProfileCondition | undefined): void;
  placeholder?: string;
  className?: string;
}) {
  const t = useT(messages);
  const text = formatCondition(value);
  const [draft, setDraft] = React.useState(text);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setDraft(text);
    setError(null);
  }, [text]);
  const commit = () => {
    if (draft.trim() === "") {
      setError(null);
      if (value !== undefined) onCommit(undefined);
      return;
    }
    try {
      const parsed = parseCondition(draft);
      setError(null);
      if (formatCondition(parsed) !== text) onCommit(parsed);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  return (
    <div className={cn("min-w-0", className)}>
      <div className="relative">
        <input
          value={draft}
          spellCheck={false}
          placeholder={placeholder ?? t("player.condition.placeholder")}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) (event.target as HTMLInputElement).blur();
          }}
          className={cn(inputClass, "font-mono", error && "border-danger/50 text-danger")}
        />
        {error && <CircleAlert className="absolute top-2 right-2 size-3 text-danger" />}
      </div>
      {error && <p className="mt-0.5 text-2xs text-danger">{t("player.condition.error", {reason: error})}</p>}
    </div>
  );
}
