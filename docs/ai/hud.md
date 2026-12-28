# Minimap HUD

[Author and player workflow](../humans/hud.md) · [Desktop API](desktop-api.md) · [Full build](packing.md#fullbuild)

## Review and save

All editable Content profiles. `packages/core/{hud,create-hud,project}.ts` own the types, resolver and worker transaction. `packages/editors/hud.tsx` opens from **UI → HUD Designer**. The renderer keeps one in-memory `hudDraft` across dialogs for the current root and revision.

```ts
const source = await window.studio.readHud()
const draft: HudDraft = {
  base: source.base,
  design: source.design ?? starterHud(),
  starters: [],
}
const review = await window.studio.previewHud(draft)
// After inspecting review.patches and review.warnings
await window.studio.saveHud(review.reviewId)
```

- `readHud(): Promise<HudSource>` returns the layout and text fingerprint (both null if absent), integer and boolean varps, registered varbits, sprite symbols, callable procedures, prayer rows and unavailable action reasons. `maxima` maps boolean and varbit metrics to suggested limits based on inclusive bit widths, capped at 2147483647. Omit presets for unsupported bindings, such as special attack on 225. Read frames through `sheet('sprite', symbol)`.
- `previewHud` clones the draft, validates against Content, resolves exact dependencies and returns a fresh ID. `starters` lists new procedure names bound to actions. A starter creates `scripts/general/scripts/<name>.rs2`. Existing procedures require one unambiguous no-argument, no-result `[proc,hud_name]`. The source editor owns subsequent edits.
- `saveHud(id)` consumes the current review, resolves again and compares patches, dependencies and warnings. Publish all changes as one [backed-up batch](backups.md). Returns the layout path. A stale base requires reopening. Raw save patches cannot edit the layout or preferences.
- `play(true, {draft: {hudReviewId: review.reviewId}})` on 289/291 revalidates both roots before applying the reviewed batch only to the private copy. This leaves the review available for save.

## Layout and bindings

`packages/formats/hud.ts` defines the exact version 1 schema. `scripts/general/configs/hud.json` is UTF-8 JSON, at most 256 KiB. Missing file or `{"version":1,"orbs":[]}` disables the overlay. A new design starts with suggested orbs until saved. Up to 16 orbs in drawing order, last on top.

- Each `HudOrb` has a stable lowercase ID, name, tooltip and integer center `x,y` in the 249 × 160 panel beginning at client X 516. Diameter `size` is 20–48. `positionOrb` clamps the rim and numeric label. Optional snapping uses center (132, 84) and radius 92.
- `icon` is null or a sprite symbol and zero-based frame. Check the sheet and metadata, nonempty pixels and 64 × 64 limit. Colors `fill, border, background, active` use six-digit hex. `meter` controls the bottom-up fill, `number` is `value | percent | hidden`, `low` is a 0–100 threshold with 0 disabling it.
- `metric` accepts null, `stat:name`, `base:name`, `varp:name`, `varbit:name`, `run` or `special`. `maximum` accepts a metric or a positive signed 32-bit integer. Run and special values floor the raw energy divided by 100 and 10 respectively. A zero or negative maximum yields an empty meter.
- Each of up to eight ordered actions has a positive signed 32-bit ID, label and `kind` of `run | special | prayers | script`. Only script actions carry `procedure` matching `^hud_[a-z][a-z0-9_]{0,35}$`. `primary` is an action ID or 0. `selectable` allows player overrides. Missing saved IDs fall back to the designer choice.
- Append permanent integer varps `hud_<id>_default` (selectable) and `hud_<id>_prayers` (quick prayers) to `scripts/general/configs/hud_prefs.varp` and `pack/varp.pack`. Keep IDs on removal. The prayer bit index follows the interface's `prayerN` variable. Resolve levels, membership and conflicts from `prayers.dbrow`. Up to 30 contiguous buttons.

## Player integration

Full builds resolve the copied sources into `data/hud.json` including sprite pixels and prayer rows, or JSON `null`. This file is in the fixed 289 game and release inventory. `runtime.mjs` bundles `apps/desktop/hud-server.mjs` and `hud-player.ts` alongside normal and debug runtimes. Only a live HUD changes the temporary client template. Readiness loads bindings without serving the operator's template.

The browser subscribes with a `hud:hello` text frame on the logged-in game socket. `hudChannel` sends an initial public layout and state and then changed state only. Incoming `hud:` JSON is capped at 256 bytes including prefix. Requests select an orb and `use` (optional action ID), `default` (ID, 0 restores) or `prayers` (mask). Only the server resolves actions for the connected player. Process after normal decoding within the user event limit. Binary packets are unchanged.

The server runs existing button handlers for run, special attack and prayer changes. Preflight quick prayers before replacing the active set. Matching active and selected masks toggle off. Custom procedures use protected player context. Restart Play for layout or binding changes. The normal [script reload rules](playtesting.md#draft-and-reload) apply to changes inside existing procedures.
