# Commands and environment

Repo root · Node ≥24 + npm · desktop requires display + WebGL 2.

```sh
npm ci
npm start
```

`npm start` → `npm run build` (Vite + `node build.mjs`) → `electron .`. [Test commands](testing.md) · [Docs build](../guide.md)

## Pack

```text
npm run pack -- <Content> <output|-> [maps.crc]
npm run pack:full -- <Content> <output>
```

```sh
# Validate edited sources, no export
npm run pack -- .ai/LostCity/Content -
# Compare unmodified 289 fixtures only
npm run pack -- .ai/LostCity/Content - .ai/LostCity/Engine/data/raw/maps.crc
# Export maps or compile full 289 project
npm run pack -- .ai/LostCity/Content .lostengine/builds
npm run pack:full -- .ai/LostCity/Content .lostengine/builds
```

Use output outside Content. Map CLI creates parent unless `-`. Full CLI runs `node build.mjs` first, always takes output path. Both print [BuildResult](packing.md). Errors exit nonzero.

## Managed game data

After [staging and activation](releases.md), use `node start.mjs /path/to/operator --releases /path/to/releases` from the matching local game installation. Stop with Ctrl+C before switching.

## Environment

- `LOSTENGINE_CONTENT` → startup root and desktop test input. Fallback order is Electron userData `last-project.txt` → `.ai/LostCity/Content` at app startup. CLI requires explicit paths.
- `LOSTENGINE_STANDALONE=1` at build → omit 289 bridge. Editing + map pack available.
- Trusted `.ai/LostCity/Engine` revision 289 at build → optional compile. Play additionally needs `public/client`, `view/client.ejs`, `data/config/private.pem` there. Never commit local keys. World binds `127.0.0.1` on ephemeral port.
- Desktop outputs → Electron userData `builds/`. Full builds ~190 MB each, player saves inside build.
- Project tools use separate userData paths for [save history](backups.md) (`saves.sqlite`), [map recovery](recovery.md) (`draft-*.json.gz`), [profile hints](revisions.md) (`profile-*.json`) and [inspectors](extensions.md) (`extensions/`). [Git Changes](git.md) uses an optional local `git` executable on `PATH`.
