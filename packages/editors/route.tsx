import { useLayoutEffect, useRef } from 'react'
import { Route as RouteIcon } from 'lucide-react'
import { directions, neighbor, stepChecks, terrainAt, type CollisionIndex } from '../core/collision.ts'
import { inspectEdge, set, useStudio } from '../core/store.ts'
import type { RouteOptions, RouteResult } from '../core/route.ts'
import { TerrainSource, ScenerySource } from './collision.tsx'
import { squareName, type Point } from '../formats/map.ts'

function coords(p?: Point) {
  return p ? p.x + ', ' + p.z : '—'
}

export default function RouteInspector({ index, result }: { index: CollisionIndex; result?: RouteResult }) {
  const { route, routeOptions, showFailure } = useStudio()
  const { size, limit } = routeOptions
  const failure = result?.failure
  const scroll = useRef<HTMLDivElement>(null)
  const details = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (showFailure && details.current) details.current.scrollIntoView({ block: 'nearest' })
    else if (scroll.current) scroll.current.scrollTop = 0
  }, [route, routeOptions, showFailure])
  return (
    <aside className="inspector edges routePanel">
      <div className="panelTitle">
        <RouteIcon />
        Walking route · Plane {index.level}
      </div>
      <div className="panelScroll" ref={scroll}>
        <section>
          <label>
            Actor size
            <select
              value={size}
              onChange={(e) =>
                set({ routeOptions: { limit, size: +e.target.value as RouteOptions['size'] } })
              }
            >
              <option value="1">1×1</option>
              <option value="2">2×2</option>
            </select>
          </label>
          {size === 2 && <small>Click the southwest tile of the footprint.</small>}
          <label>
            Search limit
            <select
              value={limit}
              onChange={(e) =>
                set({ routeOptions: { size, limit: +e.target.value as RouteOptions['limit'] } })
              }
            >
              {[32, 64, 128].map((n) => (
                <option key={n} value={n}>
                  {n}×{n} tiles
                </option>
              ))}
            </select>
          </label>
        </section>
        <section>
          <div className="routePoint">
            Start <strong>{coords(route?.start)}</strong>
          </div>
          <div className="routePoint end">
            Destination <strong>{coords(route?.end)}</strong>
          </div>
          <strong aria-live="polite">
            {result
              ? result.status +
                (result.distance === undefined
                  ? ''
                  : ' · ' + result.distance + (result.distance === 1 ? ' step' : ' steps'))
              : route
                ? 'Click a destination.'
                : 'Click a start tile.'}
          </strong>
          {result && (
            <small>
              {result.status === 'Unknown territory'
                ? 'Missing maps or unresolved scenery affect this search.'
                : result.status === 'Outside search limit'
                  ? 'Increase the limit or move the start closer.'
                  : 'Click another tile to start a new route.'}
            </small>
          )}
          <div className="edgeActions">
            <button
              disabled={!route?.end}
              onClick={() => route?.end && set({ route: { start: route.end, end: route.start } })}
            >
              Reverse
            </button>
            <button disabled={!route} onClick={() => set({ route: undefined })}>
              Clear route
            </button>
          </div>
        </section>
        {failure && (
          <section ref={details}>
            <strong>First {failure.step.movement.toLowerCase()} step on direct line</strong>
            <small>
              {coords(failure.from)} → {coords(failure.to)}
            </small>
            <button aria-expanded={showFailure} onClick={() => set({ showFailure: !showFailure })}>
              {showFailure ? 'Hide obstacles' : 'Show obstacles'}
            </button>
            {showFailure && <Obstacles index={index} failure={failure} size={size} />}
          </section>
        )}
        <section>
          <small>Static walking only. Use Play to check doors, NPCs, teleports and scripted movement.</small>
        </section>
      </div>
    </aside>
  )
}

function Obstacles({
  index,
  failure,
  size,
}: {
  index: CollisionIndex
  failure: NonNullable<RouteResult['failure']>
  size: RouteOptions['size']
}) {
  const { from, to, step } = failure
  const direction = directions.findIndex(([x, z]) => from.x + x === to.x && from.z + z === to.z)
  // Inspect edges works with a single tile. For a larger actor select the
  // incoming face on the swept edge.
  const checks = stepChecks(direction, size)
  const inward = (offset: number) => (offset < 0 ? 1 : offset >= size ? -1 : 0)
  return (
    <>
      {step.missing.map((name) => (
        <small key={name}>{name} unavailable</small>
      ))}
      {step.terrain
        .filter((t) => t.tile.flags & 1)
        .map((ground) => (
          <TerrainSource key={ground.map + ':' + coords(ground.at)} ground={ground} />
        ))}
      {step.rows
        .filter((b) => b.movement || b.unknown)
        .map((row) => (
          <ScenerySource key={row.map + ':' + row.loc.line} row={row} level={index.level} />
        ))}
      {size === 1 ? (
        <button
          disabled={!index.region[squareName(from.x, from.z)]}
          onClick={() => inspectEdge(from, direction)}
        >
          Inspect edges
        </button>
      ) : (
        checks.map(({ x, z, sides }) => {
          const p = { x: from.x + x, z: from.z + z, level: from.level }
          const entries = index.cells.get(p.x + ',' + p.z) ?? []
          const wall = entries.find((b) => (b.movement || b.unknown) && b.sides & sides)
          const flags = terrainAt(index, p.x, p.z)?.tile.flags ?? 0
          if (!wall && !(flags & 1) && !entries.some((b) => !b.sides)) return null
          // For a solid tile choose the nearest starting tile.
          const face = wall
            ? directions.findIndex((_, i) => !!(wall.sides & sides & (1 << i)))
            : directions.findIndex(([dx, dz]) => dx === inward(x) && dz === inward(z))
          const source = neighbor(p, face)
          return (
            <button
              key={coords(p)}
              disabled={!index.region[squareName(source.x, source.z)]}
              onClick={() => inspectEdge(source, (face + 4) % 8)}
            >
              Inspect edge at {coords(p)}
            </button>
          )
        })
      )}
    </>
  )
}
