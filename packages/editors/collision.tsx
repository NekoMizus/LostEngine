import { useContext, useMemo, useRef, useLayoutEffect } from 'react'
import { Shield, RotateCcw, RotateCw } from 'lucide-react'
import { AssetContext } from '../ui/widgets.tsx'
import { applyFix, go, inspectEdge, set, stageFix, useStudio, world } from '../core/store.ts'
import {
  compass,
  fitsWall,
  inspectStep,
  neighbor,
  type CollisionIndex,
  type Obstacle,
} from '../core/collision.ts'
import { origin, squareName } from '../formats/map.ts'

function WallActions({ row }: { row: Obstacle }) {
  const assets = useContext(AssetContext)
  const { map, loc } = row
  const choices = useMemo(
    () =>
      [...assets.definitions.values()]
        .filter((d) => d.id !== loc.id && fitsWall(d, loc.shape, assets.names))
        .sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [assets, loc],
  )
  return (
    <>
      <div className="edgeActions">
        <button
          title="Rotate wall left"
          onClick={() => stageFix(map, { kind: 'rotate', loc, turns: -1 }, assets)}
        >
          <RotateCcw />
          Left
        </button>
        <button
          title="Rotate wall right"
          onClick={() => stageFix(map, { kind: 'rotate', loc, turns: 1 }, assets)}
        >
          <RotateCw />
          Right
        </button>
        <button onClick={() => stageFix(map, { kind: 'remove', loc }, assets)}>Remove</button>
      </div>
      <select
        aria-label={'Replace wall row ' + loc.line}
        value=""
        disabled={!choices.length}
        onChange={(e) => stageFix(map, { kind: 'replace', loc, id: +e.target.value }, assets)}
      >
        <option value="" disabled>
          {choices.length ? 'Replace wall…' : 'No compatible replacements'}
        </option>
        {choices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.symbol} · {d.id}
          </option>
        ))}
      </select>
    </>
  )
}

