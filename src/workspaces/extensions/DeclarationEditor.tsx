import * as React from "react";
import {Check, CircleAlert, CodeXml, MapPin, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {useNav} from "@/lib/nav";
import {
  exampleAction, exampleCall, extensionCapabilities, fullSafety, reentryModes, rollbackModes, safetyFlags,
  type DeclarationKind, type ExtensionAction, type ExtensionCommand, type ExtensionManifest, type ExtensionSafety,
  type ManifestIssue,
} from "@/lib/extensions/manifest";
import type {Usage} from "@/lib/extensions/stories";
import {TextInput} from "@/components/studio/fields";
import {Pill, Segmented} from "@/components/studio/primitives";
import {Switch} from "@/components/ui/switch";
import {IssueLine, Snippet, TextButton} from "@/components/studio/form-bits";
import {ParameterTable} from "./ParameterTable";
import {issueText} from "./issues";

type Declaration = ExtensionCommand | ExtensionAction;

export function DeclarationEditor({kind, declaration, at, manifest, issues, usages, handled, onChange, onRemove, onAddHandler, onOpenScript}: {
  kind: DeclarationKind;
  declaration: Declaration;
  /** Location prefix (`commands[2]`). */
  at: string;
  manifest: ExtensionManifest;
  issues: ManifestIssue[];
  usages: Usage[];
  handled: boolean;
  onChange(next: Declaration): void;
  onRemove(): void;
  onAddHandler(): void;
  onOpenScript(): void;
}) {
  const t = useT(messages);
  const set = (change: Partial<ExtensionCommand & ExtensionAction>) => {
    const next = {...declaration, ...change} as Record<string, unknown>;
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    onChange(next as unknown as Declaration);
  };
  const command = kind === "command" ? (declaration as ExtensionCommand) : null;
  const action = kind === "action" ? (declaration as ExtensionAction) : null;
  const own = issues.filter((issue) => issue.at === at || (issue.at.startsWith(`${at}.`) && !issue.at.startsWith(`${at}.parameters`)));
  const inherited = manifest.safety !== undefined;
  const declared = new Set(manifest.capabilities ?? []);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="text-2xs text-faint-foreground">{kind === "command" ? t("decl.commandId") : t("decl.actionId")}</span>
            <TextInput mono value={declaration.id} onCommit={(id) => set({id: id.trim()})} className="h-8 text-sm" />
          </div>
          <div className="flex items-center gap-1 pt-5">
            {handled ? (
              <Pill tone="success"><Check className="size-3" />{t("decl.handled")}</Pill>
            ) : (
              <TextButton icon={CodeXml} onClick={onAddHandler} className="text-warning hover:text-warning">{t("decl.addHandler")}</TextButton>
            )}
            <TextButton icon={CodeXml} onClick={onOpenScript}>{t("decl.openScript")}</TextButton>
            <TextButton icon={Trash2} tone="danger" onClick={onRemove}>{t("decl.remove")}</TextButton>
          </div>
        </div>
        {own.map((issue, index) => <IssueLine key={index} level={issue.level}>{issueText(t, issue)}</IssueLine>)}
        <div className="grid grid-cols-2 gap-3">
          <Labeled label={t("decl.displayName")} hint={t("decl.displayName.hint")}>
            <TextInput value={declaration.displayName} placeholder={declaration.id} onCommit={(value) => set({displayName: value || undefined})} />
          </Labeled>
          <Labeled label={t("decl.category")} hint={t("decl.category.hint")}>
            <TextInput value={declaration.category} onCommit={(value) => set({category: value || undefined})} />
          </Labeled>
          <Labeled label={t("decl.description")} wide>
            <TextInput value={declaration.description} placeholder={t("decl.description.placeholder")} onCommit={(value) => set({description: value || undefined})} />
          </Labeled>
        </div>
      </div>

      <Block title={t("decl.parameters")} description={kind === "command" ? t("decl.parameters.command") : t("decl.parameters.action")}>
        <ParameterTable kind={kind} parameters={declaration.parameters ?? []} issues={issues} at={at} onChange={(parameters) => set({parameters})} />
      </Block>

      <Block title={t("decl.behaviour")}>
        {command && (
          <div className="space-y-3">
            <ToggleRow label={t("decl.await")} hint={t("decl.await.hint")} value={command.await === true} onChange={(value) => set({await: value || undefined})} />
            <div className="space-y-1">
              <span className="text-xs text-foreground">{t("decl.rollback")}</span>
              <Segmented
                value={command.rollback ?? "unset"}
                onChange={(value) => set({rollback: value === "unset" ? undefined : value as ExtensionCommand["rollback"]})}
                options={[{value: "unset", label: "—"}, ...rollbackModes.map((mode) => ({value: mode, label: t(`rollback.${mode}`)}))]}
              />
              <p className="text-2xs leading-snug text-faint-foreground">{t(`rollback.${command.rollback ?? "unset"}.hint`)}</p>
            </div>
            <ToggleRow label={t("decl.additional")} hint={t("decl.additional.hint")} value={command.allowAdditionalParameters === true} onChange={(value) => set({allowAdditionalParameters: value || undefined})} />
          </div>
        )}
        {action && (
          <div className="space-y-1">
            <span className="text-xs text-foreground">{t("decl.reentry")}</span>
            <Segmented
              value={action.reentry ?? "allow"}
              onChange={(value) => set({reentry: value === "allow" ? undefined : value as ExtensionAction["reentry"]})}
              options={reentryModes.map((mode) => ({value: mode, label: t(`reentry.${mode}`)}))}
            />
            <p className="text-2xs leading-snug text-faint-foreground">{t(`reentry.${action.reentry ?? "allow"}.hint`)}</p>
          </div>
        )}
      </Block>

      <Block title={t("decl.capabilities")} description={kind === "action" ? t("decl.capabilities.action") : t("decl.capabilities.command")}>
        <div className="flex flex-wrap gap-1">
          {extensionCapabilities.map((capability) => {
            const on = (declaration.capabilities ?? []).includes(capability);
            const missing = kind === "action" && on && !declared.has(capability);
            return (
              <button
                key={capability}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const list = declaration.capabilities ?? [];
                  const next = on ? list.filter((item) => item !== capability) : [...list, capability];
                  set({capabilities: next.length === 0 ? undefined : next});
                }}
                className={cn(
                  "h-6 rounded-full border px-2.5 font-mono text-2xs transition-colors",
                  on ? "border-iris/40 bg-iris/15 text-iris" : "border-white/[0.08] text-muted-foreground hover:text-foreground",
                  missing && "border-danger/40 bg-danger/12 text-danger",
                )}
                title={t(`capability.${capability}`)}
              >
                {capability}
              </button>
            );
          })}
        </div>
      </Block>

      <Block title={t("decl.safety")} description={t("decl.safety.description")}>
        <SafetyEditor
          value={declaration.safety}
          inheritable={inherited}
          inheritedValue={manifest.safety}
          onChange={(safety) => set({safety})}
        />
      </Block>

      {command ? (
        <Block title={t("decl.usage")} description={t("decl.usage.command")}>
          <div className="space-y-2">
            <Snippet>{exampleCall(command)}</Snippet>
            {command.parameters.some((parameter) => parameter.required !== true) && <Snippet>{exampleCall(command, true)}</Snippet>}
            <UsageList usages={usages} />
          </div>
        </Block>
      ) : action && (
        <Block title={t("decl.usage")} description={t("decl.usage.action")}>
          <div className="space-y-2">
            <Snippet>{exampleAction(action)}</Snippet>
            <Snippet>{`<Button name="Open" text="…" action={${exampleAction(action)}} />`}</Snippet>
          </div>
        </Block>
      )}
    </div>
  );
}

