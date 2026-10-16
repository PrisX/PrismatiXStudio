import {safetyFlags, type ExtensionSafety} from "./manifest";

// settings["authoring.actionContract"]: Actions an embedding host application
// registers itself (docs/ui-reference.md "Host Actions"). The contract lets
// `prismatix validate` check authored buttons against their signatures; the
// stock Player does not implement them.

export const hostParameterTypes = ["string", "integer", "number", "boolean", "resource"] as const;
export type HostParameterType = typeof hostParameterTypes[number];

export interface HostActionParameter {
  name: string;
  type: HostParameterType;
  required?: boolean;
}

export interface HostAction {
  id: string;
  parameters: HostActionParameter[];
  safety: ExtensionSafety;
}

export interface HostActionContract {
  format: "PrismatiXActionContract";
  schemaRevision: 1;
  actions: HostAction[];
}

export const contractKey = "authoring.actionContract";

export function emptyContract(): HostActionContract {
  return {format: "PrismatiXActionContract", schemaRevision: 1, actions: []};
}

export function normalizeContract(value: unknown): HostActionContract {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return emptyContract();
  const record = value as Partial<HostActionContract>;
  return {
    ...emptyContract(),
    ...record,
    actions: Array.isArray(record.actions) ? record.actions : [],
  } as HostActionContract;
}

export type HostIssueCode = "identifier" | "duplicate" | "paramIdentifier" | "paramDuplicate" | "paramType" | "safety" | "collides" | "tooMany";

export interface HostIssue {
  action: number;
  parameter?: number;
  code: HostIssueCode;
  value?: string;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export function validateContract(contract: HostActionContract, extensionActionIds: ReadonlySet<string>): HostIssue[] {
  const issues: HostIssue[] = [];
  const ids = new Set<string>();
  if (contract.actions.length > 256) issues.push({action: -1, code: "tooMany"});
  contract.actions.forEach((action, index) => {
    if (!identifier.test(action.id ?? "")) issues.push({action: index, code: "identifier", value: action.id});
    else if (ids.has(action.id)) issues.push({action: index, code: "duplicate", value: action.id});
    ids.add(action.id);
    if (extensionActionIds.has(action.id)) issues.push({action: index, code: "collides", value: action.id});
    if (!action.safety || !safetyFlags.every((flag) => typeof action.safety[flag] === "boolean")) issues.push({action: index, code: "safety"});
    const names = new Set<string>();
    (action.parameters ?? []).forEach((parameter, parameterIndex) => {
      if (!identifier.test(parameter.name ?? "")) issues.push({action: index, parameter: parameterIndex, code: "paramIdentifier", value: parameter.name});
      else if (names.has(parameter.name)) issues.push({action: index, parameter: parameterIndex, code: "paramDuplicate", value: parameter.name});
      names.add(parameter.name);
      if (!(hostParameterTypes as readonly string[]).includes(parameter.type)) issues.push({action: index, parameter: parameterIndex, code: "paramType", value: String(parameter.type)});
    });
  });
  return issues;
}

/** The `onClick` a button writes to run the host Action. */
export function hostActionExample(action: HostAction): string {
  const args = action.parameters.filter((parameter) => parameter.required).map((parameter) => {
    const sample = parameter.type === "boolean" ? "true"
      : parameter.type === "integer" || parameter.type === "number" ? "1"
      : parameter.type === "resource" ? `{"type":"resource","value":"Assets/sample.png"}`
      : `"${parameter.name}"`;
    return `"${parameter.name}":${sample}`;
  });
  return `{"id":"${action.id}","arguments":{${args.join(",")}}}`;
}