export default function CollisionInspector({
  index,
  projected,
}: {
  index: CollisionIndex
  projected: CollisionIndex
}) {
  const assets = useContext(AssetContext)
  const { direction, selection: from, collisionPreview: preview } = useStudio()
  const to = neighbor(from, direction)
  const result = inspectStep(index, from, to)
  const reverse = inspectStep(index, to, from)
  const after = preview && inspectStep(projected, from, to)
  const fix = preview?.fix
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [preview, from, direction])
  function description() {
    if (!fix) return ''
    if (fix.kind === 'terrain') {
      const o = origin(preview!.map)
      return (fix.block ? 'Block' : 'Clear') + ' terrain · ' + (o.x + fix.at.x) + ', ' + (o.z + fix.at.z)
    }
    const row = ' · ' + preview!.map + ' · Row ' + fix.loc.line
    if (fix.kind === 'rotate') return (fix.turns > 0 ? 'Rotate right' : 'Rotate left') + row
    if (fix.kind === 'remove') return 'Remove wall' + row
    return 'Replace with ' + assets.definitions.get(fix.id)?.symbol + row
  }
  return (
    <aside className="inspector edges">
      <div className="panelTitle">
        <Shield />
        Collision · Plane {index.level}
      </div>
      <div className="panelScroll" ref={scroll}>
        <section>
          <small>Click a tile side or corner to inspect a step.</small>
          <div className="edgeActions">
            <strong>
              {from.x}, {from.z} → {to.x}, {to.z}
            </strong>
            <select
              className="right"
              aria-label="Step direction"
              value={direction}
              onChange={(e) => inspectEdge(from, +e.target.value)}
            >
              {compass.map((name, i) => (
                <option value={i} key={i}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="edgeResults" aria-live="polite">
            <small>Step</small>
            <small>Movement</small>
            <small>Projectiles</small>
            {[result, reverse].map((step, i) => (
              <div className="edgeLine" key={i}>
                <span>{i ? 'Back' : 'Out'}</span>
                <b data-state={step.movement}>{step.movement}</b>
                <b data-state={step.projectiles}>{step.projectiles}</b>
              </div>
            ))}
            {after && (
              <div className="edgeLine">
                <span>After</span>
                <b data-state={after.movement}>{after.movement}</b>
                <b data-state={after.projectiles}>{after.projectiles}</b>
              </div>
            )}
          </div>
          <button
            disabled={!index.region[squareName(to.x, to.z)]}
            onClick={() => inspectEdge(to, (direction + 4) % 8)}
          >
            Reverse step
          </button>
          {result.missing.map((map) => (
            <div key={map}>{map} unavailable</div>
          ))}
          {preview && (
            <div className="edgePreview">
              <strong>Preview · {description()}</strong>
              <div className="edgeActions">
                <button className="primary" onClick={() => applyFix(preview, assets)}>
                  Apply
                </button>
                <button onClick={() => set({ collisionPreview: undefined })}>Cancel</button>
              </div>
            </div>
          )}
        </section>
        {result.terrain.map((ground) => {
          const { at, map, tile } = ground
          const blocked = !!(tile.flags & 1)
          return (
            <section key={map + ':' + at.x + ',' + at.z}>
              <TerrainSource ground={ground} />
              {at.level <= 3 && (
                <button onClick={() => stageFix(map, { kind: 'terrain', at, block: !blocked }, assets)}>
                  {blocked ? 'Clear terrain' : 'Block terrain'}
                </button>
              )}
            </section>
          )
        })}
        {result.rows.map((row) => {
          const { map, loc, def } = row
          const p = world(loc, map)
          return (
            <section key={map + ':' + loc.line}>
              <ScenerySource row={row} level={index.level} />
              <small>
                Shape {loc.shape} · {loc.angle * 90}°
                {def &&
                  loc.shape >= 9 &&
                  loc.shape < 22 &&
                  ' · ' + (def.fields.width ?? 1) + '×' + (def.fields.length ?? 1) + ' base'}
              </small>
              <div>
                {row.unknown
                  ? 'Unknown collision'
                  : row.projectiles
                    ? 'Blocks movement and projectiles'
                    : row.movement
                      ? 'Blocks movement only'
                      : 'Nonblocking wall'}
              </div>
              {def && (
                <small>
                  Shared definition · blockwalk={def.fields.blockwalk ?? 'yes'} · blockrange=
                  {def.fields.blockrange ?? 'yes'}
                  {loc.shape === 22 ? ' · Active ground decoration' : ''}
                </small>
              )}
              <button onClick={() => void go(p)}>Jump to row {loc.line}</button>
              {loc.shape < 4 && <WallActions row={row} />}
            </section>
          )
        })}
        <section>
          <small>
            Static collision only. Shared properties affect every placement. Edits here change only the chosen
            map row.
          </small>
        </section>
      </div>
    </aside>
  )
}

export function TerrainSource({ ground }: { ground: ReturnType<typeof inspectStep>['terrain'][number] }) {
  const { map, at, tile, link } = ground
  const o = origin(map)
  return (
    <>
      <strong>
        Terrain · {o.x + at.x}, {o.z + at.z}
      </strong>
      {at.level > 3 ? (
        <small>Bridge · No source plane above 3</small>
      ) : (
        <small>
          {map} · Plane {at.level} · Flags {tile.flags}
          {tile.flags & 1 ? ' · Movement blocked (bit 1)' : ''}
          {link & 2 ? ' · Bridge (plane 1, bit 2)' : ''}
        </small>
      )}
    </>
  )
}

export function ScenerySource({ row, level }: { row: Obstacle; level: number }) {
  const { map, loc, def } = row
  const p = world(loc, map)
  return (
    <>
      <strong>
        {def?.symbol ?? 'Unresolved scenery'} · ID {loc.id}
      </strong>
      <small>
        {map} · {p.x}, {p.z} · Plane {loc.level} · Row {loc.line}
        {loc.level !== level ? ' · Bridge' : ''}
      </small>
    </>
  )
}
