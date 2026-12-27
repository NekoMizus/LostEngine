# Inspector manifest v1

`packages/core/extensions.ts` · `packages/editors/{extensions,source}.tsx` · [Install a layout](../humans/projects.md#install-an-inspector)

Select a local UTF-8 JSON file, at most 64 KiB. For a working 289 NPC example use `examples/extensions/npc-stats.json`. This item layout shows each `param` occurrence separately on a bronze 2h sword.

```json
{
  "version": 1,
  "id": "practice.equipment",
  "name": "Equipment",
  "revisions": [289],
  "target": "obj",
  "groups": [
    {
      "name": "Bonuses",
      "fields": [{ "name": "param", "control": "field" }]
    }
  ]
}
```

- All keys shown are required. Reject extra keys, executable hooks, unknown controls and versions. The ID is unique across installations, at most 64 characters, lowercase ASCII, starts with a letter and allows digits, `-`, `_` and dot-separated nonempty components. Exclude reserved device names.
- `target` is `npc` or `obj`. `revisions` contains supported numeric [profiles](revisions.md), including the current one for installation. Layout and group names are trimmed, 1–60 characters. Preserve array order. Allow 1–16 groups of 1–32 fields. Use each field once per manifest. Names match `^\w{1,64}$`.
- `window.studio.installExtension()` uses a native picker. The worker validates and exclusively creates `userData/extensions/<id>.json` containing `{enabled:true, manifest}`. `extensions()` returns `{entries, warnings}` after revalidation. `editExtension({kind,id})` accepts `enable`, `disable` or `remove`. Toggle writes are atomic. Removal affects only the local copy.
- Match enabled layouts by kind and revision. `record` supplies source-order rows. Missing fields stay read-only. `EditorField` applies `fieldUpdate` to the individual line. Use the existing definition draft, validation and review. Standard Fields and Source remain available if a layout is missing or invalid.
