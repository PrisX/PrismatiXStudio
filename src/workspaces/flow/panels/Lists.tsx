import {useMemo, useState, type ReactNode} from "react";
import {ChevronRight, CircleCheck, Crosshair, Flag, OctagonAlert, TriangleAlert, Variable} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {useProject} from "@/lib/project/store";
import {EmptyState, Pill, SearchInput} from "@/components/studio/primitives";
import type {FlowGraph, FlowProblem, VariableSummary} from "@/lib/flow/graph";
import {isValidId} from "@/lib/flow/index-edit";
import {useFlowUi} from "../ui";
import {addLabelTo, appendLines, openInStory, setEntry} from "../actions";

// Variables, Endings and Problems: project-wide lists, each row a way into the
// graph (select and centre) or into the Story (double-click / line number).

function reveal(sceneId: string) {
  const ui = useFlowUi.getState();
  ui.select({type: "scene", id: sceneId});
  ui.focusNode(sceneId);
}

function VariableRow({variable, graph, open, onToggle}: {variable: VariableSummary; graph: FlowGraph; open: boolean; onToggle(): void}) {
  const t = useT(flowMessages);
  const highlighted = useFlowUi((state) => state.variable === variable.name);
  const sets = variable.uses.filter((use) => use.kind === "set").length;
  const reads = variable.uses.filter((use) => use.kind === "read").length;
  const declared = variable.declarations.length > 0 || variable.catalog;
  return (
    <div className="hairline-b">
      <div className="flex items-center gap-1 pr-2">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-2 text-left">
          <ChevronRight className={cn("size-3 shrink-0 text-faint-foreground transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-mono text-xs text-foreground">{variable.name}</span>
              {variable.type && <span className="font-mono text-[10px] text-cat-system">{variable.type}</span>}
              {variable.scope === "profile" && <span className="font-mono text-[10px] text-cat-stage">profile</span>}
            </span>
            <span className="flex items-center gap-2 text-2xs text-faint-foreground">
              {variable.value !== undefined && <span className="truncate font-mono">= {variable.value}</span>}
              <span>{t("variables.set", {count: sets})}</span>
              <span>{t("variables.read", {count: reads})}</span>
              {!declared && <span className="text-warning">{t("variables.notDeclared")}</span>}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-pressed={highlighted}
          title={t("variables.filter")}
          aria-label={t("variables.filter")}
          onClick={() => useFlowUi.getState().setVariable(highlighted ? null : variable.name)}
          className={cn("flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.07]", highlighted ? "text-warning" : "text-faint-foreground hover:text-foreground")}
        >
          <Crosshair className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      {open && (
        <div className="pb-2 pl-6 pr-2">
          {variable.catalog && <p className="py-0.5 text-2xs text-faint-foreground">{t("variables.catalog")}</p>}
          {[...variable.declarations.map((item) => ({...item, kind: "declare" as const, section: null})), ...variable.uses].map((use, index) => (
            <button
              key={index}
              type="button"
              onClick={() => reveal(use.sceneId)}
              onDoubleClick={() => openInStory(use.sceneId, {line: use.line})}
              className="flex h-6 w-full items-center gap-2 rounded px-1 text-left hover:bg-white/[0.05]"
            >
              <span className={cn("w-12 shrink-0 text-2xs", use.kind === "set" ? "text-cat-flow" : use.kind === "declare" ? "text-cat-system" : "text-muted-foreground")}>
                {t(`variables.kind.${use.kind}` as const)}
              </span>
              <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">{graph.byId.get(use.sceneId)?.title ?? use.sceneId}</span>
              <span
                role="link"
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation();
                  openInStory(use.sceneId, {line: use.line});
                }}
                className="shrink-0 font-mono text-[10px] tabular-nums text-faint-foreground hover:text-foreground"
              >
                {use.line}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function VariablesTab({graph}: {graph: FlowGraph}) {
  const t = useT(flowMessages);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const list = useMemo(() => {
    const lowered = query.trim().toLowerCase();
    return lowered ? graph.variables.filter((item) => item.name.toLowerCase().includes(lowered)) : graph.variables;
  }, [graph.variables, query]);
  if (graph.variables.length === 0)
    return <EmptyState icon={Variable} title={t("variables.empty.title")} description={t("variables.empty.body")} />;
  return (
    <div>
      <div className="p-2">
        <SearchInput value={query} onChange={setQuery} placeholder={t("variables.search")} />
      </div>
      {list.map((variable) => (
        <VariableRow
          key={variable.name}
          variable={variable}
          graph={graph}
          open={open.has(variable.name)}
          onToggle={() => setOpen((current) => {
            const next = new Set(current);
            if (next.has(variable.name)) next.delete(variable.name);
            else next.add(variable.name);
            return next;
          })}
        />
      ))}
    </div>
  );
}

export function EndingsTab({graph}: {graph: FlowGraph}) {
  const t = useT(flowMessages);
  if (graph.endings.length === 0)
    return <EmptyState icon={Flag} title={t("endings.empty.title")} description={t("endings.empty.body")} />;
  const order = new Map(graph.scenes.map((scene) => [scene.id, scene.order]));
  const endings = [...graph.endings].sort((a, b) => (order.get(a.sceneId) ?? 0) - (order.get(b.sceneId) ?? 0) || a.line - b.line);
  return (
    <div className="py-1">
      <p className="px-3 py-1.5 text-2xs text-faint-foreground">{t("endings.count", {count: endings.length})}</p>
      {endings.map((ending) => {
        const scene = graph.byId.get(ending.sceneId);
        return (
          <button
            key={`${ending.sceneId}:${ending.line}`}
            type="button"
            onClick={() => reveal(ending.sceneId)}
            onDoubleClick={() => openInStory(ending.sceneId, {line: ending.line})}
            className="flex min-h-8 w-full items-center gap-2 px-3 py-1 text-left hover:bg-white/[0.04]"
          >
            <Flag className="size-3.5 shrink-0 text-cat-effect" strokeWidth={1.75} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs text-foreground">{scene?.title ?? ending.sceneId}</span>
              <span className="flex items-center gap-1.5 text-2xs text-faint-foreground">
                {ending.section && <span className="font-mono text-cat-flow">*{ending.section}</span>}
                {ending.kind === "next-last" && <span>{t("endings.nextLast")}</span>}
                {ending.conditional && <span className="text-warning">{t("endings.conditional")}</span>}
              </span>
            </span>
            <span
              role="link"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                openInStory(ending.sceneId, {line: ending.line});
              }}
              className="shrink-0 font-mono text-[10px] tabular-nums text-faint-foreground hover:text-foreground"
            >
              {ending.line}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function FixButton({children, onClick}: {children: ReactNode; onClick(): void}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="h-6 rounded-md bg-white/[0.07] px-2 text-2xs text-foreground hover:bg-white/[0.12]"
    >
      {children}
    </button>
  );
}

function ProblemRow({graph, problem}: {graph: FlowGraph; problem: FlowProblem}) {
  const t = useT(flowMessages);
  const ui = useFlowUi.getState;
  const scene = graph.byId.get(problem.sceneId);
  const edge = problem.edgeId ? graph.edgesById.get(problem.edgeId) : undefined;
  const fixes: ReactNode[] = [];
  const selectEdge = () => {
    if (!edge) return;
    ui().select({type: "edge", id: edge.id});
    ui().setTab("inspector");
    ui().focusNode(edge.sceneId);
  };
  switch (problem.kind) {
    case "broken-scene":
      if (problem.name && isValidId(problem.name) && useProject.getState().storyIndex)
        fixes.push(<FixButton key="create" onClick={() => ui().openDialog({kind: "newScene", chapterId: scene?.chapterId ?? null, after: problem.sceneId, id: problem.name})}>{t("fix.createScene")}</FixButton>);
      fixes.push(<FixButton key="retarget" onClick={selectEdge}>{t("fix.retarget")}</FixButton>);
      break;
    case "broken-label":
      if (edge?.target && problem.name) fixes.push(<FixButton key="label" onClick={() => void addLabelTo(edge.target!, problem.name!)}>{t("fix.addLabel")}</FixButton>);
      fixes.push(<FixButton key="retarget" onClick={selectEdge}>{t("fix.retarget")}</FixButton>);
      break;
    case "after-last":
      fixes.push(<FixButton key="retarget" onClick={selectEdge}>{t("fix.retarget")}</FixButton>);
      break;
    case "missing-label":
      if (problem.name) fixes.push(<FixButton key="label" onClick={() => void addLabelTo(problem.sceneId, problem.name!)}>{t("fix.addLabel")}</FixButton>);
      break;
    case "runs-off":
      if (scene && scene.order < graph.scenes.length - 1) fixes.push(<FixButton key="next" onClick={() => void appendLines(problem.sceneId, undefined, ["[jump scene=next]"])}>{t("fix.addNext")}</FixButton>);
      fixes.push(<FixButton key="end" onClick={() => void appendLines(problem.sceneId, undefined, ["[end]"])}>{t("fix.addEnd")}</FixButton>);
      break;
    case "no-entry":
      if (graph.scenes[0]) fixes.push(<FixButton key="entry" onClick={() => void setEntry(graph.scenes[0]!.id)}>{t("fix.setEntry")}</FixButton>);
      break;
    default:
      break;
  }
  const Icon = problem.severity === "error" ? OctagonAlert : TriangleAlert;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => (edge ? selectEdge() : scene && reveal(scene.id))}
      onDoubleClick={() => scene && openInStory(scene.id, {line: problem.line})}
      onKeyDown={(event) => {
        if (event.key === "Enter" && scene) reveal(scene.id);
      }}
      className="hairline-b flex cursor-default gap-2 px-3 py-2 hover:bg-white/[0.03]"
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", problem.severity === "error" ? "text-danger" : "text-warning")} strokeWidth={1.75} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs leading-snug text-foreground">{t(`problem.${problem.kind}` as const, {name: problem.name ?? ""})}</p>
        <p className="flex items-center gap-1.5 text-2xs text-faint-foreground">
          <span className="truncate">{scene?.title ?? problem.sceneId}</span>
          {problem.line !== undefined && <span className="font-mono tabular-nums">:{problem.line}</span>}
        </p>
        {problem.kind === "unreachable" && <p className="text-2xs leading-snug text-faint-foreground">{t("problem.unreachable.hint")}</p>}
        {fixes.length > 0 && <div className="flex flex-wrap gap-1 pt-0.5">{fixes}</div>}
      </div>
    </div>
  );
}

export function ProblemsTab({graph, complete}: {graph: FlowGraph; complete: boolean}) {
  const t = useT(flowMessages);
  const [kind, setKind] = useState<"all" | "error" | "warning">("all");
  const errors = graph.problems.filter((problem) => problem.severity === "error").length;
  const warnings = graph.problems.length - errors;
  if (graph.problems.length === 0)
    return (
      <EmptyState icon={CircleCheck} title={t("problems.empty.title")} description={complete ? t("problems.empty.body") : t("problems.pending")} />
    );
  const list = graph.problems.filter((problem) => kind === "all" || problem.severity === kind).slice(0, 400);
  return (
    <div>
      <div className="hairline-b flex items-center gap-1 px-2 py-1.5">
        {(["all", "error", "warning"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setKind(option)}
            className={cn("h-6 rounded-md px-2 text-2xs", kind === option ? "bg-white/[0.1] text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {option === "all" ? <Pill>{graph.problems.length}</Pill> : option === "error" ? <Pill tone="danger">{errors}</Pill> : <Pill tone="warning">{warnings}</Pill>}
          </button>
        ))}
        {!complete && <span className="ml-auto truncate text-2xs text-faint-foreground">{t("problems.pending")}</span>}
      </div>
      {list.map((problem) => <ProblemRow key={problem.id} graph={graph} problem={problem} />)}
    </div>
  );
}
