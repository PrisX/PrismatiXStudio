import {app} from "@/lib/host/bridge";

// Each user agrees to run an extension's Studio side on their own computer.
// The lock file travels with the project through git, so installing it once
// does not speak for every teammate: Studio asks the first time it would load
// a Studio side, per (extension id, permission set), and remembers the answer
// in this user's Studio settings (~/.prismatix-studio/settings.json), never
// in the project. A version that asks for more permissions asks again.

const settingsKey = "studioExtensions";

export interface ConsentRecord {
  /** The permissions the user allowed (a subset still counts as allowed). */
  allowed?: string[];
  /** The permission set the user declined or switched off. */
  declined?: string[];
}

export type ConsentMap = Record<string, ConsentRecord>;

export type Decision = "allowed" | "declined" | "ask";

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item) => right.includes(item));
}

export function decide(record: ConsentRecord | undefined, permissions: readonly string[]): Decision {
  if (record?.declined && sameSet(record.declined, permissions)) return "declined";
  if (record?.allowed && permissions.every((permission) => record.allowed!.includes(permission))) return "allowed";
  return "ask";
}

function normalize(value: unknown): ConsentMap {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const result: ConsentMap = {};
  for (const [id, record] of Object.entries(value as Record<string, unknown>)) {
    if (record === null || typeof record !== "object") continue;
    const {allowed, declined} = record as ConsentRecord;
    const strings = (list: unknown) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : undefined);
    result[id] = {...(strings(allowed) ? {allowed: strings(allowed)} : {}), ...(strings(declined) ? {declined: strings(declined)} : {})};
  }
  return result;
}

export async function readConsent(): Promise<ConsentMap> {
  const settings = await app.readSettings().catch(() => ({} as Record<string, unknown>));
  return normalize(settings[settingsKey]);
}

/** Stores one extension's answer, keeping every other setting. */
export async function writeConsent(id: string, record: ConsentRecord): Promise<ConsentMap> {
  const settings = await app.readSettings().catch(() => ({} as Record<string, unknown>));
  const next = {...normalize(settings[settingsKey]), [id]: record};
  await app.writeSettings({...settings, [settingsKey]: next});
  return next;
}