export function UsageList({usages}: {usages: Usage[]}) {
  const t = useT(messages);
  if (usages.length === 0) return <p className="text-2xs text-faint-foreground">{t("usage.none")}</p>;
  return (
    <div className="well max-h-64 overflow-auto rounded-md py-1">
      <p className="px-2.5 pb-1 text-2xs text-faint-foreground">{t("usage.count", {count: usages.length})}</p>
      {usages.slice(0, 300).map((usage, index) => (
        <button
          key={`${usage.path}-${usage.line}-${index}`}
          type="button"
          onClick={() => useNav.getState().show({workspace: "story", path: usage.path, line: usage.line})}
          className="flex w-full items-center gap-2 px-2.5 py-1 text-left hover:bg-white/[0.04]"
        >
          <MapPin className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} />
          <span className="w-44 shrink-0 truncate font-mono text-2xs text-faint-foreground">{usage.rel}:{usage.line}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">{usage.text}</span>
          {usage.inMacro && <Pill>{t("usage.inMacro", {name: usage.inMacro})}</Pill>}
        </button>
      ))}
    </div>
  );
}

export function SafetyEditor({value, inheritable, inheritedValue, onChange}: {
  value: ExtensionSafety | undefined;
  inheritable: boolean;
  inheritedValue?: ExtensionSafety;
  onChange(value: ExtensionSafety | undefined): void;
}) {
  const t = useT(messages);
  const inheriting = value === undefined;
  const shown = value ?? inheritedValue;
  return (
    <div className="space-y-2">
      {inheritable ? (
        <ToggleRow label={t("safety.inherit")} hint={t("safety.inherit.hint")} value={inheriting} onChange={(on) => onChange(on ? undefined : {...(inheritedValue ?? fullSafety)})} />
      ) : inheriting ? (
        <div className="flex items-center gap-2 text-2xs text-danger">
          <CircleAlert className="size-3" /> {t("safety.required")}
          <TextButton onClick={() => onChange({...fullSafety})}>{t("safety.declare")}</TextButton>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        {safetyFlags.map((flag) => (
          <label key={flag} className={cn("flex items-start gap-2 rounded-md border border-white/[0.05] bg-white/[0.02] px-2.5 py-2", inheriting && "opacity-60")}>
            <Switch
              checked={shown?.[flag] ?? false}
              disabled={inheriting}
              onCheckedChange={(on) => onChange({...(value ?? inheritedValue ?? fullSafety), [flag]: on})}
              className="mt-0.5 scale-90"
            />
            <span className="min-w-0">
              <span className="block font-mono text-xs text-foreground">{flag}</span>
              <span className="block text-2xs leading-snug text-faint-foreground">{t(`safety.${flag}`)}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ToggleRow({label, hint, value, onChange}: {label: string; hint: string; value: boolean; onChange(value: boolean): void}) {
  return (
    <label className="flex items-start gap-2.5">
      <Switch checked={value} onCheckedChange={onChange} className="mt-0.5 scale-90" />
      <span className="min-w-0">
        <span className="block text-xs text-foreground">{label}</span>
        <span className="block text-2xs leading-snug text-faint-foreground">{hint}</span>
      </span>
    </label>
  );
}

export function Block({title, description, children}: {title: React.ReactNode; description?: React.ReactNode; children: React.ReactNode}) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
        {description && <p className="mt-0.5 text-2xs leading-snug text-faint-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Labeled({label, hint, children, wide}: {label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean}) {
  return (
    <div className={cn("min-w-0 space-y-1", wide && "col-span-2")}>
      <span className="block text-2xs text-faint-foreground">{label}</span>
      {children}
      {hint && <p className="text-2xs leading-snug text-faint-foreground">{hint}</p>}
    </div>
  );
}
