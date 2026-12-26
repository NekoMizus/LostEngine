import { Shuffle, X } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { forest, biomeCatalog, projectBiome, type BiomeOptions, type BiomePlan } from '../core/biome.ts'
import { applyBiome, pendingFishingIds, set, useStudio } from '../core/store.ts'
import { maxSpacing, stroke, type BrushCell } from '../core/tools.ts'
import type { Definition } from '../formats/definitions.ts'

function AddSymbol({
  kind,
  choices,
  add,
}: {
  kind: string
  choices: string[]
  add: (symbol: string) => void
}) {
  const [query, search] = useState('')
  const [open, show] = useState(false)
  const matches = open ? choices.filter((name) => name.toLowerCase().includes(query.toLowerCase())) : []
  function choose(name: string) {
    add(name)
    search('')
    show(false)
  }
  return (
    <div
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false)
      }}
    >
      <input
        type="search"
        aria-label={'Add ' + kind}
        placeholder={'Search to add ' + kind}
        value={query}
        spellCheck={false}
        onFocus={() => show(true)}
        onChange={(e) => {
          search(e.target.value)
          show(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (matches.includes(query) || matches.length === 1)) {
            choose(matches.includes(query) ? query : matches[0])
            e.currentTarget.blur()
          }
        }}
      />
      {open && (
        <div className="roomChoices">
          {matches.slice(0, 40).map((name) => (
            <button key={name} onClick={() => choose(name)}>
              {name}
            </button>
          ))}
          {!matches.length && <small>No compatible matches</small>}
        </div>
      )}
    </div>
  )
}

function color(d?: Definition) {
  const value = d?.fields.colour
  return value && /^0x[0-9a-f]{1,6}$/i.test(value) ? '#' + value.slice(2).padStart(6, '0') : '#667865'
}

