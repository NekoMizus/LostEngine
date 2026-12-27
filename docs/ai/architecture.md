# Packages

```text
apps/desktop/App.tsx → React editors → Zustand store
  → window.studio → preload.ts → main.ts → worker.ts
  → Workspace | DiskCache | fullBuild
```

| Root | Entry points |
| --- | --- |
| `apps/desktop/` | `App.tsx` menus, keys, modals, layout. `main.ts` dialogs, paths, worker requests, play lifecycle. |
| `packages/core/` | `api.ts` contracts, `store.ts` state/actions, `tools.ts` group/brush math, `project.ts` SQLite/Content, `files.ts` file guards, `team.ts` [project actions](desktop-api.md) |
| `packages/editors/` | `world.tsx` pointer tools, `panels.tsx` outliner/browser/inspector, `source.tsx` drafts, `animation.tsx` playback, `art.tsx` [art tools](art.md), `cache.tsx` inspection |
| `packages/ui/` | `widgets.tsx` shared controls, previews, AssetContext. `studio.css` layout/themes, `team.css` project dialogs |
| `packages/renderer/` | `scene.ts` viewport, `terrain.ts` landscape, `assets.ts` Three.js resources |
| `packages/formats/` | `map.ts` JM2, `definitions.ts` catalog, `records.ts` fields, `model.ts` OB2, `animation.ts` poses |
| `packages/revisions/` | `index.ts` profiles/codecs, `detect.ts` source detection |
| `packages/packer/` | `maps.ts` encoding, `build.ts` map export, `full.ts` 289/291 compilation, `runtime.ts` trusted inputs, `cli.ts` and `full-cli.ts` |
| `packages/cache/` | `disk.ts` sectors, `container.ts` unpacking, `definitions.ts` opcode readers |

Renderer file operations use [Desktop](desktop-api.md). Extend interface → preload → main routing → worker → provider. Keep Node I/O outside React. Vite builds `dist/ui`. `build.mjs` bundles Electron entries and optional [runtime adapters](revisions.md#runtime-adapters). `runtime.mjs` builds separate normal and instrumented [playtest runtimes](playtesting.md).
