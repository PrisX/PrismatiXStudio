import {toast} from "sonner";
import {t} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import type {CharacterDocument, CharacterExpression} from "@/lib/project/types";
import {defaultIndex, duplicateExpressions, removeExpressions, setDefault} from "@/lib/cast/character";
import {changeCharacter, type CharacterHandle} from "@/lib/cast/edit";
import {selectedIndexes, useCastUi} from "./state";

// Expression actions shared by the grid, the inspector and the command palette.

export function deleteExpressions(path: string, doc: CharacterDocument, update: CharacterHandle["update"], indexes?: number[]) {
  const targets = indexes ?? selectedIndexes(useCastUi.getState());
  if (targets.length === 0) return;
  const removed: [number, CharacterExpression][] = targets
    .filter((index) => doc.expressions[index])
    .map((index) => [index, doc.expressions[index]!]);
  const wasDefault = removed.some(([index]) => index === defaultIndex(doc)) ? defaultIndex(doc) : -1;
  const previousDefaultId = doc.defaultExpressionId;
  update((current) => removeExpressions(current, targets), {immediate: true});
  const next = Math.min(targets[0]!, doc.expressions.length - removed.length - 1);
  useCastUi.getState().selectExpression(next >= 0 ? next : null);
  const label = removed.length === 1 ? removed[0]![1].name : String(removed.length);
  toast(t(cast, removed.length === 1 ? "toast.expressionDeleted" : "toast.expressionsDeleted", {name: label, count: removed.length}), {
    action: {
      label: t(cast, "action.undo"),
      onClick: () => void changeCharacter(path, (current) => {
        let restored = structuredClone(current);
        for (const [index, expression] of removed.sort((a, b) => a[0] - b[0]))
          restored.expressions.splice(Math.min(index, restored.expressions.length), 0, structuredClone(expression));
        if (previousDefaultId !== undefined) restored.defaultExpressionId = previousDefaultId;
        if (wasDefault >= 0) restored = setDefault(restored, wasDefault);
        return restored;
      }, {immediate: true}).then(() => useCastUi.getState().selectExpression(removed[0]![0])),
    },
  });
}

export function duplicateSelected(update: CharacterHandle["update"]) {
  const targets = selectedIndexes(useCastUi.getState());
  if (targets.length === 0) return;
  let added: number[] = [];
  update((current) => {
    const result = duplicateExpressions(current, targets);
    added = result.added;
    return result.doc;
  });
  if (added.length > 0) {
    useCastUi.setState({expression: added[0]!, multi: added.slice(1)});
    toast(t(cast, "toast.duplicated", {count: added.length}));
  }
}

export function makeDefault(update: CharacterHandle["update"], index: number) {
  update((current) => setDefault(current, index));
}
