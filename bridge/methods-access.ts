import path from "node:path";
import {fileAccess} from "./access.ts";

// Files and folders the user handed the Studio this session (picked in a
// dialog, dropped on the window, or named in a setting the Studio shows), so
// GET /bridge/file may serve them (bridge/access.ts).

export const methods = {
  "access.grant": async (params: {paths?: unknown}) => {
    const paths = Array.isArray(params.paths) ? params.paths : [];
    if (paths.length > 10_000) throw Object.assign(new Error("Too many paths in one grant"), {code: "too-many"});
    const absolute = paths.filter((item): item is string => typeof item === "string" && path.isAbsolute(item));
    fileAccess.allow(...absolute);
    return {granted: absolute.length};
  },
};
