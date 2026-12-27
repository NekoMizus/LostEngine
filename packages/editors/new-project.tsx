import { useState } from 'react'
import { FolderOpen, FolderPlus, MapPin } from 'lucide-react'
import { coveragePlan, projectName, type Landscape, type Template } from '../core/landscape.ts'
import { set, task } from '../core/store.ts'
import { createProject } from '../core/team.ts'

function LandscapePreview({ land, plan }: { land: Landscape; plan: ReturnType<typeof coveragePlan> }) {
  const { names, west, north, south, east, start } = plan
  const size = land.size * 64
  const x = start.x - west + 0.5,
    y = north - start.z + 0.5
  return (
    <div className="landPreview">
      <svg
        role="img"
        aria-label="Landscape borders and starting tile, north up"
        viewBox={'0 0 ' + size + ' ' + size}
      >
        <rect width={size} height={size} fill={land.terrain === 'ocean' ? '#235e84' : '#417142'} />
        {names.map((name, i) => {
          const left = (i % land.size) * 64,
            top = Math.floor(i / land.size) * 64
          return (
            <g key={name}>
              <rect x={left} y={top} width="64" height="64" stroke="#fff9dc" strokeWidth=".5" fill="none" />
              <text
                x={left + 32}
                y={top + 16}
                textAnchor="middle"
                fontSize={land.size === 1 ? 5 : 10}
                fill="white"
              >
                {name}
              </text>
            </g>
          )
        })}
        <rect x={x - 3.5} y={y - 3.5} width="7" height="7" fill="#88b967" />
        <circle cx={x} cy={y} r={land.size} fill="#ffbb68" stroke="#3e260e" strokeWidth=".5" />
      </svg>
      <strong>
        {names.length} {names.length === 1 ? 'square' : 'squares'} · North up
      </strong>
      <span>
        X {west}–{east} · Z {south}–{north}
      </span>
      <span>{land.terrain === 'grass' ? 'Grass' : 'Blocked ocean'} to all four edges</span>
      <span>
        <MapPin />7 × 7 grass clearing at {start.x}, {start.z}
      </span>
    </div>
  )
}

export function NewProject({ close }: { close: () => void }) {
  const [template, choose] = useState<Template>()
  const [parent, destination] = useState('')
  const [name, rename] = useState('')
  const [empty, preset] = useState(false)
  const [land, edit] = useState<Landscape>({
    size: 1,
    x: 50,
    z: 50,
    startX: 3232,
    startZ: 3232,
    terrain: 'grass',
  })
  let warning = '',
    plan
  try {
    if (name) projectName(name)
    if (empty) plan = coveragePlan(land)
  } catch (e) {
    warning = (e as Error).message
  }
  const field = (title: string, key: 'x' | 'z' | 'startX' | 'startZ') => (
    <label>
      {title}
      <input
        type="number"
        aria-label={title}
        value={Number.isFinite(land[key]) ? land[key] : ''}
        step={1}
        onChange={(e) => {
          const value = e.target.valueAsNumber
          edit({
            ...land,
            [key]: value,
            ...(key === 'x' ? { startX: value * 64 + 32 } : key === 'z' ? { startZ: value * 64 + 32 } : {}),
          })
        }}
      />
    </label>
  )
  return (
    <>
      <div className="projectForm" onChange={() => set({ error: '', message: '' })}>
        <div className="projectPicker">
          <button
            autoFocus
            onClick={() =>
              task('Checking local Content', async () => {
                const info = await window.studio.pickTemplate()
                if (info) {
                  choose(info)
                  if (info.revision !== 289) preset(false)
                }
              })
            }
          >
            <FolderOpen />
            Choose template
          </button>
          <code>{template?.root ?? 'Choose a local LostCity Content folder'}</code>
        </div>
        {template && (
          <div className="projectSummary">
            <strong>Revision {template.revision}</strong>
            <span>{template.maps.toLocaleString()} maps</span>
            <span>≈ {(template.bytes / 1048576).toFixed(1)} MiB</span>
            <span>
              {template.canPlay
                ? 'Local compiler and player detected'
                : template.canCompile
                  ? 'Compiler detected · ' + template.playReason
                  : 'Map packing only · ' + template.compileReason}
            </span>
          </div>
        )}
        <div className="projectPair">
          <label>
            Project name
            <input
              placeholder="Practice"
              value={name}
              maxLength={80}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <label>
            Preset
            <select
              aria-label="Preset"
              value={empty ? 'empty' : 'copy'}
              onChange={(e) => preset(e.target.value === 'empty')}
            >
              <option value="copy">Copy landscape</option>
              <option value="empty" disabled={template?.revision !== 289}>
                Empty landscape · 289
              </option>
            </select>
          </label>
        </div>
        <div className="projectPicker">
          <button
            onClick={() =>
              task('Choosing destination', async () => {
                const value = await window.studio.pickParent()
                if (value) destination(value)
              })
            }
          >
            <FolderPlus />
            Choose parent
          </button>
          <code>
            {parent
              ? parent + (parent.includes('\\') ? '\\' : '/') + (name || '…')
              : 'Choose where the new folder will go'}
          </code>
        </div>
        {empty ? (
          <>
            <div className="landEditor">
              <div>
                <div className="projectPair">
                  {field('Center square X', 'x')}
                  {field('Center square Z', 'z')}
                </div>
                <div className="projectPair">
                  <label>
                    Layout
                    <select
                      aria-label="Layout"
                      value={land.size}
                      onChange={(e) => edit({ ...land, size: +e.target.value as 1 | 3 })}
                    >
                      <option value={1}>1 × 1</option>
                      <option value={3}>3 × 3</option>
                    </select>
                  </label>
                  <label>
                    Surroundings
                    <select
                      aria-label="Surroundings"
                      value={land.terrain}
                      onChange={(e) => edit({ ...land, terrain: e.target.value as Landscape['terrain'] })}
                    >
                      <option value="grass">Grass</option>
                      <option value="ocean">Ocean</option>
                    </select>
                  </label>
                </div>
                <div className="projectPair">
                  {field('Starting tile X', 'startX')}
                  {field('Starting tile Z', 'startZ')}
                </div>
                <p>
                  Use world coordinates on plane 0 for the editor view.{' '}
                  <span className="teamAlert">
                    Login, respawn and other scripts may need migration before Play.
                  </span>
                </p>
              </div>
              {plan && <LandscapePreview land={land} plan={plan} />}
            </div>
          </>
        ) : (
          <p>
            Copy Content sources, assets and notices into a new folder. The template stays unchanged. Git
            history, local settings and build outputs stay behind.
          </p>
        )}
      </div>
      {warning && (
        <div role="alert" className="teamError">
          {warning}
        </div>
      )}
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!name || !parent || !template || !!warning}
          onClick={() => createProject({ name, landscape: empty ? land : undefined })}
        >
          Create project
        </button>
      </footer>
    </>
  )
}