function Preview({
  plan,
  floors,
  clearings,
  update,
}: {
  plan: BiomePlan
  floors: Map<number, Definition>
  clearings: Set<number>
  update: (next: Set<number>) => void
}) {
  const { width, length, mask, surfaces, placements } = plan
  const drag = useRef<{ last: BrushCell; erase: boolean; marks: Set<number> } | null>(null)
  function paint(e: PointerEvent<SVGSVGElement>, start = false) {
    const svg = e.currentTarget
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    const x = Math.floor(point.x),
      z = length - 1 - Math.floor(point.y)
    if (x < 0 || x >= width || z < 0 || z >= length) return
    const at = { x, z, level: 0 }
    if (start) {
      svg.setPointerCapture(e.pointerId)
      drag.current = { last: at, erase: clearings.has(x * length + z), marks: new Set(clearings) }
    }
    const d = drag.current
    if (!d || (!start && x === d.last.x && z === d.last.z)) return
    const points = new Map<string, BrushCell>()
    stroke(points, d.last, at, 1)
    for (const p of points.values()) {
      const k = p.x * length + p.z
      if (d.erase) d.marks.delete(k)
      else d.marks.add(k)
    }
    d.last = at
    update(new Set(d.marks))
  }
  const paths = new Map<string, string>()
  function tile(i: number, fill: string) {
    paths.set(fill, (paths.get(fill) ?? '') + 'M' + Math.floor(i / length) + ' ' + (i % length) + 'h1v1h-1Z')
  }
  for (const [i, u] of surfaces) tile(i, color(floors.get(u - 1)))
  for (const [i, reason] of mask)
    tile(i, reason === 'Clearing' ? '#ffb160' : reason === 'Water' ? '#37779f' : '#505969')
  return (
    <>
      <svg
        role="img"
        aria-label="Biome preview, north up"
        viewBox={[0, 0, width, length].join(' ')}
        onPointerDown={(e) => {
          if (e.button === 0) paint(e, true)
        }}
        onPointerMove={(e) => {
          if (drag.current) paint(e)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        <g transform={'translate(0 ' + length + ') scale(1 -1)'}>
          <rect width={width} height={length} fill="#354639" />
          {[...paths].map(([fill, d]) => (
            <path key={fill} fill={fill} d={d} />
          ))}
          {placements.map((p) => (
            <rect
              key={p.x + ',' + p.z}
              x={p.x + 0.06}
              y={p.z + 0.06}
              width={p.width - 0.12}
              height={p.length - 0.12}
              rx=".3"
              fill="#123d35"
              stroke="#a9fada"
              strokeWidth=".1"
            />
          ))}
        </g>
      </svg>
      <div className="biomeLegend">
        <b style={{ color: '#a9fada' }}>▣ Scenery</b>
        <b>■ Protected</b>
        <b style={{ color: '#6bb5e2' }}>■ Water</b>
        <b style={{ color: '#ffb160' }}>■ Clearing</b>
      </div>
      <div>Drag to mark a clearing. Start on orange to erase.</div>
      <button disabled={!clearings.size} onClick={() => update(new Set())}>
        Clear markings ({clearings.size})
      </button>
    </>
  )
}

export default function BiomeEditor() {
  const { project, region, rectangle: area, related, busy, error } = useStudio()
  const catalog = useMemo(() => biomeCatalog(project!, pendingFishingIds(related)), [project, related])
  const initial = useMemo(() => forest(catalog), [catalog])
  const [options, update] = useState(initial)
  function patch(values: Partial<BiomeOptions>) {
    update({ ...options, ...values })
    set({ error: '' })
  }
  const { plan, warning } = useMemo(() => {
    try {
      if (!area) throw Error('Select an area again.')
      const plan = projectBiome(region, area, catalog, options)
      return {
        plan,
        warning: plan.changes.length
          ? ''
          : plan.mask.size === area.cells.length
            ? 'All tiles are protected.'
            : 'No changes to apply.',
      }
    } catch (e) {
      return { warning: (e as Error).message }
    }
  }, [region, area, catalog, options])
  const field = (name: 'seed' | 'density' | 'spacing', label: string, max: number) => (
    <label>
      {label}
      <input
        type="number"
        min={0}
        max={max}
        value={Number.isNaN(options[name]) ? '' : options[name]}
        onChange={(e) => patch({ [name]: e.target.valueAsNumber })}
      />
    </label>
  )
  const { floors, scenery } = options
  const summary = (counts: Map<string, number>) => [...counts].map(([name, n]) => name + ' ' + n).join(' · ')
  return (
    <>
      <div className="islandBody">
        <div className="islandPreview">
          {plan ? (
            <Preview
              plan={plan}
              floors={catalog.index.flo.ids}
              clearings={options.clearings}
              update={(clearings) => patch({ clearings })}
            />
          ) : (
            <div>Adjust settings to preview the patch.</div>
          )}
        </div>
        <div className="islandControls">
          <strong>{area && area.map + ' · Plane 0 · ' + area.width + '×' + area.length}</strong>
          <div className="seedRow">
            {field('seed', 'Seed', 999999)}
            <button
              onClick={() => {
                const seed = Math.floor(Math.random() * 1000000)
                patch({ seed: seed === options.seed ? (seed + 1) % 1000000 : seed })
              }}
            >
              <Shuffle /> Randomize
            </button>
          </div>
          {field('density', 'Scenery density (%)', 100)}
          {field('spacing', 'Minimum spacing (tiles)', maxSpacing)}
          <strong>Underlays · relative weights</strong>
          {floors.map(({ symbol, weight }) => (
            <div className="biomeFloor" key={symbol}>
              <i style={{ background: color(catalog.floors.get(symbol)) }} />
              {symbol}
              <input
                type="number"
                aria-label={symbol + ' weight'}
                value={Number.isNaN(weight) ? '' : weight}
                min="1"
                max="999"
                onChange={(e) =>
                  patch({
                    floors: floors.map((f) =>
                      f.symbol === symbol ? { symbol, weight: e.target.valueAsNumber } : f,
                    ),
                  })
                }
              />
              <button
                aria-label={'Remove ' + symbol}
                onClick={() => patch({ floors: floors.filter((f) => f.symbol !== symbol) })}
              >
                <X />
              </button>
            </div>
          ))}
          <AddSymbol
            kind="underlay"
            choices={[...catalog.floors.keys()].filter((name) => !floors.some((f) => f.symbol === name))}
            add={(symbol) => patch({ floors: [...floors, { symbol, weight: 10 }] })}
          />
          <strong>Scenery · equal chance</strong>
          <div className="biomePalette">
            {scenery.map((name) => (
              <button
                key={name}
                aria-label={'Remove ' + name}
                onClick={() => patch({ scenery: scenery.filter((n) => n !== name) })}
              >
                {name}
                <X />
              </button>
            ))}
          </div>
          <AddSymbol
            kind="scenery"
            choices={[...catalog.scenery.keys()].filter((name) => !scenery.includes(name))}
            add={(name) => patch({ scenery: [...scenery, name] })}
          />
          {(initial.floors.length < 3 || initial.scenery.length < 4) && (
            <small>Some Forest symbols are unavailable. Choose compatible replacements.</small>
          )}
        </div>
      </div>
      {plan && (
        <div className="biomeStats" aria-live="polite">
          <strong>
            {plan.changed} floors changed · {plan.placements.length} scenery accepted ·{' '}
            {plan.width * plan.length - plan.mask.size - plan.placements.length} skipped
          </strong>
          <div>
            {plan.mask.size} protected tiles {plan.mask.size > 0 && '· ' + summary(plan.protectedCounts)}
          </div>
          {plan.skipped.size > 0 && <div>Skipped scenery · {summary(plan.skipped)}</div>}
        </div>
      )}
      {(error || warning) && (
        <p role="alert" className="islandWarning">
          {error || warning}
        </p>
      )}
      <footer>
        <button onClick={() => patch(initial)}>Reset to Forest</button>
        <button className="right" onClick={() => set({ panel: null, error: '' })}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={!plan || !!warning || !!busy}
          onClick={() => applyBiome(area!, options)}
        >
          Apply
        </button>
      </footer>
    </>
  )
}
