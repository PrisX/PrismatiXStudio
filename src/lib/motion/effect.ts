import {identifierPattern, prettyJson} from "./model.ts";

// .pxeffect descriptors (Contracts/effect.schema.json) and the project
// checks the SDK applies when it compiles them (project.ts, PXBUILD1020-1023).

export type UniformType = "number" | "vec2" | "color";
export type TargetLayer = "stage" | "node" | "transition";

export interface EffectUniform {
  name: string;
  type: UniformType;
  slot: number;
  default: number | number[];
  minimum?: number;
  maximum?: number;
}

export interface EffectDoc {
  format: "PrismatiXEffect";
  schemaRevision: 1;
  id: string;
  targetLayer: TargetLayer;
  shader: string;
  uniforms: EffectUniform[];
}

export interface EffectIssue {
  key: string;
  uniform?: number;
  field?: string;
}

export function parseEffect(text: string): {doc: EffectDoc | null; error?: string} {
  try {
    const raw = JSON.parse(text) as Partial<EffectDoc>;
    if (!raw || typeof raw !== "object") return {doc: null, error: "not-an-object"};
    return {
      doc: {
        ...raw,
        format: "PrismatiXEffect",
        schemaRevision: 1,
        id: typeof raw.id === "string" ? raw.id : "effect",
        targetLayer: raw.targetLayer ?? "stage",
        shader: typeof raw.shader === "string" ? raw.shader : "",
        uniforms: Array.isArray(raw.uniforms) ? raw.uniforms : [],
      },
    };
  } catch (error) {
    return {doc: null, error: (error as Error).message};
  }
}

export function serializeEffect(doc: EffectDoc): string {
  const ordered = {
    format: doc.format,
    schemaRevision: doc.schemaRevision,
    id: doc.id,
    targetLayer: doc.targetLayer,
    shader: doc.shader,
    uniforms: doc.uniforms.map((uniform) => ({
      name: uniform.name,
      type: uniform.type,
      slot: uniform.slot,
      default: uniform.default,
      ...(uniform.minimum === undefined ? {} : {minimum: uniform.minimum}),
      ...(uniform.maximum === undefined ? {} : {maximum: uniform.maximum}),
    })),
  };
  return `${prettyJson(ordered)}
`;
}

export function componentCount(type: UniformType): number {
  return type === "number" ? 1 : type === "vec2" ? 2 : 4;
}

export function defaultFor(type: UniformType): number | number[] {
  return type === "number" ? 0.5 : type === "vec2" ? [0.5, 0.5] : [1, 1, 1, 1];
}

export function components(uniform: EffectUniform): number[] {
  return Array.isArray(uniform.default) ? uniform.default : [uniform.default];
}

const safeShaderPath = (value: string) =>
  value.length > 0 && !value.startsWith("/") && !/^[A-Za-z]:/u.test(value) && !value.includes("\\") &&
  !value.split("/").some((part) => part === "" || part === "." || part === "..");

