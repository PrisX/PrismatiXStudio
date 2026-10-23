# Studio extension demo

Two project-local extensions to copy into a PrismatiX project:

- `Extensions/demo-inspector/`: Studio only (`schemaRevision: 2`, no `entry`).
  It labels `*.demo.json` files as "Demo model", draws them in the Assets
  inspector (light and dark), and lists a model's poses for dropdowns
  (`demo-inspector:poses`). It may only read project files.
- `Extensions/demo-motions/`: a game command, `demoMotions.play`, whose
  `motion` parameter takes its options from the model file
  (`optionsFrom` with the pointer `/motions`) and whose `pose` parameter asks
  the provider above.

To try it, copy `Extensions/` and `Assets/Demo/` into a project, add both
manifests to `prismatix.json`:

```json
"extensions": [
  "Extensions/demo-inspector/demo-inspector.pxextension",
  "Extensions/demo-motions/demo-motions.pxextension"
]
```

and write `[demoMotions.play model=Assets/Demo/hero.demo.json motion=wave]` in
a Story file. Studio asks before running demo-inspector's code the first time.
