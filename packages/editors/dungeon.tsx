import { Shuffle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { dungeonDefaults, projectDungeon, type DungeonOptions, type DungeonPlan } from '../core/dungeon.ts'
import { roomCatalog } from '../core/room.ts'
import { applyDungeon, set, useStudio } from '../core/store.ts'
import { SymbolField } from './room.tsx'

function Preview({ plan }: { plan: DungeonPlan }) {
  const { layout, invalid, entrance, exit } = plan
  const { width, length, reachable, rooms, walls } = layout
  return (
    <>
      <svg
        role="img"
        aria-label="Dungeon preview, north up"
        viewBox={[-1, -1, width + 2, length + 2].join(' ')}
      >
        <g transform={'translate(0 ' + length + ') scale(1 -1)'}>
          <rect width={width} height={length} fill="#26313b" />
          <path
            fill="#698c9e"
            d={Array.from(
              reachable,
              (k) => 'M' + Math.floor(k / length) + ' ' + (k % length) + 'h1v1h-1Z',
            ).join('')}
          />
          {rooms.map((room, i) => (
            <rect key={i} x={room.x} width={room.width} y={room.z} height={room.length} fill="#9fc3ce" />
          ))}
          <path
            fill="none"
            stroke="#ffe0a8"
            strokeWidth=".14"
            strokeLinecap="square"
            d={walls
              .map(
                (w) =>
                  'M' + w.x + ' ' + (w.z + 1) + (w.shape === 2 ? 'v-1v1h1' : w.angle === 0 ? 'v-1' : 'h1'),
              )
              .join('')}
          />
          {[layout.entrance, layout.exit, invalid].map((points, i) => (
            <path
              key={i}
              fill={['#54eeac', '#ffb449', '#ff534b'][i]}
              d={points.map((p) => 'M' + p.x + ' ' + p.z + 'h1v1h-1Z').join('')}
            />
          ))}
        </g>
      </svg>
      <div>
        <b style={{ color: '#54eeac' }}>
          Entrance {entrance.x}, {entrance.z}
        </b>
        <b className="right" style={{ color: '#ffb449' }}>
          Exit {exit.x}, {exit.z}
        </b>
      </div>
      <div>
        {reachable.size} reachable tiles · {walls.length} walls
        {invalid.length > 0 && ' · Red marks conflicts'}
      </div>
    </>
  )
}

export default function DungeonEditor() {
  const { project, rectangle: area, region, map, error, busy } = useStudio()
  const catalog = useMemo(() => roomCatalog(project!), [project])
  const initial = useMemo(() => {
    const defaults = { ...dungeonDefaults }
    for (const kind of ['floor', 'wall'] as const)
      if (catalog.issue(kind, defaults[kind])) defaults[kind] = ''
    return defaults
  }, [catalog])
  const [options, update] = useState(initial)
  function patch(values: Partial<DungeonOptions>) {
    update({ ...options, ...values })
    set({ error: '' })
  }
  const square = region[map]
  const { plan, warning } = useMemo(() => {
    try {
      if (!area) throw Error('Select an area again.')
      const plan = projectDungeon(square, area, catalog, options)
      return { plan, warning: plan.issues.join(' ') }
    } catch (e) {
      return { warning: (e as Error).message }
    }
  }, [square, area, catalog, options])
  const field = (
    name: 'seed' | 'rooms' | 'min' | 'max' | 'corridor',
    label: string,
    min: number,
    max: number,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={Number.isNaN(max) ? undefined : max}
        value={Number.isNaN(options[name]) ? '' : options[name]}
        onChange={(e) => patch({ [name]: e.target.valueAsNumber })}
      />
    </label>
  )
  return (
    <>
      <div className="islandBody">
        <div className="islandPreview">
          {plan ? <Preview plan={plan} /> : <div>Adjust the settings to preview the layout.</div>}
        </div>
        <div className="islandControls">
          {area && (
            <strong>
              {map} · Plane {area.anchor.level} · {area.width}×{area.length}
            </strong>
          )}
          <div className="seedRow">
            {field('seed', 'Seed', 0, 999999)}
            <button
              title="Randomize seed"
              onClick={() => {
                const seed = Math.floor(Math.random() * 1000000)
                patch({ seed: seed === options.seed ? (seed + 1) % 1000000 : seed })
              }}
            >
              <Shuffle /> Randomize
            </button>
          </div>
          {field('rooms', 'Room count', 1, 225)}
          {field('min', 'Minimum room size', 3, 62)}
          {field('max', 'Maximum room size', 3, 62)}
          {field('corridor', 'Corridor width', 1, options.min)}
          {(['floor', 'wall'] as const).map((kind) => (
            <SymbolField
              key={kind}
              kind={kind}
              value={options[kind]}
              catalog={catalog}
              change={(value) => patch({ [kind]: value })}
            />
          ))}
          <small>
            Use flat, clear ground. The dungeon blocks every tile outside its rooms and corridors within the
            selection.
          </small>
        </div>
      </div>
      {error || warning ? (
        <p className="islandWarning" role="alert">
          {error || warning}
        </p>
      ) : (
        <p>Apply creates a single undoable draft. Review it before saving.</p>
      )}
      <footer>
        <button onClick={() => patch(initial)}>Reset</button>
        <button className="right" onClick={() => set({ panel: null, error: '' })}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={!plan || !!warning || !!busy}
          onClick={() => applyDungeon(area!, options)}
        >
          Apply
        </button>
      </footer>
    </>
  )
}
