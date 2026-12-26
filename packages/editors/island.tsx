import { Anchor, Fish, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  boat,
  checkOcean,
  defaults,
  floors,
  generateIsland,
  type Island,
  type IslandOptions,
} from '../core/island.ts'
import { applyIsland, islandConflict, set, useStudio } from '../core/store.ts'
import { symbols } from '../core/island-content.ts'

function Preview({ island, clearing }: { island: Island; clearing: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.setTransform(10, 0, 0, 10, 0, 0)
    for (const { x, z, h, surface } of island.cells) {
      const d = (x * 39 + z * 87 + x * z * 31) % 7
      const slope = h - (island.cells[(x - 1) * 64 + z + 1]?.h ?? h)
      ctx.fillStyle =
        surface === 'grass'
          ? 'hsl(108 35% ' + (40 + h * 0.54 + d * 0.6 + slope * 1.2) + '%)'
          : surface === 'sand'
            ? 'hsl(42 63% ' + (68 + d) + '%)'
            : surface === 'dock'
              ? '#9f613c'
              : '#185370'
      ctx.fillRect(x, 63 - z, 1, 1)
      if (surface === 'water' && d === 2) {
        ctx.fillStyle = '#287195'
        ctx.fillRect(x + 0.1, 63.4 - z, 0.8, 0.12)
      }
      if (surface === 'dock') {
        ctx.fillStyle = '#f1bd88'
        ctx.fillRect(x, 63 - z, 1, 0.16)
      }
    }
    ctx.strokeStyle = '#fff9dc'
    ctx.lineWidth = 0.22
    ctx.setLineDash([0.68, 0.54])
    ctx.strokeRect(32 - clearing / 2, 32 - clearing / 2, clearing, clearing)
    ctx.setLineDash([])
    if (island.ferry) {
      ctx.fillStyle = '#e9b486'
      ctx.beginPath()
      ctx.ellipse(boat.x + 1.5, 64 - boat.z - 1.5, 1, 1.7, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#753d29'
      ctx.fillRect(boat.x + 0.95, 63 - boat.z, 0.95, 1)
    }
    for (const { x, z } of island.spots) {
      ctx.beginPath()
      ctx.arc(x + 0.5, 63.5 - z, 0.87, 0, 2 * Math.PI)
      ctx.fillStyle = '#7fffe1'
      ctx.fill()
      ctx.strokeStyle = '#073b4b'
      ctx.lineWidth = 0.29
      ctx.stroke()
    }
  }, [island, clearing])
  return <canvas ref={canvas} aria-label="Island preview, north up" role="img" width="640" height="640" />
}

export function IslandEditor() {
  const s = useStudio()
  const canFish = s.project!.revision === 289
  const hasFerry = s.project!.catalog.npc?.some((d) => d.symbol === symbols.ferry)
  const initial = { ...defaults, fishing: canFish, ferry: canFish && !hasFerry }
  const [name, rename] = useState('Codexia')
  const [o, update] = useState<IslandOptions>(initial)
  const island = useMemo(() => generateIsland(o), [o])
  const robot = o.shape === 'Robot'
  const patch = (change: Partial<IslandOptions>) => update((prev) => ({ ...prev, ...change }))
  const slider = (
    field: 'width' | 'beach' | 'hills' | 'clearing',
    label: string,
    min: number,
    max: number,
    step: number,
  ) => (
    <label>
      {label}
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={o[field]}
        onChange={(e) => patch({ [field]: +e.target.value })}
      />
      <span>{o[field]}</span>
    </label>
  )
  let warning = ''
  try {
    const conflict = islandConflict(s, island.ferry)
    if (conflict) throw Error(conflict)
    checkOcean(s.region[s.map], floors(s.project!.catalog).water)
  } catch (e) {
    warning = (e as Error).message
  }
  return (
    <>
      <div className="islandBody">
        <div className="islandPreview">
          <Preview island={island} clearing={o.clearing} />
          <div>
            <span>{s.map} · 64 × 64</span>
            <span className="right">Dashed outline · building site</span>
          </div>
        </div>
        <div className="islandControls">
          <label>
            Name
            <input autoFocus maxLength={24} value={name} onChange={(e) => rename(e.target.value)} />
          </label>
          <label>
            Shape
            <select
              value={o.shape}
              onChange={(e) => patch({ shape: e.target.value as IslandOptions['shape'] })}
            >
              <option value="Robot">Robot head</option>
              <option>Organic</option>
            </select>
          </label>
          {slider('width', robot ? 'Head width' : 'Diameter', 42, 48, 2)}
          {slider('beach', 'Beach width', 1, 4, 1)}
          {slider('hills', 'Hill height', 0, 48, 2)}
          {slider('clearing', 'Building site', 6, 12, 2)}
          <div className="seedRow">
            <label htmlFor="islandSeed">Seed</label>
            <input
              id="islandSeed"
              type="number"
              min="0"
              max="999999"
              value={o.seed}
              onChange={(e) => patch({ seed: Math.min(999999, Math.max(0, Math.floor(+e.target.value))) })}
            />
            <button
              type="button"
              title="Randomize seed"
              onClick={() => patch({ seed: Math.floor(Math.random() * 1000000) })}
            >
              <Shuffle />
              Randomize
            </button>
          </div>
          <label>
            <Fish />
            Six fishing spots
            <input
              type="checkbox"
              disabled={!robot || !canFish}
              checked={robot && o.fishing}
              onChange={(e) => patch({ fishing: e.target.checked })}
            />
          </label>
          <label>
            <Anchor />
            Port Sarim ferry
            <input
              type="checkbox"
              disabled={!canFish || hasFerry}
              checked={o.ferry}
              onChange={(e) => patch({ ferry: e.target.checked })}
            />
          </label>
          <small>
            {!canFish
              ? 'Fishing and ferry require revision 289.'
              : hasFerry
                ? 'Port Sarim already serves an island. Choose a new name to add another island without a ferry.'
                : !robot
                  ? 'Fishing pools are available on the robot head.'
                  : 'Each eye and the mouth get one Net and one Lure spot when enabled.'}
          </small>
        </div>
      </div>
      <p className={warning ? 'islandWarning' : ''}>
        {warning || 'Apply creates a draft. Review the map, label and any supporting files before saving.'}
      </p>
      <footer>
        <button
          onClick={() => {
            rename('Codexia')
            update(initial)
          }}
        >
          Reset
        </button>
        <button className="right" onClick={() => set({ panel: null })}>
          Cancel
        </button>
        <button
          disabled={!!warning || !name.trim() || !!s.busy}
          className="primary"
          onClick={() => applyIsland(island, name.trim())}
        >
          Apply
        </button>
      </footer>
    </>
  )
}
