import { useEffect, useState } from 'react'
import type { Project, Region, SquareOptions, SquareReview } from '../core/api.ts'
import { createSquare, task, set } from '../core/store.ts'
import { squareNameFor, squareTile } from '../core/square.ts'
import { origin, squareName } from '../formats/map.ts'
import { mapCodec } from '../revisions/index.ts'

const sides = [
  ['North', 0, 1],
  ['East', 1, 0],
  ['South', 0, -1],
  ['West', -1, 0],
] as const

function Borders({ name, project, ocean }: { name: string; project: Project; ocean: boolean }) {
  const [region, load] = useState<Region>()
  const [error, fail] = useState('')
  const { x, z } = origin(name)
  useEffect(() => {
    let active = true
    const names = sides
      .map(([, dx, dz]) => squareName(x + dx * 64, z + dz * 64))
      .filter((n) => project.maps.includes(n))
    window.studio.squares(names).then(
      (r) => {
        if (active) load(r)
      },
      (e) => {
        if (active) fail(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [project, x, z])
  if (error) return <p role="alert">Cannot preview borders. {error}</p>
  if (!region) return <p>Loading borders…</p>
  const water = project.catalog.flo?.find((d) => d.symbol === 'water' && d.id >= 0)
  const edges = sides.map(([side, dx, dz]) => {
    const neighbor = squareName(x + dx * 64, z + dz * 64)
    const square = region[neighbor]
    // Walk each shared edge in screen order, with north at the top.
    const cells =
      square &&
      Array.from({ length: 64 }, (_, i) => {
        const u = dx ? (dx > 0 ? 0 : 63) : i
        const v = dz ? (dz > 0 ? 0 : 63) : 63 - i
        const tile = square.land.get(u * 64 + v)
        return {
          x: dx ? (dx > 0 ? 65 : -5) : i,
          y: dz ? (dz > 0 ? -5 : 65) : i,
          raised: tile?.h !== 1,
          wet: !!water && tile?.o === water.id + 1,
        }
      })
    return { side, neighbor, dx, dz, cells }
  })
  return (
    <>
      <svg role="img" aria-label="Terrain preview, north up" viewBox="-8 -8 80 80">
        <rect x="-5" y="-5" width="74" height="74" fill="#363b43" />
        <rect width="64" height="64" fill={ocean ? '#235e84' : '#417142'} />
        {Array.from({ length: 7 }, (_, i) => (
          <path
            key={i}
            d={'M0 ' + (i + 1) * 8 + 'h64 M' + (i + 1) * 8 + ' 0v64'}
            stroke="#ffffff22"
            strokeWidth=".25"
          />
        ))}
        {edges.map(({ side, cells, dx, dz }) => (
          <g key={side}>
            {cells?.map(({ x, y, raised, wet }, i) => (
              <g key={i}>
                <rect x={x} y={y} width={dx ? 4 : 1} height={dz ? 4 : 1} fill={wet ? '#458bbd' : '#79a960'} />
                {raised && (
                  <rect
                    x={dx ? x + (dx < 0 ? 3 : 0) : x}
                    y={dz ? y + (dz > 0 ? 3 : 0) : y}
                    width="1"
                    height="1"
                    fill="#ffb665"
                  />
                )}
              </g>
            ))}
          </g>
        ))}
        <rect width="64" height="64" fill="none" stroke="#fff9dc" strokeWidth=".4" />
        <text x="32" y="34" textAnchor="middle" fontSize="5" fill="white">
          {name}
        </text>
      </svg>
      <small>North up · Orange marks higher terrain</small>
      <table aria-label="Neighboring borders">
        <thead>
          <tr>
            <th>Edge</th>
            <th>Square</th>
            <th>Higher</th>
            <th>Land/water changes</th>
          </tr>
        </thead>
        <tbody>
          {edges.map(({ side, neighbor, cells }) => (
            <tr key={side}>
              <td>{side}</td>
              {cells ? (
                <>
                  <td>{neighbor}</td>
                  <td>{cells.filter((c) => c.raised).length}</td>
                  <td>{cells.filter((c) => c.wet !== ocean).length}</td>
                </>
              ) : (
                <td colSpan={3}>No square</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export function SquareEditor({ project, close }: { project: Project; close: () => void }) {
  const [x, setX] = useState('')
  const [z, setZ] = useState('')
  const [preset, choose] = useState<SquareOptions['preset']>('grass')
  const [label, rename] = useState('')
  const [review, show] = useState<SquareReview>()
  const max = mapCodec(project.revision).maxSquare
  const options = { x: Number(x), z: Number(z), preset, label }
  function unavailable(value: SquareOptions['preset']) {
    try {
      squareTile(project.catalog, value)
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }
  let name = '',
    warning = ''
  if (x && z) {
    try {
      name = squareNameFor(options.x, options.z, max)
      if (project.maps.includes(name)) warning = name + ' already exists in this project.'
    } catch (e) {
      warning = (e as Error).message
    }
  }
  const start = name && origin(name)
  const back = () => {
    show(undefined)
    set({ error: '' })
  }
  if (review)
    return (
      <>
        <strong>Review changes · {review.name}</strong>
        <p>Creation writes directly to Content and reloads the project, clearing undo history.</p>
        <div className="diff">
          {review.patches.map(({ file, before, after }) => (
            <div key={file}>
              <code>{file}</code>
              {file.endsWith('.jm2') ? (
                <details>
                  <summary>New file · 4,096 {preset === 'ocean' ? 'blocked ocean' : 'grass'} tiles</summary>
                  <pre className="add">{after}</pre>
                </details>
              ) : (
                <pre className="add">{after.slice(before.length)}</pre>
              )}
            </div>
          ))}
        </div>
        <footer>
          <button onClick={back}>Back</button>
          <button className="right" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={async () => {
              await createSquare(review.reviewId)
              show(undefined)
            }}
          >
            Create square
          </button>
        </footer>
      </>
    )
  return (
    <>
      <div className="squareBody">
        <div className="squareFields">
          <strong>Square coordinates · 0–{max}</strong>
          <div className="squareCoords">
            <label>
              Square X
              <input
                autoFocus
                type="number"
                min="0"
                max={max}
                value={x}
                onChange={(e) => setX(e.target.value)}
              />
            </label>
            <label>
              Square Z
              <input type="number" min="0" max={max} value={z} onChange={(e) => setZ(e.target.value)} />
            </label>
          </div>
          {start && (
            <div className="squareBounds">
              <code>maps/{name}.jm2</code>
              <div>
                World X {start.x}–{start.x + 63} · Z {start.z}–{start.z + 63}
              </div>
              <div>
                Center {start.x + 32}, {start.z + 32}
              </div>
            </div>
          )}
          {warning && <div role="alert">{warning}</div>}
          {start && project.revision === 289 && (options.x > 99 || options.z > 254) && (
            <div role="alert">The 289 client index omits squares beyond X 99 or Z 254.</div>
          )}
          <strong>Terrain · Plane 0</strong>
          {(['grass', 'ocean'] as const).map((value) => {
            const reason = unavailable(value)
            return (
              <label className="squareChoice" key={value}>
                <input
                  type="radio"
                  name="preset"
                  checked={value === preset}
                  onChange={() => choose(value)}
                  disabled={!!reason}
                />
                <span>
                  {value === 'grass' ? 'Flat grass' : 'Blocked ocean'}
                  <small>
                    {reason ||
                      (value === 'grass' ? 'Walkable at sea level' : 'Water over grass at sea level')}
                  </small>
                </span>
              </label>
            )
          })}
          <label>
            Label (optional)
            <input maxLength={24} value={label} onChange={(e) => rename(e.target.value)} />
          </label>
        </div>
        <div className="squarePreview">
          {name && !warning ? (
            <Borders key={name} name={name} project={project} ocean={preset === 'ocean'} />
          ) : (
            <p>Enter unused square coordinates to preview the 64 × 64 terrain and its borders.</p>
          )}
        </div>
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!name || !!warning || !!unavailable(preset)}
          onClick={() =>
            task('Preparing square', async () => show(await window.studio.previewSquare(options)))
          }
        >
          Review changes
        </button>
      </footer>
    </>
  )
}
