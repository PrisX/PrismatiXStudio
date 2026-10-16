import type {Translate} from "@/lib/i18n";
import type {extensions} from "@/lib/i18n/messages/extensions";
import type {ManifestIssue} from "@/lib/extensions/manifest";

type Keys = typeof extensions extends {zh: Record<infer K, string>} ? K & string : never;

/** The sentence for a manifest issue, in the interface language. */
export function issueText(t: Translate<Keys>, issue: ManifestIssue): string {
  return t(`issue.${issue.code}` as Keys, {at: issue.at || "manifest", ...issue.values});
}
