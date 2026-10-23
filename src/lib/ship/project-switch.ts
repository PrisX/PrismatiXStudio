import {useProject} from "@/lib/project/store";
import {useIds} from "./ids";
import {useShipOptions} from "./pipeline";
import {useTasks} from "./tasks";

// Tasks, Ship options and the Story identity check belong to the project
// that was open: opening another (or closing it) cancels what still runs and
// forgets the results, so the Ship and Play workspaces never show the
// previous project's builds, packages or reports.

useProject.subscribe((state, previous) => {
  if (state.root === previous.root) return;
  const tasks = useTasks.getState();
  for (const task of Object.values(tasks.tasks)) if (task.status === "running") void tasks.cancel(task.key);
  useTasks.setState({tasks: {}});
  useShipOptions.getState().reset();
  useIds.setState({status: "unknown", checkedAt: null, reports: [], diagnostics: [], sync: null, syncDiagnostics: [], busy: null});
});
