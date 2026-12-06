// @prisx/prismatix-studio-sdk runtime shim. Studio itself provides the `studio`
// object passed to `activate`; these helpers only make an entry easier to
// write and type. Bundle them into the entry like any other import.

/** @param {import("./index.js").Activate} activate */
export function defineStudioExtension(activate) {
  if (typeof activate !== "function") throw new TypeError("defineStudioExtension takes the activate(studio) function");
  return activate;
}

/** @type {readonly import("./index.js").StudioPermission[]} */
export const studioPermissions = Object.freeze(["project.read", "project.write"]);
