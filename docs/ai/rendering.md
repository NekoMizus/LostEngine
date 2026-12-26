# Rendering and picking

`packages/renderer/scene.ts` · Three.js orthographic · owner `packages/editors/world.tsx`

```ts
new Viewport(canvas, assets, onBearing, maps: string[], request: (names: string[], keep: Set<string>) => void)
update(region: Region, layers: Set<Layer>, selection: Selection): void
focus(p: Point, reset = false, overhead = false): void
faceNorth(): void // Compass sets bearing to zero, preserving target, tilt and zoom.
zoom(factor: number): void
select(p: Selection): void
pick(clientX: number, clientY: number, onlyTile = false): Pick | Point | null
pickPlane(x: number, y: number, includeGaps = false): Point | null
setCollision(index: CollisionIndex | undefined, channel: 'movement' | 'projectiles'): void
pickEdge(x: number, y: number): { from: Point; direction: number } | undefined
showEdge(from: Point, to: Point, color: number): void
showRoute(route: Route | undefined, size: number, result?: RouteResult): void
pickContext(x: number, y: number): ContextHit | null
hover(points: Point[], placements: Placement[] = [], invalid: boolean | Set<Point> = false, spawn?: Definition, tint = 0xffd781): void
sculptCorners(corners: Corner[], protectedCorners: Set<Corner>, strength: number, tint?: number): void
outlineArea(points: Point[], anchor: Point, color: number, spawns?: Point[]): void
dispose(): void
```

- World tile center → `(x+0.5, land.center(p), -z-0.5)`. Bearing in radians. Calling `focus(p, true, true)` fits the active square overhead for island review.
- Camera changes recompute orthographic frustum coverage on the next frame. `coverage.ts` prioritizes visible 32×32 chunks, builds with a 16-tile margin and retains chunks within 48 tiles. Request available squares plus one surrounding ring through [state](state.md). Build in roughly 7 ms slices between chunks.
- `update` invalidates changed chunks including a two-tile border for height and colour sampling. Layer or plane changes reset all chunks. Upper levels on → through plane 3, else through selected level. Spawn markers filter to selected level. `select` refreshes highlights.
- `pick` checks scenery instances first unless onlyTile. `Pick {map, loc, matrix, geo}` uses local placement. Terrain hit → world Point on selected level. Ground hidden/miss → null if no object hit.
- Layer tools use `pickPlane` with client coordinates. `Landscape.editSurface(bounds,level)` builds an invisible height mesh on the selected plane including empty floors. Cross-square tools enable `includeGaps` to estimate a missed tile on the horizontal plane through the camera target. Check the resulting square against project maps. General Select and Sample use `pick`.
- Right release with movement under 4 CSS pixels → `pickContext` → `{point: Point, scenery: {map: string, loc: Placement}[]}`. Spawn marker hit takes priority for the tile. Scenery hits filter to the active plane and deduplicate by map and row. The editor adds stacked placements at hit anchors and tile contents.
- [Spawn inspection](state.md#individual-spawns) keeps the source selected and uses `hover` for a persistent blue destination with optional model geometry. Invalid tiles are red. Keep this preview while the pointer leaves the canvas to edit fields.
- [Directional collision](state.md#directional-collision) uses an independent mesh per chunk on the selected plane. Refresh from the live or projected index after region, plane or channel changes. Red terrain and orange scenery show movement. Violet shows projectile masks. Dashed marks indicate unknowns. Only spawn markers intercept spawn picking.
- [Route](state.md#walking-routes) uses `pickPlane` with gaps. Pass the live route and result to `showRoute` after terrain updates. The independent mesh survives brush hovers. Clicking the failed step’s destination anchor reveals its contributors. Pass `undefined` to remove the mesh.
- `pickEdge` uses the fractional edit-surface hit to choose one of eight sectors around a tile center. Call `hover` for both tiles and any preview placement before `showEdge`. The next hover clears the arrow.
- `hover` world coordinates. Invalid points or placement anchors in the supplied set are marked red. Blue indicates loading. Commit through [state](state.md). `draw()` coalesces frames. Dispose on unmount. Preserve shared [asset geometry](assets.md).
- [Sculpt](islands.md#sculpt-terrain) uses plane picking with gaps. Call `hover` for the tiles then `sculptCorners` for instanced dots at world vertices. Size and brightness indicate strength. Protected corners are gray.
- [Room](state.md#rooms) uses the Area drag gesture. After release, pick an opening on the active plane. Pass world tiles and ghost placements to `hover` with the same point references as the invalid set. Use `outlineArea` to mark the opening. Hiding the preview roof only omits those ghosts.
- Area uses `pickPlane` with gaps enabled. Call `hover` first, then `outlineArea` with opposite corners first and last. Omit spawns for the source and pass the spawn tile list for the destination. The next hover clears both outlines.

## Terrain

`packages/renderer/terrain.ts` · `new Landscape(assets,region)`

- `tile(x,z,level)` → local lookup or `emptyTile`. `height` caches per vertex. `center(p)` averages four corners. `mesh(bounds,plane,grid)` → group.
- `footprint(d,p)` in `packages/core/tools.ts` uses width/length for shapes 10/11, swaps on odd angles, otherwise 1×1. Lighting, materials, collision are previews.