export function validateEffect(doc: EffectDoc, manifest: {graphicsTier?: string; effects?: {id: string; source: string}[]} | null, source: string | null): EffectIssue[] {
  const issues: EffectIssue[] = [];
  if (!identifierPattern.test(doc.id)) issues.push({key: "effectId", field: "id"});
  if (!["stage", "node", "transition"].includes(doc.targetLayer)) issues.push({key: "effectTarget", field: "targetLayer"});
  if (!safeShaderPath(doc.shader)) issues.push({key: "shaderPath", field: "shader"});
  else if (!doc.shader.endsWith(".hlsl")) issues.push({key: "shaderExtension", field: "shader"});
  if (doc.uniforms.length > 8) issues.push({key: "uniformCount"});
  const names = new Set<string>();
  const slots = new Set<number>();
  doc.uniforms.forEach((uniform, index) => {
    if (!identifierPattern.test(uniform.name)) issues.push({key: "uniformName", uniform: index, field: "name"});
    else if (names.has(uniform.name)) issues.push({key: "uniformNameDuplicate", uniform: index, field: "name"});
    names.add(uniform.name);
    if (!Number.isInteger(uniform.slot) || uniform.slot < 0 || uniform.slot > 7) issues.push({key: "uniformSlot", uniform: index, field: "slot"});
    else if (slots.has(uniform.slot)) issues.push({key: "uniformSlotDuplicate", uniform: index, field: "slot"});
    slots.add(uniform.slot);
    const minimum = uniform.minimum ?? 0;
    const maximum = uniform.maximum ?? 1;
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum > maximum) issues.push({key: "uniformRange", uniform: index, field: "range"});
    const values = uniform.type === "number" ? [uniform.default] : Array.isArray(uniform.default) ? uniform.default : [];
    const finite = values.length === componentCount(uniform.type) && values.every((value) => typeof value === "number" && Number.isFinite(value));
    if (!finite) issues.push({key: "uniformDefaultShape", uniform: index, field: "default"});
    else if ((values as number[]).some((value) => value < minimum || value > maximum)) issues.push({key: "uniformDefaultRange", uniform: index, field: "default"});
    else if (uniform.type === "color" && (values as number[]).some((value) => value < 0 || value > 1)) issues.push({key: "uniformColor", uniform: index, field: "default"});
  });
  if (manifest && source) {
    const entry = manifest.effects?.find((item) => item.source === source);
    if (!entry) issues.push({key: "effectUnregistered"});
    else if (entry.id !== doc.id) issues.push({key: "effectIdMismatch", field: "id"});
    if (manifest.graphicsTier !== "gpu-effects") issues.push({key: "graphicsTier"});
  }
  return issues;
}

export const shaderTemplate = (target: TargetLayer) => target === "transition"
  ? `cbuffer PrismatiXEffectContext : register(b0, space3) {
  float2 texelSize;
  float progress;
  float randomSeed;
  float4 parameters[8];
  float4 viewport; // logical x, y, width, height
};
Texture2D outgoingTexture : register(t0, space2);
SamplerState outgoingSampler : register(s0, space2);
Texture2D incomingTexture : register(t1, space2);
SamplerState incomingSampler : register(s1, space2);
struct Input { float4 color : COLOR0; float2 uv : TEXCOORD0; };
float4 main(Input input) : SV_Target {
  float4 from = outgoingTexture.Sample(outgoingSampler, input.uv);
  float4 to = incomingTexture.Sample(incomingSampler, input.uv);
  float softness = max(parameters[0].x, 0.001);
  float edge = smoothstep(progress - softness, progress + softness, input.uv.x);
  return lerp(to, from, edge) * input.color;
}
`
  : `cbuffer PrismatiXEffectContext : register(b0, space3) {
  float2 texelSize;
  float progress;
  float randomSeed;
  float4 parameters[8];
  float4 viewport; // logical x, y, width, height
};
Texture2D stageTexture : register(t0, space2);
SamplerState stageSampler : register(s0, space2);
struct Input { float4 color : COLOR0; float2 uv : TEXCOORD0; };
float4 main(Input input) : SV_Target {
  float4 color = stageTexture.Sample(stageSampler, input.uv) * input.color;
  float amount = saturate(parameters[0].x * progress);
  float gray = dot(color.rgb, float3(0.299, 0.587, 0.114));
  return float4(lerp(color.rgb, float3(gray, gray, gray), amount), color.a);
}
`;

export function newEffect(id: string, shader: string, target: TargetLayer): EffectDoc {
  return {
    format: "PrismatiXEffect",
    schemaRevision: 1,
    id,
    targetLayer: target,
    shader,
    uniforms: [{name: target === "transition" ? "softness" : "amount", type: "number", slot: 0, default: target === "transition" ? 0.1 : 0.5, minimum: 0, maximum: 1}],
  };
}
