# @prisx/prismatix-studio-sdk

Types and a small runtime shim for the **Studio side** of a PrismatiX
extension: code PrismatiX Studio runs while you edit a project, never in the
game. (Private for now; Studio's repository is its home.)

## The manifest

A Studio side needs `schemaRevision: 2` and a `studio` object. Without an
`entry`, the extension is Studio-only and nothing of it reaches the game.

```json
{
  "format": "PrismatiXExtension",
  "schemaRevision": 2,
  "id": "live2d-tools",
  "version": "1.0.0",
  "requiredEngineVersion": ">=0.1.0",
  "studio": {
    "entry": "dist/studio.js",
    "requiredStudioVersion": ">=0.1.0",
    "permissions": ["project.read"],
    "contributes": {
      "assetTypes": [{"id": "live2d.model", "displayName": "Live2D model", "patterns": ["*.model3.json"]}],
      "inspectors": [{"assetType": "live2d.model", "displayName": "Live2D preview"}],
      "parameterOptions": [{"id": "motions", "displayName": "Motions"}],
      "importers": [{"id": "model", "displayName": "Live2D model", "pick": "directory"}]
    }
  }
}
```

- `assetTypes` label files in the Assets browser by file-name glob; no code runs for that.
- `inspectors` draw a file of one of your asset types (or a built-in kind:
  `image`, `audio`, `video`, `font`, `text`) inside the Assets inspector.
- `parameterOptions` fill dropdowns of command and Action parameters that say
  `"optionsFrom": {"provider": "<extension id>:<id>"}`. An installed package's
  extension id has its owner: `owen/live2d-tools:motions`.
- `importers` add items to the Assets import menu ("Add Live2D model…"). The
  user picks a folder (`"pick": "directory"`) or files (`"pick": "files"`,
  with `accept` globs); the Studio side reads what was picked and answers with
  a plan: the project folder to create, which picked files go where in it,
  and notes. Studio shows the plan, the user may rename the folder, and Studio
  copies the files itself, so an importer needs no `project.write`.
- `permissions`: `project.read` (read project files) and `project.write`
  (create or overwrite project files). There is no network and no access
  outside the project. `writeFile` also refuses hidden files and folders
  (`.git`, `.vscode`, ...), `NativeUserFiles/`, `node_modules/`,
  `package.json`, executables and native libraries (`.dll`, `.so`, `.exe`,
  `.sh`, ...), since those run outside the sandbox.

## The entry

`studio.entry` is one built ES module (bundle your imports into it) that
exports `activate(studio)`:

```js
import {defineStudioExtension} from "@prisx/prismatix-studio-sdk";

export const activate = defineStudioExtension((studio) => {
  studio.inspectors.register("live2d.model", {
    async mount(element, ctx) {
      const model = JSON.parse(await ctx.readText(ctx.asset.path));
      element.textContent = `${Object.keys(model.FileReferences?.Motions ?? {}).length} motion groups`;
    },
  });

  studio.parameterOptions.register("motions", async (ctx) => {
    const path = ctx.parameters.model;
    if (typeof path !== "string") return [];
    const model = JSON.parse(await ctx.readText(path));
    return Object.keys(model.FileReferences?.Motions ?? {}).map((value) => ({value}));
  });

  studio.importers.register("model", async ({source}) => {
    const model = source.files.find((file) => file.path.endsWith(".model3.json"));
    if (!model) throw new Error("The folder has no .model3.json");
    const json = JSON.parse(await source.readText(model.path));
    // ...the files json.FileReferences names, relative to the model3.json
    return {
      folder: `Assets/Live2D/${source.name}`,
      files: [{from: model.path, to: model.path.split("/").pop()}],
      open: model.path.split("/").pop(),
      notes: json.FileReferences?.Physics ? [{level: "warning", message: "Physics is not played yet."}] : [],
    };
  });
});
```

The full API is in `index.d.ts`: `studio.inspectors`, `studio.parameterOptions`,
`studio.importers` and `studio.project` (`readFile`, `readText`, `list`, `writeFile`).

## How Studio runs it

- In a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin) with a
  Content-Security-Policy of `default-src 'none'`: no network, no Studio DOM,
  no Studio storage. Studio hands the entry's text in and the frame imports it
  from a `blob:` URL; the frame never learns how Studio reaches the disk.
- Every file call goes through Studio, which checks the manifest's permissions
  and that the path is project-relative (no absolute paths, no `..`). A call
  without the permission rejects with an error that names it.
- Each user is asked once before an extension's Studio side first runs on
  their computer, per permission set; a version asking for more asks again.
  The answer lives in their Studio settings, not in the project.
- An importer reads the picked files only while it plans, and only those Studio
  listed; Studio checks the plan (folder and paths inside the project, every
  `from` a picked file) before showing it.
- One frame per extension serves parameter options and importers; each inspector gets its
  own frame, sized by Studio, with `color-scheme` and
  `<html data-theme="light|dark">` following Studio's theme.
- What `activate`, an inspector or a provider throws is shown in the
  Extensions workspace (Studio extensions); Studio itself keeps working.

A working example lives in `examples/studio-extension-demo/` of Studio's repository.
