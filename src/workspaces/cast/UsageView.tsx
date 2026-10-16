import * as React from "react";
import {
  ArrowRightLeft, CornerDownRight, EyeOff, MessageSquareText, PersonStanding, ScanFace, Smile, TriangleAlert, UserRoundPlus,
  type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {CharacterDocument} from "@/lib/project/types";
import {EmptyState, Pill, Segmented} from "@/components/studio/primitives";
import {findExpression} from "@/lib/cast/character";
import type {CharacterUsage, UsageKind, UsageRef} from "@/lib/cast/usage";
import {useCastUi} from "./state";

// Where a character (or one of its expressions) is used in Story, grouped
// by scene; every row jumps to its line in the Story workspace.

const kindIcon: Record<UsageKind, LucideIcon> = {
  speak: MessageSquareText, show: UserRoundPlus, face: ScanFace, windowFace: Smile, hide: EyeOff, move: ArrowRightLeft,
  act: PersonStanding, other: CornerDownRight,
};

export function UsageView({doc, usage}: {doc: CharacterDocument; usage: CharacterUsage}) {
  const t = useT(cast);
  const scenes = useProject((state) => state.scenes);
  const expressionIndex = useCastUi((state) => state.expression);
  const [filter, setFilter] = React.useState<"all" | "expression" | "stage" | "lines">("all");
  const expression = expressionIndex !== null ? doc.expressions[expressionIndex] : undefined;
  const keys = expression ? new Set([expression.name, ...expression.aliases, ...(expression.id ? [expression.id] : [])]) : null;

  const refs = usage.refs.filter((ref) => {
    if (filter === "expression") return keys !== null && ref.expression !== undefined && keys.has(ref.expression);
    if (filter === "stage") return ref.kind !== "speak";
    if (filter === "lines") return ref.kind === "speak";
    return true;
  });
  const groups = new Map<string, UsageRef[]>();
  for (const ref of refs) {
    const list = groups.get(ref.sceneId) ?? [];
    list.push(ref);
    groups.set(ref.sceneId, list);
  }
  const order = scenes.map((scene) => scene.id).filter((id) => groups.has(id));
  for (const id of groups.keys()) if (!order.includes(id)) order.push(id);
  const titleOf = (id: string) => scenes.find((scene) => scene.id === id)?.title ?? id;

  const ranked = [...usage.expressions.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0]?.[1] ?? 1;
  const unknown = ranked.filter(([key]) => key !== "none" && findExpression(doc, key) < 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex h-10 shrink-0 items-center gap-2 px-3">
        <Segmented<"all" | "expression" | "stage" | "lines"> size="xs" value={filter} onChange={setFilter} options={[
          {value: "all", label: t("usage.all")},
          {value: "lines", label: t("usage.lines")},
          {value: "stage", label: t("usage.stage")},
          ...(expression ? [{value: "expression" as const, label: t("usage.thisExpression", {name: expression.name})}] : []),
        ]} />
        <span className="ml-auto text-2xs text-faint-foreground tabular-nums">
          {t("usage.summary", {lines: usage.lines, scenes: usage.scenes.size, refs: usage.refs.length})}
        </span>
      </div>
      {usage.refs.length === 0 ? (
        <EmptyState icon={MessageSquareText} title={t("usage.emptyTitle")} description={t("usage.emptyBody", {alias: doc.aliases[0] ?? ""})} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-y-auto py-1">
            {order.map((id) => (
              <div key={id} className="pb-2">
                <div className="sticky top-0 z-10 flex items-center gap-2 bg-[var(--glass-strong)] px-3 py-1.5 backdrop-blur">
                  <span className="text-xs font-medium text-foreground">{titleOf(id)}</span>
                  <span className="font-mono text-2xs text-faint-foreground">{id}</span>
                  <Pill className="ml-auto">{groups.get(id)!.length}</Pill>
                </div>
                {groups.get(id)!.map((ref, index) => {
                  const Icon = kindIcon[ref.kind];
                  const resolved = ref.expression && ref.expression !== "none" && ref.kind !== "face" ? findExpression(doc, ref.expression) : -2;
                  return (
                    <button
                      key={`${ref.path}:${ref.line}:${index}`}
                      type="button"
                      onClick={() => useNav.getState().show({workspace: "story", path: ref.path, line: ref.line})}
                      className="group flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-white/[0.04]"
                    >
                      <span className="w-10 shrink-0 text-right font-mono text-2xs text-faint-foreground tabular-nums">{ref.line}</span>
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground group-hover:text-foreground">{ref.text}</span>
                      {ref.expression && (
                        <span className={cn(
                          "inline-flex h-5 shrink-0 items-center gap-1 rounded px-1.5 font-mono text-2xs",
                          resolved === -1 ? "bg-danger/14 text-danger" : "bg-white/[0.06] text-muted-foreground",
                        )} title={resolved === -1 ? t("usage.unknownExpression") : undefined}>
                          {resolved === -1 && <TriangleAlert className="size-3" strokeWidth={1.75} />}
                          {ref.expression}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
            {order.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{t("usage.noneForFilter")}</p>}
          </div>
          <div className="w-56 shrink-0 overflow-y-auto border-l border-white/[0.06] p-3">
            <p className="mb-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">{t("usage.byExpression")}</p>
            <ul className="space-y-1.5">
              {ranked.map(([key, count]) => {
                const index = findExpression(doc, key);
                return (
                  <li key={key}>
                    <button
                      type="button"
                      disabled={index < 0}
                      onClick={() => index >= 0 && useCastUi.getState().selectExpression(index)}
                      className="w-full text-left"
                    >
                      <div className="flex items-baseline gap-2 text-2xs">
                        <span className={cn("min-w-0 flex-1 truncate", index < 0 ? "text-danger" : "text-muted-foreground")}>{index >= 0 ? doc.expressions[index]!.name : key}</span>
                        <span className="font-mono text-faint-foreground tabular-nums">{count}</span>
                      </div>
                      <div className="mt-0.5 h-1 rounded-full bg-white/[0.05]">
                        <div className={cn("h-full rounded-full", index < 0 ? "bg-danger/60" : "bg-cat-stage/60")} style={{width: `${Math.max(4, (count / top) * 100)}%`}} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {unknown.length > 0 && <p className="mt-3 text-2xs leading-relaxed text-danger">{t("usage.unknownHint", {count: unknown.length})}</p>}
            {usage.scenes.size > 0 && (
              <>
                <p className="mt-4 mb-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">{t("usage.byScene")}</p>
                <ul className="space-y-1">
                  {[...usage.scenes.entries()].map(([id, count]) => (
                    <li key={id} className="flex items-baseline gap-2 text-2xs">
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">{titleOf(id)}</span>
                      <span className="font-mono text-faint-foreground tabular-nums">{count}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
