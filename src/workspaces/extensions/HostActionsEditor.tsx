import * as React from "react";
import {Braces, Plus, Server, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {extensions as messages} from "@/lib/i18n/messages/extensions";
import {useProject} from "@/lib/project/store";
import {patchSetting, settingOf} from "@/lib/project-settings/manifest";
import {fullSafety} from "@/lib/extensions/manifest";
import {
  contractKey, hostActionExample, hostParameterTypes, normalizeContract, validateContract, type HostAction,
  type HostActionContract, type HostIssue, type HostParameterType,
} from "@/lib/extensions/host-actions";
import {Picker} from "@/components/studio/fields";
import {EmptyState} from "@/components/studio/primitives";
import {Switch} from "@/components/ui/switch";
import {Button} from "@/components/ui/button";
import {Callout, CellInput, IssueLine, JsonValueEditor, MiniButton, Snippet, TextButton} from "@/components/studio/form-bits";
import {Block, SafetyEditor} from "./DeclarationEditor";

export function HostActionsEditor({extensionActionIds}: {extensionActionIds: ReadonlySet<string>}) {
  const t = useT(messages);
  const raw = useProject((state) => settingOf(state.manifest, contractKey));
  const contract = normalizeContract(raw);
  const issues = validateContract(contract, extensionActionIds);
  const [json, setJson] = React.useState(false);

  const write = (next: HostActionContract) => void patchSetting(contractKey, next.actions.length === 0 && raw === undefined ? undefined : next);
  const setAction = (index: number, action: HostAction | null) => {
    const actions = action === null ? contract.actions.filter((_, other) => other !== index) : contract.actions.map((item, other) => (other === index ? action : item));
    write({...contract, actions});
  };
  const add = () => {
    let index = contract.actions.length + 1;
    while (contract.actions.some((action) => action.id === `host.action${index}`)) index += 1;
    write({...contract, actions: [...contract.actions, {id: `host.action${index}`, parameters: [], safety: {...fullSafety}}]});
  };
  const issueText = (issue: HostIssue) => t(`host.issue.${issue.code}`, {value: issue.value ?? ""});

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-5">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-base font-medium text-foreground">{t("host.title")}</h2>
          <TextButton icon={Braces} onClick={() => setJson((value) => !value)} className={cn(json && "bg-white/[0.08] text-foreground")}>{json ? t("host.form") : "JSON"}</TextButton>
          <TextButton icon={Plus} tone="primary" onClick={add}>{t("host.add")}</TextButton>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("host.description")}</p>
        <Callout>{t("host.note")}</Callout>
      </div>

      {json ? (
        <JsonValueEditor value={raw} onCommit={(value) => void patchSetting(contractKey, value)} height={360} />
      ) : contract.actions.length === 0 ? (
        <EmptyState icon={Server} title={t("host.empty.title")} description={t("host.empty.description")}>
          <Button size="sm" onClick={add}><Plus /> {t("host.add")}</Button>
        </EmptyState>
      ) : (
        contract.actions.map((action, index) => {
          const own = issues.filter((issue) => issue.action === index);
          return (
            <section key={index} className="well space-y-4 rounded-lg p-4">
              <div className="flex items-center gap-2">
                <CellInput mono value={action.id} invalid={own.some((issue) => issue.parameter === undefined && issue.code !== "safety")} onCommit={(id) => setAction(index, {...action, id: id.trim()})} className="h-8 text-sm" />
                <MiniButton icon={Trash2} tone="danger" label={t("host.remove")} onClick={() => setAction(index, null)} />
              </div>
              {own.filter((issue) => issue.parameter === undefined).map((issue, at) => <IssueLine key={at} level="error">{issueText(issue)}</IssueLine>)}
              <Block title={t("host.parameters")} description={t("host.parameters.hint")}>
                <div className="space-y-1">
                  {action.parameters.map((parameter, parameterIndex) => {
                    const problems = own.filter((issue) => issue.parameter === parameterIndex);
                    const setParameter = (change: Partial<typeof parameter> | null) => setAction(index, {
                      ...action,
                      parameters: change === null
                        ? action.parameters.filter((_, other) => other !== parameterIndex)
                        : action.parameters.map((item, other) => {
                          if (other !== parameterIndex) return item;
                          const next = {...item, ...change};
                          if (!next.required) delete next.required;
                          return next;
                        }),
                    });
                    return (
                      <div key={parameterIndex}>
                        <div className="grid grid-cols-[minmax(0,1fr)_8.75rem_6.875rem_1.75rem] items-center gap-1.5">
                          <CellInput mono value={parameter.name} invalid={problems.length > 0} onCommit={(name) => setParameter({name: name.trim()})} />
                          <Picker
                            value={parameter.type}
                            options={hostParameterTypes.map((type) => ({value: type, label: type, detail: t(`type.${type}`)}))}
                            onCommit={(type) => type && setParameter({type: type as HostParameterType})}
                            className="font-mono"
                          />
                          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Switch checked={parameter.required === true} onCheckedChange={(required) => setParameter({required})} className="scale-90" />
                            {t("host.required")}
                          </label>
                          <MiniButton icon={Trash2} tone="danger" label={t("host.removeParam")} onClick={() => setParameter(null)} />
                        </div>
                        {problems.map((issue, at) => <IssueLine key={at} level="error">{issueText(issue)}</IssueLine>)}
                      </div>
                    );
                  })}
                  <TextButton icon={Plus} onClick={() => setAction(index, {...action, parameters: [...action.parameters, {name: `arg${action.parameters.length + 1}`, type: "string"}]})}>{t("host.addParam")}</TextButton>
                </div>
              </Block>
              <Block title={t("host.safety")} description={t("host.safety.hint")}>
                <SafetyEditor value={action.safety} inheritable={false} onChange={(safety) => setAction(index, {...action, safety: safety ?? {...fullSafety}})} />
              </Block>
              <Block title={t("host.usage")}>
                <Snippet>{hostActionExample(action)}</Snippet>
              </Block>
            </section>
          );
        })
      )}
      {issues.some((issue) => issue.action === -1) && <IssueLine level="error">{t("host.issue.tooMany", {value: ""})}</IssueLine>}
    </div>
  );
}
